"use client";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { groupSourcesByPage, sourceViewerHref } from "@/lib/citations";
import type { ChatMessageRecord, ChatSessionRecord, ChatSource } from "@/types";

type ChatVersion = { documentId: string; versionId: string; filename: string; versionNumber: number; isActive: boolean; sourceAvailable: boolean };
type ChatListResponse = { document: ChatVersion; chats: ChatSessionRecord[] };
type ChatDetailResponse = { session: ChatSessionRecord & { filename: string; version: number; is_active: boolean; source_available: boolean }; messages: ChatMessageRecord[] };
type CreatedChatResponse = { session: ChatSessionRecord };
type SentMessageResponse = { session: ChatSessionRecord; userMessage: ChatMessageRecord; assistantMessage: ChatMessageRecord };

function sessionPath(documentId: string, versionId?: string) {
  return `/chat/documents/${documentId}/sessions${versionId ? `?versionId=${versionId}` : ""}`;
}

function updateBrowserUrl(documentId: string, versionId: string, chatId: string) {
  const query = new URLSearchParams({ versionId, chatId });
  window.history.replaceState(null, "", `/chat/${documentId}?${query.toString()}`);
}

function formatDate(value: string) {
  return new Date(value).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function ChatWindow({ documentId, initialVersionId, initialChatId }: { documentId: string; initialVersionId?: string; initialChatId?: string }) {
  const [version, setVersion] = useState<ChatVersion | null>(null);
  const [chats, setChats] = useState<ChatSessionRecord[]>([]);
  const [selectedChatId, setSelectedChatId] = useState("");
  const [chatTitle, setChatTitle] = useState("New chat");
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [creatingChat, setCreatingChat] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const bottom = useRef<HTMLDivElement>(null);

  const loadChat = useCallback(async (chatId: string, selectedDocumentId: string) => {
    setLoadingMessages(true);
    try {
      const result = await api<ChatDetailResponse>(`${sessionPath(selectedDocumentId).split("?")[0]}/${chatId}`);
      setSelectedChatId(chatId);
      setChatTitle(result.session.title);
      setMessages(result.messages);
      setVersion({
        documentId: result.session.document_id,
        versionId: result.session.document_version_id,
        filename: result.session.filename,
        versionNumber: result.session.version,
        isActive: result.session.is_active,
        sourceAvailable: result.session.source_available,
      });
      updateBrowserUrl(result.session.document_id, result.session.document_version_id, chatId);
      return result;
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  const createChat = useCallback(async (selectedDocumentId: string, versionId: string) => {
    const result = await api<CreatedChatResponse>(sessionPath(selectedDocumentId).split("?")[0], {
      method: "POST",
      body: JSON.stringify({ versionId }),
    });
    setSelectedChatId(result.session.id);
    setChatTitle(result.session.title);
    setMessages([]);
    setChats((current) => [result.session, ...current.filter((chat) => chat.id !== result.session.id)]);
    updateBrowserUrl(selectedDocumentId, versionId, result.session.id);
    return result.session;
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function initialize() {
      setLoading(true);
      setError("");
      try {
        if (initialChatId) {
          const detail = await api<ChatDetailResponse>(`${sessionPath(documentId).split("?")[0]}/${initialChatId}`);
          if (initialVersionId && detail.session.document_version_id !== initialVersionId) {
            throw new Error("That conversation belongs to a different document version.");
          }
          const canonicalDocumentId = detail.session.document_id;
          const selectedVersionId = detail.session.document_version_id;
          const list = await api<ChatListResponse>(sessionPath(canonicalDocumentId, selectedVersionId));
          if (cancelled) return;
          setVersion(list.document);
          setChats(list.chats);
          setSelectedChatId(initialChatId);
          setChatTitle(detail.session.title);
          setMessages(detail.messages);
          updateBrowserUrl(canonicalDocumentId, selectedVersionId, initialChatId);
          return;
        }

        const list = await api<ChatListResponse>(sessionPath(documentId, initialVersionId));
        if (cancelled) return;
        setVersion(list.document);
        setChats(list.chats);
        const canonicalDocumentId = list.document.documentId;
        const latest = list.chats[0];
        if (latest) {
          const detail = await api<ChatDetailResponse>(`${sessionPath(canonicalDocumentId).split("?")[0]}/${latest.id}`);
          if (cancelled) return;
          setSelectedChatId(latest.id);
          setChatTitle(detail.session.title);
          setMessages(detail.messages);
          updateBrowserUrl(canonicalDocumentId, list.document.versionId, latest.id);
        } else {
          const created = await api<CreatedChatResponse>(sessionPath(canonicalDocumentId).split("?")[0], {
            method: "POST",
            body: JSON.stringify({ versionId: list.document.versionId }),
          });
          if (cancelled) return;
          setSelectedChatId(created.session.id);
          setChatTitle(created.session.title);
          setMessages([]);
          setChats([created.session]);
          updateBrowserUrl(canonicalDocumentId, list.document.versionId, created.session.id);
        }
      } catch (reason) {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "Could not open this conversation.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void initialize();
    return () => { cancelled = true; };
  }, [documentId, initialVersionId, initialChatId]);

  useEffect(() => { bottom.current?.scrollIntoView({ behavior: "smooth" }); }, [messages, busy, loadingMessages]);

  async function openChat(chatId: string) {
    if (!version || chatId === selectedChatId || busy || loadingMessages) return;
    setError("");
    try { await loadChat(chatId, version.documentId); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not load this conversation."); }
  }

  async function newChat() {
    if (!version || !version.sourceAvailable || busy || loadingMessages || creatingChat) return;
    setError("");
    setCreatingChat(true);
    try { await createChat(version.documentId, version.versionId); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not create a conversation."); }
    finally { setCreatingChat(false); }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const currentQuestion = question.trim();
    if (!currentQuestion || busy || loadingMessages || creatingChat || !selectedChatId || !version || !version.sourceAvailable) return;
    setQuestion("");
    setError("");
    setBusy(true);
    try {
      const result = await api<SentMessageResponse>(`${sessionPath(version.documentId).split("?")[0]}/${selectedChatId}/messages`, {
        method: "POST",
        body: JSON.stringify({ question: currentQuestion }),
      });
      setMessages((current) => [...current, result.userMessage, result.assistantMessage]);
      setChatTitle(result.session.title);
      setChats((current) => [result.session, ...current.filter((chat) => chat.id !== result.session.id)]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not get an answer.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <div className="loading-screen">Opening your conversation…</div>;
  if (!version) return <main className="chat-shell"><header className="topbar"><Link href="/dashboard" className="brand"><span className="brand-mark">V</span> virallens</Link></header><div className="chat-load-error"><div className="notice error" role="alert">{error || "This document version is unavailable."}</div><Link className="button small" href="/dashboard">Back to library</Link></div></main>;

  return <main className="chat-shell">
    <header className="topbar"><Link href="/dashboard" className="brand"><span className="brand-mark">V</span> virallens <span className="brand-suffix">/ documents</span></Link><Link href="/dashboard" className="back-link">← Library</Link></header>
    <div className="chat-layout">
      <aside className="chat-sidebar">
        <div className="eyebrow">CURRENT DOCUMENT</div>
        <div className="chat-file"><div className="pdf-icon">PDF</div><div><b>{version.filename}</b><span>Version {version.versionNumber} {!version.sourceAvailable ? "· Source unavailable" : version.isActive ? "· Current" : "· Archived"}</span></div></div>
        <div className="chat-history-heading"><div className="eyebrow">CHATS</div><button className="text-button" onClick={newChat} disabled={!version.sourceAvailable || busy || loadingMessages || creatingChat}>{creatingChat ? "Creating…" : "＋ New chat"}</button></div>
        <div className="chat-history-list">
          {chats.length === 0 ? <p className="chat-history-empty">No conversations yet.</p> : chats.map((chat) => <button className={`chat-history-item ${chat.id === selectedChatId ? "selected" : ""}`} key={chat.id} onClick={() => openChat(chat.id)} disabled={busy || loadingMessages || creatingChat}>
            <b>{chat.title}</b><span>{formatDate(chat.updated_at)}</span>
          </button>)}
        </div>
        <div className="sidebar-note"><span>✳</span><p>Answers and sources stay with Version {version.versionNumber}.</p></div>
        <div className="privacy-note">⌑ &nbsp; Only you can access this document.</div>
      </aside>
      <section className="chat-main">
        <div className="chat-heading"><div className="eyebrow">DOCUMENT CHAT · VERSION {version.versionNumber}{!version.sourceAvailable ? " · SOURCE UNAVAILABLE" : version.isActive ? " · CURRENT" : " · ARCHIVED"}</div><h1>{chatTitle}</h1><p>{version.filename} · Each answer includes pages from this version.</p></div>
        {!version.sourceAvailable && <div className="notice source-unavailable-notice" role="status">The document source is no longer available. This saved conversation is read-only.</div>}
        <div className="conversation">
          {loadingMessages ? <div className="version-state">Loading messages…</div> : messages.length === 0 ? <div className="chat-empty"><div className="chat-orbit">✳</div><h2>What would you like to know?</h2><p>Ask a question about Version {version.versionNumber} to start this conversation.</p><div className="suggestion-row">{["Give me a short overview", "What are the key points?", "What should I know?"].map((suggestion) => <button key={suggestion} onClick={() => setQuestion(suggestion)}>{suggestion} <span>↗</span></button>)}</div></div> : messages.map((message) => <article className={`message ${message.role}`} key={message.id}>
            <div className="message-label">{message.role === "user" ? "YOU" : <><span className="brand-mark tiny">V</span> VIRALLENS</>}</div><p>{message.content}</p>
            {message.role === "assistant" && message.sources?.length ? (() => {
              const citations = groupSourcesByPage(message.sources);
              return <div className="sources"><div className="sources-label">SOURCES <span>{citations.length}</span></div>{citations.map((source) => {
                const belongsToChatVersion = source.documentId === version.documentId && source.documentVersionId === version.versionId;
                return <div className="source-card" key={source.groupKey}>
                  <div className="source-meta"><b>{source.filename || source.documentName}</b><span>VERSION {source.versionNumber} · PAGE {source.pageNumber}</span></div>
                  <p>“{source.snippet || source.content}”</p>
                  {version.sourceAvailable && belongsToChatVersion
                    ? <Link className="source-open" href={sourceViewerHref(source)}>Open source →</Link>
                    : <span className="source-unavailable">Source no longer available.</span>}
                </div>;
              })}</div>;
            })() : null}
          </article>)}
          {busy && <div className="thinking"><span /><span /><span /> Searching Version {version.versionNumber}…</div>}
          {error && <div className="notice error chat-error" role="alert">{error}</div>}
          <div ref={bottom} />
        </div>
        <form className="chat-composer" onSubmit={submit}><textarea aria-label="Ask a question" placeholder={version.sourceAvailable ? `Ask about ${version.filename}…` : "This source is no longer available."} maxLength={2000} rows={2} value={question} disabled={!version.sourceAvailable || busy || loadingMessages || creatingChat} onChange={(event) => setQuestion(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} /><div className="composer-bottom"><span>Answers can make mistakes. Check the cited passages.</span><button className="send-button" disabled={!version.sourceAvailable || busy || loadingMessages || creatingChat || !question.trim()} aria-label="Send question">↑</button></div></form>
        <div className="chat-disclaimer">PRIVATE DOCUMENT CHAT <span>·</span> GROUNDED IN VERSION {version.versionNumber}</div>
      </section>
    </div>
  </main>;
}

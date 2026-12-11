"use client";
import { useRef, useState } from "react";
import { api } from "@/lib/api";
import type { DocumentRecord } from "@/types";

export function UploadDocument({ onUploaded }: { onUploaded: (document: DocumentRecord) => void }) {
  const [busy, setBusy] = useState(false); const [message, setMessage] = useState(""); const ref = useRef<HTMLInputElement>(null);
  async function upload(file?: File) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".pdf")) { setMessage("Choose a PDF file to continue."); return; }
    setBusy(true); setMessage("Uploading and indexing your PDF…");
    try { const body = new FormData(); body.append("file", file); const result = await api<{ document: DocumentRecord }>("/documents", { method: "POST", body }); onUploaded(result.document); setMessage("Your document is ready to chat with."); if (ref.current) ref.current.value = ""; }
    catch (e) { setMessage(e instanceof Error ? e.message : "Upload failed. Please try again."); }
    finally { setBusy(false); }
  }
  return <div className="upload-wrap"><input ref={ref} className="visually-hidden" type="file" accept="application/pdf,.pdf" disabled={busy} onChange={e => upload(e.target.files?.[0])} /><button className="button primary" disabled={busy} onClick={() => ref.current?.click()}><span className="plus">＋</span>{busy ? "Processing PDF…" : "Upload a PDF"}</button>{message && <span className="upload-message" role="status">{message}</span>}</div>;
}

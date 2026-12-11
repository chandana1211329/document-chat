"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import type { DocumentRecord, User } from "@/types";
import { UploadDocument } from "./UploadDocument";
import { DocumentList } from "./DocumentList";

export function Dashboard() {
  const [user, setUser] = useState<User | null>(null); const [docs, setDocs] = useState<DocumentRecord[]>([]); const [loading, setLoading] = useState(true); const [error, setError] = useState(""); const router = useRouter();
  const load = useCallback(async () => { try { const [me, list] = await Promise.all([api<{user:User}>("/auth/me"), api<{documents:DocumentRecord[]}>("/documents")]); setUser(me.user); setDocs(list.documents); } catch { router.replace("/login"); } finally { setLoading(false); } }, [router]);
  useEffect(() => { void load(); }, [load]);
  async function remove(d: DocumentRecord) { if (!window.confirm(`Delete “${d.filename}” and all its versions? This removes its uploaded files and indexed content.`)) return; setError(""); try { await api(`/documents/${d.id}`, { method: "DELETE" }); setDocs(current => current.filter(item => item.group_id !== d.group_id)); } catch (e) { setError(e instanceof Error ? e.message : "Delete failed."); } }
  async function logout() { await api("/auth/logout", { method: "POST" }); router.replace("/login"); }
  if (loading) return <div className="loading-screen">Opening your library…</div>;
  return <main className="app-shell"><header className="topbar"><a href="/dashboard" className="brand"><span className="brand-mark">V</span> virallens <span className="brand-suffix">/ documents</span></a><div className="account"><span>{user?.email}</span><button className="text-button" onClick={logout}>Sign out</button></div></header><section className="dashboard"><div className="welcome"><div><div className="eyebrow">YOUR PRIVATE WORKSPACE</div><h1>Good work starts<br />with better answers.</h1><p>Ask your documents. See exactly where every answer comes from.</p></div><div className="welcome-art"><span className="art-page page-a">01</span><span className="art-page page-b">02</span><span className="art-page page-c">03</span><span className="art-spark">✳</span></div></div><div className="library-heading"><div><div className="eyebrow">DOCUMENT LIBRARY</div><h2>Your documents <span className="count-pill">{docs.length}</span></h2></div><UploadDocument onUploaded={d => { setDocs(prev => [d, ...prev.filter(x => x.group_id !== d.group_id)]); setError(""); }} /></div>{error && <p className="notice error" role="alert">{error}</p>}<DocumentList documents={docs} onDelete={remove} /><footer className="dashboard-foot"><span>Answers grounded in your files.</span><span>VIRALLENS · DOCUMENT INTELLIGENCE</span></footer></section></main>;
}

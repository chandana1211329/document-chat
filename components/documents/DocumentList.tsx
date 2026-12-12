"use client";
import Link from "next/link";
import { useState } from "react";
import type { DocumentRecord } from "@/types";
import { VersionHistoryModal } from "./VersionHistoryModal";

export function DocumentList({ documents, onDelete }: { documents: DocumentRecord[]; onDelete: (d: DocumentRecord) => void }) {
  const [historyDocument, setHistoryDocument] = useState<DocumentRecord | null>(null);
  if (!documents.length) return <div className="empty-docs"><div className="empty-icon">▤</div><h3>Your library is ready</h3><p>Upload a PDF to start asking grounded questions.</p></div>;
  return <><div className="doc-list">{documents.map(d => <article className="doc-row" key={d.group_id}><div className="pdf-icon">PDF</div><div className="doc-info"><h3 title={d.filename}>{d.filename}</h3><p>Version {d.version} <span className="dot">·</span> Added {new Date(d.created_at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })} <span className="dot">·</span> {(d.file_size / 1024 / 1024).toFixed(1)} MB</p></div><span className={`status ${d.status.toLowerCase()}`}><i />{d.status === "READY" ? "Ready" : d.status}</span><div className="doc-actions">{d.status === "READY" && d.is_active && <Link className="button small" href={`/chat/${d.group_id}`}>Ask questions <span>↗</span></Link>}<button className="button small" onClick={() => setHistoryDocument(d)}>Versions</button><button className="icon-button" aria-label={`Delete ${d.filename} and all versions`} title="Delete document and all versions" onClick={() => onDelete(d)}>⌫</button></div></article>)}</div>{historyDocument && <VersionHistoryModal document={historyDocument} onClose={() => setHistoryDocument(null)} />}</>;
}

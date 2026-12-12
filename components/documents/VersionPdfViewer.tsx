"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import type { DocumentVersionRecord } from "@/types";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";

export function VersionPdfViewer({ documentId, versionId, pageNumber }: { documentId: string; versionId: string; pageNumber: number }) {
  const [version, setVersion] = useState<DocumentVersionRecord | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api<{ version: DocumentVersionRecord }>(`/documents/${documentId}/versions/${versionId}`)
      .then((result) => {
        setVersion(result.version);
        if (!result.version.source_available) setError("Source no longer available.");
      })
      .catch((reason) => setError(reason instanceof Error && reason.message.includes("not found") ? "Source no longer available." : reason instanceof Error ? reason.message : "Could not open this PDF version."));
  }, [documentId, versionId]);

  return <main className="version-pdf-page">
    <header className="topbar"><Link href="/dashboard" className="brand"><span className="brand-mark">V</span> virallens <span className="brand-suffix">/ documents</span></Link><Link className="back-link" href="/dashboard">← Library</Link></header>
    <section className="version-pdf-heading"><div><div className="eyebrow">VERSION HISTORY</div><h1>{version?.filename || (error ? "PDF unavailable" : "Opening PDF…")}</h1>{version && <p>Version {version.version} · Page {pageNumber} {version.is_active && <span className="current-version">CURRENT</span>}</p>}{error && <div className="notice error" role="alert">{error}</div>}</div>{version?.source_available && <Link className="button small primary" href={`/chat/${documentId}?versionId=${versionId}`}>Open chat for Version {version.version}</Link>}</section>
    {version?.source_available && <iframe className="version-pdf-frame" title={`${version.filename}, Version ${version.version}, Page ${pageNumber}`} src={`${API}/documents/${documentId}/versions/${versionId}/file#page=${pageNumber}`} />}
  </main>;
}

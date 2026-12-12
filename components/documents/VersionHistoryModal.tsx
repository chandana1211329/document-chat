"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import type { DocumentRecord, DocumentVersionRecord } from "@/types";

export function VersionHistoryModal({ document, onClose }: { document: DocumentRecord; onClose: () => void }) {
  const [versions, setVersions] = useState<DocumentVersionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    api<{ versions: DocumentVersionRecord[] }>(`/documents/${document.group_id}/versions`)
      .then((result) => { if (!cancelled) setVersions(result.versions); })
      .catch((reason) => { if (!cancelled) setError(reason instanceof Error ? reason.message : "Could not load version history."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [document.group_id]);

  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="version-modal" role="dialog" aria-modal="true" aria-labelledby="version-history-title">
      <header className="version-modal-heading">
        <div><div className="eyebrow">DOCUMENT LIBRARY</div><h2 id="version-history-title">Version history</h2><p>{document.filename}</p></div>
        <button className="icon-button" aria-label="Close version history" onClick={onClose}>×</button>
      </header>
      {loading ? <div className="version-state">Loading versions…</div> : error ? <div className="notice error" role="alert">{error}</div> : versions.length === 0 ? <div className="version-state">No previous versions.</div> : <div className="version-list">
        {versions.map((version) => <article className="version-row" key={version.id}>
          <div className="version-row-main"><div><b>Version {version.version}</b>{version.is_active && <span className="current-version">CURRENT</span>}</div>
            <p>{new Date(version.created_at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })} · {(version.file_size / 1024 / 1024).toFixed(1)} MB · {version.status}</p>
          </div>
          <div className="version-actions">
            {version.status === "READY" ? <>
              <Link className="button small" href={`/documents/${document.group_id}/versions/${version.id}`}>View PDF</Link>
              <Link className="button small primary" href={`/chat/${document.group_id}?versionId=${version.id}`}>Open chat</Link>
            </> : <span className="muted">Available after processing</span>}
          </div>
        </article>)}
      </div>}
    </section>
  </div>;
}

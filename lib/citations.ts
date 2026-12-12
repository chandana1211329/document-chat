import type { ChatSource } from "@/types";

export type DisplayCitation = ChatSource & {
  chunkIds: string[];
  groupKey: string;
};

export function groupSourcesByPage(sources: ChatSource[]): DisplayCitation[] {
  const groups = new Map<string, DisplayCitation & { groupedChunks: string[] }>();
  const sorted = [...sources].sort((left, right) => (right.relevanceScore || 0) - (left.relevanceScore || 0));
  for (const source of sorted) {
    const key = `${source.documentId}:${source.documentVersionId}:${source.pageNumber}`;
    const chunkText = (source.content || source.snippet || "").trim();
    const current = groups.get(key);
    if (current) {
      if (!current.chunkIds.includes(source.chunkId)) current.chunkIds.push(source.chunkId);
      if (chunkText && !current.groupedChunks.includes(chunkText)) current.groupedChunks.push(chunkText);
      continue;
    }
    groups.set(key, {
      ...source,
      chunkIds: [source.chunkId],
      groupKey: key,
      groupedChunks: chunkText ? [chunkText] : [],
    });
  }

  return [...groups.values()].map((source) => {
    const combined = source.groupedChunks.map((chunk) => chunk.slice(0, 180).trim()).filter(Boolean).join(" … ");
    const snippet = combined.length > 420 ? `${combined.slice(0, 420).trimEnd()}…` : combined;
    return { ...source, snippet };
  });
}

export function sourceViewerHref(source: Pick<ChatSource, "documentId" | "documentVersionId" | "pageNumber">): string {
  const pageNumber = Number.isInteger(source.pageNumber) && source.pageNumber > 0 ? source.pageNumber : 1;
  return `/documents/${encodeURIComponent(source.documentId)}/versions/${encodeURIComponent(source.documentVersionId)}?page=${pageNumber}`;
}

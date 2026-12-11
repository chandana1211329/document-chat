import type { PdfPage } from "./parser";

const CHUNK_CHARS = Number(process.env.CHUNK_CHARS || 4200); // roughly 1,000 tokens
const OVERLAP_CHARS = Number(process.env.CHUNK_OVERLAP_CHARS || 600);
export type TextChunk = { pageNumber: number; chunkIndex: number; content: string };
export function chunkPages(pages: PdfPage[]): TextChunk[] {
  const chunks: TextChunk[] = [];
  for (const page of pages) {
    const paragraphs = page.text.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
    let current = "";
    const flush = () => { if (current.trim()) chunks.push({ pageNumber: page.pageNumber, chunkIndex: chunks.length, content: current.trim() }); };
    for (const paragraph of paragraphs) {
      if (paragraph.length > CHUNK_CHARS) {
        if (current) { flush(); current = ""; }
        let start = 0;
        while (start < paragraph.length) {
          let end = Math.min(start + CHUNK_CHARS, paragraph.length);
          if (end < paragraph.length) { const boundary = paragraph.lastIndexOf(" ", end); if (boundary > start + CHUNK_CHARS * 0.7) end = boundary; }
          chunks.push({ pageNumber: page.pageNumber, chunkIndex: chunks.length, content: paragraph.slice(start, end).trim() });
          start = Math.max(end - OVERLAP_CHARS, start + 1);
        }
      } else if ((current + "\n\n" + paragraph).length > CHUNK_CHARS) { flush(); current = paragraph; }
      else current = current ? `${current}\n\n${paragraph}` : paragraph;
    }
    flush();
  }
  return chunks;
}

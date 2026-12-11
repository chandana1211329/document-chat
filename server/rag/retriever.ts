import { db } from "../db/client";
import { generateEmbeddings } from "./embedder";

export type RetrievedSource = { chunkId: string; page: number; content: string; score: number };
export const RETRIEVAL_SQL = `SELECT c.id, c.page_number, c.content, 1 - (c.embedding <=> $1::vector) AS score
     FROM document_chunks c JOIN documents d ON d.id = c.document_id
     WHERE c.user_id = $2 AND c.document_id = $3 AND d.user_id = $2 AND d.is_active = true AND d.status = 'READY'
     ORDER BY c.embedding <=> $1::vector LIMIT 6`;
export async function retrieve(userId: string, documentId: string, question: string): Promise<RetrievedSource[]> {
  const [embedding] = await generateEmbeddings([question]);
  const vector = `[${embedding.join(",")}]`;
  const result = await db.query(RETRIEVAL_SQL, [vector, userId, documentId]);
  return result.rows.filter(r => Number(r.score) >= 0.25).map(r => ({ chunkId: r.id, page: r.page_number, content: r.content, score: Number(r.score) }));
}

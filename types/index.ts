export type User = { id: string; email: string };
export type DocumentRecord = { id: string; group_id: string; filename: string; file_size: number; status: string; version: number; is_active: boolean; created_at: string; version_count: number };
export type ChatSource = { documentId: string; documentName: string; page: number; chunkId: string; snippet: string };
export type ChatResponse = { answer: string; sources: ChatSource[] };

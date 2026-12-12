export type User = { id: string; email: string };
export type DocumentRecord = { id: string; group_id: string; filename: string; file_size: number; status: string; version: number; is_active: boolean; created_at: string; version_count: number };
export type DocumentVersionRecord = { id: string; document_id: string; filename: string; file_size: number; status: string; version: number; is_active: boolean; source_available?: boolean; created_at: string };
export type ChatSessionRecord = { id: string; title: string; document_id: string; document_version_id: string; filename: string; version_number: number; created_at: string; updated_at: string };
export type ChatMessageRecord = { id: string; role: "user" | "assistant"; content: string; sources: ChatSource[]; message_index: number; created_at: string };
export type ChatSource = {
  documentId: string;
  documentVersionId: string;
  versionNumber: number;
  filename: string;
  documentName: string;
  pageNumber: number;
  page: number;
  chunkId: string;
  content: string;
  relevanceScore: number;
  snippet: string;
};
export type ChatResponse = { answer: string; sources: ChatSource[] };

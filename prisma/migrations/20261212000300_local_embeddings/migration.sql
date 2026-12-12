ALTER TABLE document_chunks
  ALTER COLUMN embedding DROP NOT NULL;

ALTER TABLE document_chunks
  ADD COLUMN embedding_local vector(384);

CREATE INDEX document_chunks_embedding_local_hnsw
  ON document_chunks USING hnsw (embedding_local vector_cosine_ops);
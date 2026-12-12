ALTER TABLE document_chunks
  ADD COLUMN embedding_jina vector(512);

CREATE INDEX document_chunks_embedding_jina_hnsw
  ON document_chunks USING hnsw (embedding_jina vector_cosine_ops);
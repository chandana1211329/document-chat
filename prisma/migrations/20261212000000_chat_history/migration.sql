ALTER TABLE documents
  ADD CONSTRAINT documents_group_id_id_user_id_key UNIQUE (group_id, id, user_id);

CREATE TABLE chat_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  document_id uuid NOT NULL,
  document_version_id uuid NOT NULL,
  title text NOT NULL DEFAULT 'New chat',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chat_sessions_version_owner_fkey
    FOREIGN KEY (document_id, document_version_id, user_id)
    REFERENCES documents(group_id, id, user_id) ON DELETE CASCADE
);
CREATE INDEX chat_sessions_owner_document_version_updated
  ON chat_sessions(user_id, document_id, document_version_id, updated_at DESC);

CREATE TABLE chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_session_id uuid NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user', 'assistant')),
  content text NOT NULL,
  sources jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_messages_session_created ON chat_messages(chat_session_id, created_at);

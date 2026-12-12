ALTER TABLE chat_sessions ADD COLUMN filename text;
ALTER TABLE chat_sessions ADD COLUMN version_number integer;

UPDATE chat_sessions AS session
SET filename = document.filename,
    version_number = document.version
FROM documents AS document
WHERE document.id = session.document_version_id
  AND document.group_id = session.document_id
  AND document.user_id = session.user_id;

ALTER TABLE chat_sessions ALTER COLUMN filename SET NOT NULL;
ALTER TABLE chat_sessions ALTER COLUMN version_number SET NOT NULL;
ALTER TABLE chat_sessions DROP CONSTRAINT chat_sessions_version_owner_fkey;
ALTER TABLE documents DROP CONSTRAINT documents_group_id_id_user_id_key;

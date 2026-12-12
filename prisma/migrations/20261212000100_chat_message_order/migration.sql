ALTER TABLE chat_messages ADD COLUMN message_index integer;

WITH ordered_messages AS (
  SELECT id, row_number() OVER (PARTITION BY chat_session_id ORDER BY created_at, id)::integer AS message_index
  FROM chat_messages
)
UPDATE chat_messages AS message
SET message_index = ordered_messages.message_index
FROM ordered_messages
WHERE message.id = ordered_messages.id;

ALTER TABLE chat_messages ALTER COLUMN message_index SET NOT NULL;
DROP INDEX IF EXISTS chat_messages_session_created;
CREATE UNIQUE INDEX chat_messages_session_message_index_key
  ON chat_messages(chat_session_id, message_index);

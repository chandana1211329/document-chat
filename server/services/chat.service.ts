import { db } from "../db/client";
import { generateAnswer, type ConversationMessage } from "../rag/generator";
import { retrieve } from "../rag/retriever";
import { resolveActiveDocumentVersion, resolveDocumentVersion } from "./document-version.service";
import { AppError } from "../utils/errors";
import { storage } from "./storage.service";

export type ChatSessionSummary = {
  id: string;
  title: string;
  document_id: string;
  document_version_id: string;
  filename: string;
  version_number: number;
  created_at: string;
  updated_at: string;
};

export function titleFromQuestion(question: string): string {
  const normalized = question.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, " ").replace(/\s+/g, " ").trim();
  if (/\brole|roles|position|positions\b/.test(normalized)) return "Candidate roles";
  if (/\btechnolog(?:y|ies)|tech stack\b/.test(normalized)) return "Technologies";

  const area = normalized.match(/\b(frontend|front-end|backend|back-end|full-stack|fullstack|data|security|design|product|management)\b/)?.[0];
  if (area && /\b(hire|hiring|suitable|qualified|fit|recommend)\b/.test(normalized)) {
    const label = area.replace("front-end", "frontend").replace("back-end", "backend").replace("fullstack", "full-stack");
    return `${label[0].toUpperCase()}${label.slice(1)} suitability`;
  }

  const ignored = new Set(["what", "which", "who", "when", "where", "why", "how", "does", "do", "is", "are", "was", "were", "the", "a", "an", "this", "that", "these", "those", "about", "document", "please", "tell", "me", "can", "could", "would", "should", "you", "your", "they", "them", "she", "he"]);
  const words = normalized.split(" ").filter((word) => !ignored.has(word)).slice(0, 3);
  if (!words.length) return "Document question";
  return words.map((word) => `${word[0].toUpperCase()}${word.slice(1)}`).join(" ");
}

export async function listDocumentChats(userId: string, documentId: string, versionId?: string) {
  let version: { id: string; groupId: string; filename: string; version: number; isActive: boolean };
  let sourceAvailable = true;
  if (!versionId) {
    version = await resolveActiveDocumentVersion(userId, documentId);
  } else {
    try {
      version = await resolveDocumentVersion(userId, documentId, versionId);
    } catch (error) {
      if (!(error instanceof AppError) || error.status !== 404) throw error;
      const archived = await db.query(
        "SELECT document_id,document_version_id,filename,version_number FROM chat_sessions " +
          "WHERE user_id=$1 AND document_id=$2 AND document_version_id=$3 " +
          "ORDER BY updated_at DESC LIMIT 1",
        [userId, documentId, versionId],
      );
      if (!archived.rowCount) throw error;
      version = {
        id: archived.rows[0].document_version_id,
        groupId: archived.rows[0].document_id,
        filename: archived.rows[0].filename,
        version: archived.rows[0].version_number,
        isActive: false,
      };
      sourceAvailable = false;
    }
  }
  const sessions = await db.query(
    "SELECT id,title,document_id,document_version_id,filename,version_number,created_at,updated_at FROM chat_sessions " +
      "WHERE user_id=$1 AND document_id=$2 AND document_version_id=$3 ORDER BY updated_at DESC,created_at DESC",
    [userId, version.groupId, version.id],
  );
  if (sourceAvailable) {
    const storedFile = await db.query(
      "SELECT storage_key FROM documents WHERE id=$1 AND group_id=$2 AND user_id=$3 AND status='READY'",
      [version.id, version.groupId, userId],
    );
    sourceAvailable = Boolean(storedFile.rowCount && await storage.exists(storedFile.rows[0].storage_key));
  }
  return {
    document: {
      documentId: version.groupId,
      versionId: version.id,
      filename: version.filename,
      versionNumber: version.version,
      isActive: version.isActive,
      sourceAvailable,
    },
    chats: sessions.rows as ChatSessionSummary[],
  };
}

export async function createDocumentChat(userId: string, documentId: string, versionId?: string) {
  const version = versionId
    ? await resolveDocumentVersion(userId, documentId, versionId)
    : await resolveActiveDocumentVersion(userId, documentId);
  const created = await db.query(
    "INSERT INTO chat_sessions(user_id,document_id,document_version_id,filename,version_number,title) " +
      "VALUES($1,$2,$3,$4,$5,'New chat') " +
      "RETURNING id,title,document_id,document_version_id,filename,version_number,created_at,updated_at",
    [userId, version.groupId, version.id, version.filename, version.version],
  );
  return { session: created.rows[0] as ChatSessionSummary, document: version };
}

export async function getDocumentChat(userId: string, documentId: string, chatId: string) {
  const result = await db.query(
    "SELECT cs.id,cs.title,cs.document_id,cs.document_version_id,cs.filename,cs.version_number,cs.created_at,cs.updated_at, " +
      "COALESCE(d.filename,cs.filename) AS filename,COALESCE(d.version,cs.version_number) AS version, " +
      "COALESCE(d.is_active,false) AS is_active,(d.id IS NOT NULL) AS source_available,d.storage_key " +
      "FROM chat_sessions cs LEFT JOIN documents d ON d.id=cs.document_version_id AND d.group_id=cs.document_id " +
      "AND d.user_id=cs.user_id AND d.status='READY' " +
      "WHERE cs.id=$1 AND cs.user_id=$2 AND (cs.document_id=$3 OR cs.document_version_id=$3) LIMIT 1",
    [chatId, userId, documentId],
  );
  if (!result.rowCount) throw new AppError(404, "CHAT_NOT_FOUND", "Conversation not found.");
  result.rows[0].source_available = result.rows[0].source_available
    ? await storage.exists(result.rows[0].storage_key)
    : false;
  delete result.rows[0].storage_key;
  const messages = await db.query(
    "SELECT id,role,content,sources,message_index,created_at FROM chat_messages WHERE chat_session_id=$1 ORDER BY message_index ASC",
    [chatId],
  );
  return { session: result.rows[0], messages: messages.rows };
}

export async function deleteDocumentChat(userId: string, documentId: string, chatId: string) {
  const deleted = await db.query(
    "DELETE FROM chat_sessions WHERE id=$1 AND user_id=$2 AND (document_id=$3 OR document_version_id=$3) RETURNING id",
    [chatId, userId, documentId],
  );
  if (!deleted.rowCount) throw new AppError(404, "CHAT_NOT_FOUND", "Conversation not found.");
}

export async function sendDocumentChatMessage(
  userId: string,
  documentId: string,
  chatId: string,
  question: string,
) {
  const { session } = await getDocumentChat(userId, documentId, chatId);
  if (!session.source_available) {
    throw new AppError(410, "SOURCE_UNAVAILABLE", "The document version for this conversation is no longer available.");
  }
  const historyRows = await db.query(
    "SELECT role,content FROM chat_messages WHERE chat_session_id=$1 ORDER BY message_index DESC LIMIT 8",
    [chatId],
  );
  const history: ConversationMessage[] = historyRows.rows.reverse().map((row) => ({
    role: row.role as ConversationMessage["role"],
    content: String(row.content).slice(0, 4000),
  }));

  const sources = await retrieve(userId, session.document_id, session.document_version_id, question);
  if (process.env.NODE_ENV !== "production") {
    console.info("rag_retrieval_scope", {
      documentId: session.document_id,
      activeVersionId: session.document_version_id,
      retrievedChunkIds: sources.map((source) => source.chunkId),
      retrievedChunkVersionIds: sources.map((source) => source.documentVersionId),
      sourcePages: sources.map((source) => source.pageNumber),
    });
  }
  const answer = await generateAnswer(question, sources, history);
  const title = session.title === "New chat" ? titleFromQuestion(question) : session.title;

  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const owned = await client.query(
      "SELECT id FROM chat_sessions WHERE id=$1 AND user_id=$2 AND document_id=$3 FOR UPDATE",
      [chatId, userId, session.document_id],
    );
    if (!owned.rowCount) throw new AppError(404, "CHAT_NOT_FOUND", "Conversation not found.");
    const lastIndex = await client.query(
      "SELECT COALESCE(MAX(message_index),0)::int AS value FROM chat_messages WHERE chat_session_id=$1",
      [chatId],
    );
    const nextIndex = Number(lastIndex.rows[0].value) + 1;
    const userMessage = await client.query(
      "INSERT INTO chat_messages(chat_session_id,role,content,message_index) VALUES($1,'user',$2,$3) " +
        "RETURNING id,role,content,sources,message_index,created_at",
      [chatId, question, nextIndex],
    );
    const assistantMessage = await client.query(
      "INSERT INTO chat_messages(chat_session_id,role,content,sources,message_index) VALUES($1,'assistant',$2,$3::jsonb,$4) " +
        "RETURNING id,role,content,sources,message_index,created_at",
      [chatId, answer, JSON.stringify(sources.map((source) => ({
        documentId: source.documentId,
        documentVersionId: source.documentVersionId,
        versionNumber: source.versionNumber,
        filename: source.filename,
        documentName: source.filename,
        pageNumber: source.pageNumber,
        page: source.pageNumber,
        chunkId: source.chunkId,
        content: source.content,
        relevanceScore: source.score,
        snippet: source.content.slice(0, 700),
      }))), nextIndex + 1],
    );
    const updatedSession = await client.query(
      "UPDATE chat_sessions SET title=$1,updated_at=clock_timestamp() WHERE id=$2 AND user_id=$3 " +
        "RETURNING id,title,document_id,document_version_id,filename,version_number,created_at,updated_at",
      [title, chatId, userId],
    );
    await client.query("COMMIT");
    return {
      session: updatedSession.rows[0] as ChatSessionSummary,
      userMessage: userMessage.rows[0],
      assistantMessage: assistantMessage.rows[0],
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

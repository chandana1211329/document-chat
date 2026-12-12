import { db } from "../db/client";
import { AppError } from "../utils/errors";

export type ActiveDocumentVersion = {
  id: string;
  groupId: string;
  filename: string;
  version: number;
  isActive: boolean;
};

export type DocumentVersionQueryer = (
  sql: string,
  values: string[],
) => Promise<{ rows: Array<Record<string, unknown>> }>;

const databaseQuery: DocumentVersionQueryer = async (sql, values) => {
  const result = await db.query(sql, values);
  return { rows: result.rows };
};

export async function resolveActiveDocumentVersion(
  userId: string,
  selectedDocumentId: string,
  query: DocumentVersionQueryer = databaseQuery,
): Promise<ActiveDocumentVersion> {
  const selectedResult = await query(
    "SELECT group_id FROM documents WHERE (id=$1 OR group_id=$1) AND user_id=$2 LIMIT 1",
    [selectedDocumentId, userId],
  );
  if (!selectedResult.rows.length) {
    throw new AppError(404, "DOCUMENT_NOT_FOUND", "Document not found.");
  }

  const groupId = String(selectedResult.rows[0].group_id);
  const activeResult = await query(
    "SELECT id,group_id,filename,version FROM documents " +
      "WHERE user_id=$1 AND group_id=$2 AND is_active=true AND status='READY' " +
      "ORDER BY version DESC,updated_at DESC LIMIT 1",
    [userId, groupId],
  );
  if (!activeResult.rows.length) {
    throw new AppError(409, "DOCUMENT_NOT_READY", "The current document version is not ready yet.");
  }

  const row = activeResult.rows[0];
  return {
    id: String(row.id),
    groupId: String(row.group_id),
    filename: String(row.filename),
    version: Number(row.version),
    isActive: true,
  };
}

export async function resolveDocumentVersion(
  userId: string,
  selectedDocumentId: string,
  versionId: string,
  query: DocumentVersionQueryer = databaseQuery,
): Promise<ActiveDocumentVersion> {
  const selectedResult = await query(
    "SELECT group_id FROM documents WHERE (id=$1 OR group_id=$1) AND user_id=$2 LIMIT 1",
    [selectedDocumentId, userId],
  );
  if (!selectedResult.rows.length) {
    throw new AppError(404, "DOCUMENT_NOT_FOUND", "Document not found.");
  }

  const groupId = String(selectedResult.rows[0].group_id);
  const versionResult = await query(
    "SELECT id,group_id,filename,version,is_active FROM documents " +
      "WHERE id=$1 AND group_id=$2 AND user_id=$3 AND status='READY' LIMIT 1",
    [versionId, groupId, userId],
  );
  if (!versionResult.rows.length) {
    throw new AppError(404, "DOCUMENT_VERSION_NOT_FOUND", "Document version not found.");
  }
  const row = versionResult.rows[0];
  return {
    id: String(row.id),
    groupId: String(row.group_id),
    filename: String(row.filename),
    version: Number(row.version),
    isActive: Boolean(row.is_active),
  };
}

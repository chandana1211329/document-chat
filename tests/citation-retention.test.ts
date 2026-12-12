import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { db } from "../server/db/client";
import { sendDocumentChatMessage, createDocumentChat, getDocumentChat, listDocumentChats } from "../server/services/chat.service";
import { storage } from "../server/services/storage.service";
import { AppError } from "../server/utils/errors";

test("historical source metadata survives version deletion and becomes unavailable without redirecting", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const userId = randomUUID();
  const groupId = randomUUID();
  const version1Id = randomUUID();
  const version2Id = randomUUID();
  const oldPdfKey = `citation-test/${userId}/${version1Id}.pdf`;
  let userCreated = false;
  let fileCreated = false;

  try {
    await db.query("INSERT INTO users(id,email,password_hash) VALUES($1,$2,'test-only')", [
      userId,
      `citation-retention-${randomUUID()}@example.invalid`,
    ]);
    userCreated = true;
    await storage.save(oldPdfKey, Buffer.from("%PDF-1.4 test fixture"));
    fileCreated = true;
    await db.query(
      "INSERT INTO documents(id,group_id,user_id,filename,storage_key,mime_type,file_size,status,version,is_active) " +
        "VALUES($1,$3,$2,'Resume.pdf',$4,'application/pdf',100,'READY',1,false), " +
        "($5,$3,$2,'Resume.pdf','citation-test/current.pdf','application/pdf',100,'READY',2,true)",
      [version1Id, userId, groupId, oldPdfKey, version2Id],
    );

    const chat = await createDocumentChat(userId, groupId, version1Id);
    const citation = {
      documentId: groupId,
      documentVersionId: version1Id,
      versionNumber: 1,
      filename: "Resume.pdf",
      pageNumber: 4,
      chunkId: randomUUID(),
      content: "Version 1 page 4 evidence",
      relevanceScore: 0.91,
      snippet: "Version 1 page 4 evidence",
    };
    await db.query(
      "INSERT INTO chat_messages(chat_session_id,role,content,sources,message_index) " +
        "VALUES($1,'user','Question','[]'::jsonb,1),($1,'assistant','Answer',$2::jsonb,2)",
      [chat.session.id, JSON.stringify([citation])],
    );

    const beforeDelete = await getDocumentChat(userId, groupId, chat.session.id);
    assert.equal(beforeDelete.session.source_available, true);
    await db.query("DELETE FROM documents WHERE id=$1 AND user_id=$2", [version1Id, userId]);
    await storage.delete(oldPdfKey);
    fileCreated = false;

    const afterDelete = await getDocumentChat(userId, groupId, chat.session.id);
    assert.equal(afterDelete.session.document_version_id, version1Id);
    assert.equal(afterDelete.session.version, 1);
    assert.equal(afterDelete.session.source_available, false);
    assert.equal(afterDelete.messages[1].sources[0].documentVersionId, version1Id);
    assert.equal(afterDelete.messages[1].sources[0].pageNumber, 4);

    const archivedChats = await listDocumentChats(userId, groupId, version1Id);
    assert.equal(archivedChats.document.versionId, version1Id);
    assert.equal(archivedChats.document.versionNumber, 1);
    assert.equal(archivedChats.document.sourceAvailable, false);
    assert.equal(archivedChats.chats[0].id, chat.session.id);

    await assert.rejects(
      getDocumentChat(randomUUID(), groupId, chat.session.id),
      (error: unknown) => error instanceof AppError && error.status === 404,
    );
    await assert.rejects(
      sendDocumentChatMessage(userId, groupId, chat.session.id, "Try to ask again"),
      (error: unknown) => error instanceof AppError && error.status === 410,
    );
  } finally {
    if (fileCreated) await storage.delete(oldPdfKey);
    if (userCreated) await db.query("DELETE FROM users WHERE id=$1", [userId]);
  }
});

import { Router } from "express";
import multer from "multer";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { db } from "../db/client";
import { requireAuth } from "../middleware/auth.middleware";
import { AppError } from "../utils/errors";
import { storage } from "../services/storage.service";
import { parsePdf } from "../rag/parser";
import { chunkPages } from "../rag/chunker";
import { embedDocuments } from "../rag/embedder";

export const documentRouter = Router();
const maxBytes = Number(process.env.MAX_UPLOAD_MB || 20) * 1024 * 1024;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: maxBytes, files: 1 } });
documentRouter.use(requireAuth);

documentRouter.get("/", async (req, res, next) => {
  try {
    const result = await db.query(`SELECT d.id,d.group_id,d.filename,d.file_size,d.status,d.version,d.is_active,d.created_at,
      (SELECT count(*)::int FROM documents x WHERE x.user_id=d.user_id AND x.group_id=d.group_id) AS version_count
      FROM documents d WHERE d.user_id=$1 AND (d.is_active=true OR d.status='DELETING') ORDER BY d.created_at DESC`, [req.userId]);
    res.json({ documents: result.rows });
  } catch (e) { next(e); }
});

documentRouter.get("/:documentId/versions", async (req, res, next) => {
  try {
    const group = await db.query(
      "SELECT group_id FROM documents WHERE user_id=$1 AND (group_id=$2 OR id=$2) LIMIT 1",
      [req.userId, req.params.documentId],
    );
    if (!group.rowCount) throw new AppError(404, "DOCUMENT_NOT_FOUND", "Document not found.");
    const groupId = group.rows[0].group_id as string;
    const versions = await db.query(
      "SELECT id,group_id AS document_id,filename,file_size,status,version,is_active,created_at " +
        "FROM documents WHERE user_id=$1 AND group_id=$2 ORDER BY version DESC",
      [req.userId, groupId],
    );
    res.json({ documentId: groupId, versions: versions.rows });
  } catch (e) { next(e); }
});

documentRouter.get("/:documentId/versions/:versionId/file", async (req, res, next) => {
  try {
    const version = await db.query(
      "SELECT filename,storage_key,status FROM documents " +
        "WHERE id=$1 AND group_id=$2 AND user_id=$3 LIMIT 1",
      [req.params.versionId, req.params.documentId, req.userId],
    );
    if (!version.rowCount) throw new AppError(404, "DOCUMENT_VERSION_NOT_FOUND", "Document version not found.");
    if (version.rows[0].status !== "READY") {
      throw new AppError(409, "DOCUMENT_NOT_READY", "This document version is not ready to view.");
    }
    let pdf: Buffer;
    try { pdf = await storage.get(version.rows[0].storage_key); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        throw new AppError(404, "SOURCE_UNAVAILABLE", "Source no longer available.");
      }
      throw error;
    }
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(version.rows[0].filename)}`);
    res.setHeader("Cache-Control", "private, no-store");
    res.send(pdf);
  } catch (e) { next(e); }
});

documentRouter.get("/:documentId/versions/:versionId", async (req, res, next) => {
  try {
    const version = await db.query(
      "SELECT id,group_id AS document_id,filename,file_size,status,version,is_active,storage_key,created_at " +
        "FROM documents WHERE id=$1 AND group_id=$2 AND user_id=$3 LIMIT 1",
      [req.params.versionId, req.params.documentId, req.userId],
    );
    if (!version.rowCount) throw new AppError(404, "DOCUMENT_VERSION_NOT_FOUND", "Document version not found.");
    const { storage_key: storageKey, ...metadata } = version.rows[0];
    const sourceAvailable = metadata.status === "READY" && await storage.exists(storageKey);
    res.json({ version: { ...metadata, source_available: sourceAvailable } });
  } catch (e) { next(e); }
});

documentRouter.post("/", upload.single("file"), async (req, res, next) => {
  let docId: string | undefined;
  let key: string | undefined;
  try {
    const file = req.file;
    if (!file) throw new AppError(400, "FILE_REQUIRED", "Choose a PDF to upload.");

    if (path.extname(file.originalname).toLowerCase() !== ".pdf" || file.mimetype !== "application/pdf" || file.buffer.subarray(0, 5).toString() !== "%PDF-") throw new AppError(415, "INVALID_FILE", "Only valid PDF files are supported.");
    const filename = path.basename(file.originalname).replace(/[\\/\u0000-\u001f]/g, "_").slice(0, 180) || "document.pdf";
    const userId = req.userId!;
    const groupResult = await db.query("SELECT group_id,COALESCE(MAX(version),0)::int AS version FROM documents WHERE user_id=$1 AND lower(filename)=lower($2) GROUP BY group_id ORDER BY max(created_at) DESC LIMIT 1", [userId, filename]);
    const groupId = groupResult.rows[0]?.group_id || randomUUID();
    const version = (groupResult.rows[0]?.version || 0) + 1;
    docId = randomUUID(); key = `${userId}/${docId}.pdf`;
    await storage.save(key, file.buffer);
    await db.query("INSERT INTO documents(id,group_id,user_id,filename,storage_key,mime_type,file_size,status,version,is_active) VALUES($1,$2,$3,$4,$5,'application/pdf',$6,'PROCESSING',$7,false)", [docId, groupId, userId, filename, key, file.size, version]);
    const pages = await parsePdf(file.buffer);
    if (!pages.length) throw new AppError(422, "EMPTY_PDF", "No readable text was found in this PDF.");
    const chunks = chunkPages(pages);
    if (!chunks.length) throw new AppError(422, "EMPTY_PDF", "No readable text was found in this PDF.");
    const vectors = await embedDocuments(chunks.map(c => c.content));
    if (vectors.length !== chunks.length) throw new Error("Embedding count mismatch");
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      for (let i = 0; i < chunks.length; i++) {
        const c = chunks[i];
        await client.query("INSERT INTO document_chunks(document_id,user_id,chunk_index,page_number,content,embedding_jina) VALUES($1,$2,$3,$4,$5,$6::vector)", [docId, userId, c.chunkIndex, c.pageNumber, c.content, `[${vectors[i].join(",")}]`]);
      }
      await client.query("UPDATE documents SET is_active=false, updated_at=now() WHERE user_id=$1 AND group_id=$2", [userId, groupId]);
      await client.query("UPDATE documents SET is_active=true,status='READY',updated_at=now() WHERE id=$1 AND user_id=$2", [docId, userId]);
      await client.query("COMMIT");
    } catch (e) { await client.query("ROLLBACK"); throw e; } finally { client.release(); }
    console.info("document_ingested", { userId, documentId: docId, pageCount: pages.length, chunkCount: chunks.length, version });
    res.status(201).json({ document: { id: docId, group_id: groupId, filename, file_size: file.size, status: "READY", version, is_active: true, created_at: new Date().toISOString(), version_count: version, pageCount: pages.length } });
  } catch (e) {
    if (docId) await db.query("UPDATE documents SET status='FAILED',is_active=false,updated_at=now() WHERE id=$1", [docId]).catch(() => {});
    if (key) await storage.delete(key).catch(() => {});
    console.error("document_ingestion_failed", { documentId: docId, message: e instanceof Error ? e.message : "Unknown error" });
    next(e);
  }
});

documentRouter.delete("/:id", async (req, res, next) => {
  try {
    const owned = await db.query("SELECT group_id FROM documents WHERE id=$1 AND user_id=$2", [req.params.id, req.userId]);
    if (!owned.rowCount) throw new AppError(404, "DOCUMENT_NOT_FOUND", "Document not found.");
    const versions = await db.query("SELECT id,storage_key FROM documents WHERE group_id=$1 AND user_id=$2", [owned.rows[0].group_id, req.userId]);
    // Make the whole group unreachable before touching storage. A failed unlink can be retried
    // against the still-present rows, while retrieval already excludes DELETING documents.
    await db.query("UPDATE documents SET is_active=false,status='DELETING',updated_at=now() WHERE group_id=$1 AND user_id=$2", [owned.rows[0].group_id, req.userId]);
    await Promise.all(versions.rows.map(v => storage.delete(v.storage_key)));
    await db.query("DELETE FROM documents WHERE group_id=$1 AND user_id=$2", [owned.rows[0].group_id, req.userId]);
    console.info("document_deleted", { userId: req.userId, groupId: owned.rows[0].group_id, versions: versions.rowCount });
    res.status(204).end();
  } catch (e) { next(e); }
});

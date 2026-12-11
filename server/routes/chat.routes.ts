import { Router } from "express";
import { db } from "../db/client";
import { requireAuth } from "../middleware/auth.middleware";
import { AppError } from "../utils/errors";
import { chatSchema } from "../utils/validation";
import { retrieve } from "../rag/retriever";
import { generateAnswer } from "../rag/generator";

export const chatRouter = Router();
chatRouter.use(requireAuth);
chatRouter.post("/", async (req, res, next) => {
  try {
    const parsed = chatSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(400, "INVALID_INPUT", "Enter a question of up to 2,000 characters.");
    const { documentId, question } = parsed.data;
    const doc = await db.query("SELECT id,filename,status FROM documents WHERE id=$1 AND user_id=$2 AND is_active=true", [documentId, req.userId]);
    if (!doc.rowCount) throw new AppError(404, "DOCUMENT_NOT_FOUND", "Document not found.");
    if (doc.rows[0].status !== "READY") throw new AppError(409, "DOCUMENT_NOT_READY", "This document is still processing.");
    const sources = await retrieve(req.userId!, documentId, question);
    const answer = await generateAnswer(question, sources);
    res.json({ answer, sources: sources.map(s => ({ documentId, documentName: doc.rows[0].filename, page: s.page, chunkId: s.chunkId, snippet: s.content.slice(0, 700) })) });
    console.info("chat_answered", { userId: req.userId, documentId, sourceCount: sources.length });
  } catch (e) { next(e); }
});

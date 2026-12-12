import { Router } from "express";
import { requireAuth } from "../middleware/auth.middleware";
import { AppError } from "../utils/errors";
import { chatMessageSchema, chatSchema, chatSessionSchema, uuidSchema } from "../utils/validation";
import {
  createDocumentChat,
  deleteDocumentChat,
  getDocumentChat,
  listDocumentChats,
  sendDocumentChatMessage,
} from "../services/chat.service";

export const chatRouter = Router();
chatRouter.use(requireAuth);

function routeUuid(value: string | undefined, label: string): string {
  const result = uuidSchema.safeParse(value);
  if (!result.success) throw new AppError(400, "INVALID_INPUT", `Invalid ${label}.`);
  return result.data;
}

chatRouter.get("/documents/:documentId/sessions", async (req, res, next) => {
  try {
    const documentId = routeUuid(req.params.documentId, "document ID");
    const requestedVersionId = typeof req.query.versionId === "string"
      ? routeUuid(req.query.versionId, "version ID")
      : undefined;
    res.json(await listDocumentChats(req.userId!, documentId, requestedVersionId));
  } catch (e) { next(e); }
});

chatRouter.post("/documents/:documentId/sessions", async (req, res, next) => {
  try {
    const documentId = routeUuid(req.params.documentId, "document ID");
    const parsed = chatSessionSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new AppError(400, "INVALID_INPUT", "Choose a valid document version.");
    const result = await createDocumentChat(req.userId!, documentId, parsed.data.versionId);
    res.status(201).json(result);
  } catch (e) { next(e); }
});

chatRouter.get("/documents/:documentId/sessions/:chatId", async (req, res, next) => {
  try {
    const documentId = routeUuid(req.params.documentId, "document ID");
    const chatId = routeUuid(req.params.chatId, "chat ID");
    res.json(await getDocumentChat(req.userId!, documentId, chatId));
  } catch (e) { next(e); }
});

chatRouter.delete("/documents/:documentId/sessions/:chatId", async (req, res, next) => {
  try {
    const documentId = routeUuid(req.params.documentId, "document ID");
    const chatId = routeUuid(req.params.chatId, "chat ID");
    await deleteDocumentChat(req.userId!, documentId, chatId);
    res.status(204).end();
  } catch (e) { next(e); }
});

chatRouter.post("/documents/:documentId/sessions/:chatId/messages", async (req, res, next) => {
  try {
    const documentId = routeUuid(req.params.documentId, "document ID");
    const chatId = routeUuid(req.params.chatId, "chat ID");
    const parsed = chatMessageSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(400, "INVALID_INPUT", "Enter a question of up to 2,000 characters.");
    res.json(await sendDocumentChatMessage(req.userId!, documentId, chatId, parsed.data.question));
  } catch (e) { next(e); }
});

// Keep the original endpoint compatible while persisting messages into a version-bound session.
chatRouter.post("/", async (req, res, next) => {
  try {
    const parsed = chatSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(400, "INVALID_INPUT", "Enter a question of up to 2,000 characters.");
    const { documentId, question } = parsed.data;
    const listing = await listDocumentChats(req.userId!, documentId);
    const logicalDocumentId = listing.document.documentId;
    const session = listing.chats[0]
      ? { session: listing.chats[0] }
      : await createDocumentChat(req.userId!, logicalDocumentId);
    const sent = await sendDocumentChatMessage(req.userId!, logicalDocumentId, session.session.id, question);
    res.json({
      chatId: sent.session.id,
      answer: sent.assistantMessage.content,
      sources: sent.assistantMessage.sources,
    });
  } catch (e) { next(e); }
});

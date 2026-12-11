import type { ErrorRequestHandler } from "express";
import { AppError } from "../utils/errors";

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof AppError) { res.status(error.status).json({ error: { code: error.code, message: error.message } }); return; }
  if (error?.code === "LIMIT_FILE_SIZE") { res.status(413).json({ error: { code: "FILE_TOO_LARGE", message: "The PDF exceeds the upload size limit." } }); return; }
  console.error("request_failed", { message: error instanceof Error ? error.message : "Unknown error" });
  res.status(500).json({ error: { code: "INTERNAL_ERROR", message: "Something went wrong. Please try again." } });
};

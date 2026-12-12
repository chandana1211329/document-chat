import "dotenv/config";
import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import morgan from "morgan";
import { authRouter } from "./routes/auth.routes";
import { documentRouter } from "./routes/document.routes";
import { chatRouter } from "./routes/chat.routes";
import { errorHandler } from "./middleware/error.middleware";
import { AppError } from "./utils/errors";

const app = express();
app.disable("x-powered-by");
const webOrigin = process.env.WEB_ORIGIN || "http://localhost:3000";
app.use(cors({ origin: webOrigin, credentials: true }));
app.use((req, _res, next) => {
  const origin = req.get("origin");
  if (origin && !["GET", "HEAD", "OPTIONS"].includes(req.method) && origin !== webOrigin) {
    next(new AppError(403, "INVALID_ORIGIN", "This request origin is not allowed."));
    return;
  }
  next();
});
app.use(express.json({ limit: "32kb" }));
app.use(cookieParser());
app.use(morgan("tiny", { skip: (_req, res) => res.statusCode < 400 }));
app.get("/health", (_req, res) => res.json({ status: "ok" }));
app.use("/api/auth", authRouter);
app.use("/api/documents", documentRouter);
app.use("/api/chat", chatRouter);
app.use((_req, _res, next) => next(new AppError(404, "NOT_FOUND", "The requested endpoint was not found.")));
app.use(errorHandler);
const port = Number(process.env.API_PORT || 4000);
app.listen(port, () => console.info(`API listening on ${port}`));

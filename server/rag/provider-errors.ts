import { AppError } from "../utils/errors";

export function translateGroqError(status: number): never {
  if (status === 401 || status === 403) {
    throw new AppError(503, "AI_KEY_REJECTED", "Groq rejected the API key or project access. Check GROQ_API_KEY in .env.");
  }
  if (status === 429) {
    throw new AppError(503, "AI_RATE_LIMITED", "The Groq API rate limit was reached. Wait a moment and try again.");
  }
  if (status === 408 || status === 504) {
    throw new AppError(503, "AI_TIMEOUT", "Groq took too long to respond. Please try again.");
  }
  if (status === 404) {
    throw new AppError(503, "AI_MODEL_UNAVAILABLE", "The configured Groq model is unavailable. Check GROQ_MODEL in .env.");
  }
  if (status >= 500) {
    throw new AppError(503, "AI_TEMPORARILY_UNAVAILABLE", "Groq is temporarily unavailable. Please wait a moment and try again.");
  }
  throw new AppError(503, "AI_PROVIDER_ERROR", "Groq could not process the chat request. Check the configured model and try again.");
}

export function translateProviderError(error: unknown): never {
  if (error instanceof AppError) throw error;
  throw new AppError(503, "AI_PROVIDER_ERROR", "The chat provider could not complete the request. Please try again.");
}
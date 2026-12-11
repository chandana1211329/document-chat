import { AppError } from "../utils/errors";

export function translateProviderError(error: unknown): never {
  if (typeof error === "object" && error !== null) {
    const providerError = error as { status?: number; code?: string };
    if (providerError.status === 429 && providerError.code === "credit_balance_exhausted") {
      throw new AppError(503, "AI_CREDITS_EXHAUSTED", "The OpenAI project has no available API credits. Add credits or configure a project with active billing.");
    }
    if (providerError.status === 429) {
      throw new AppError(503, "AI_RATE_LIMITED", "The AI provider rate limit was reached. Wait a moment and try again.");
    }
    if (providerError.status === 401) {
      throw new AppError(503, "AI_KEY_REJECTED", "The AI provider rejected the API key. Check OPENAI_API_KEY in .env.");
    }
  }
  throw error;
}
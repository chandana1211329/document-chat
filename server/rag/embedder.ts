import OpenAI from "openai";
import { AppError } from "../utils/errors";
import { translateProviderError } from "./provider-errors";

const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY || "missing" });
const model = process.env.OPENAI_EMBEDDING_MODEL || "text-embedding-3-small";
export async function generateEmbeddings(texts: string[]): Promise<number[][]> {
  if (!process.env.OPENAI_API_KEY) throw new AppError(503, "AI_NOT_CONFIGURED", "AI service is not configured.");
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 64) {
    try {
      const response = await client.embeddings.create({ model, input: texts.slice(i, i + 64) });
      out.push(...response.data.sort((a, b) => a.index - b.index).map(x => x.embedding));
    } catch (error) { translateProviderError(error); }
  }
  return out;
}
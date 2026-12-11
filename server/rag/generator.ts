import OpenAI from "openai";
import { AppError } from "../utils/errors";
import { translateProviderError } from "./provider-errors";
import type { RetrievedSource } from "./retriever";

const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY || "missing" });
export async function generateAnswer(question: string, sources: RetrievedSource[]) {
  if (!sources.length) return "I couldn't find enough relevant information in the uploaded document to answer that reliably.";
  if (!process.env.OPENAI_API_KEY) throw new AppError(503, "AI_NOT_CONFIGURED", "AI service is not configured.");
  const context = sources.map((s, i) => `[${i + 1}] Page ${s.page}: ${s.content}`).join("\n\n");
  let response;
  try {
    response = await client.chat.completions.create({
      model: process.env.OPENAI_CHAT_MODEL || "gpt-4o-mini", temperature: 0,
      messages: [
        { role: "system", content: "You answer questions using only the supplied document excerpts. If the excerpts do not support an answer, say you could not find it. Never use outside knowledge or invent details, quotations, page numbers, or citations. Cite factual claims using the excerpt numbers exactly as [1]. Keep the response concise." },
        { role: "user", content: `Question: ${question}\n\nDocument excerpts:\n${context}` }
      ]
    });
  } catch (error) { translateProviderError(error); }
  return response.choices[0]?.message.content?.trim() || "I couldn't find enough relevant information in the uploaded document to answer that reliably.";
}
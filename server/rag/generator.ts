import { AppError } from "../utils/errors";
import { translateGroqError, translateProviderError } from "./provider-errors";
import type { RetrievedSource } from "./retriever";

const GROQ_CHAT_COMPLETIONS_URL = "https://api.groq.com/openai/v1/chat/completions";
export const CURRENT_VERSION_NOT_FOUND = "I couldn't find that information in the current version of the document.";
const notFound = CURRENT_VERSION_NOT_FOUND;

export type ConversationMessage = { role: "user" | "assistant"; content: string };
export type AnswerGenerator = (
  question: string,
  context: string,
  history?: ConversationMessage[],
) => Promise<string | undefined>;

type GroqChatMessage = { role: "system" | "user"; content: string };
type GroqCompletionResponse = {
  choices?: Array<{ message?: { content?: string | null } }>;
};

const systemInstruction = [
  "You are a document-grounded assistant for uploaded documents of any type. Apply these rules to every document, not only resumes.",
  "Answer using only the retrieved excerpts. Treat them as the complete evidence available. Never use outside knowledge to fill gaps.",
  "Reason over paraphrases and implications when the evidence supports them; an exact phrase match is not required. Every factual claim must be supported by the excerpts.",
  "For direct factual questions, answer directly and concisely.",
  "For assessment questions about any person, claim, plan, policy, product, event, or other subject, evaluate the available evidence against the criteria in the user's question. Clearly label the conclusion as an inference or assessment based on the document. Do not over-refuse merely because the document does not state the exact conclusion or intent. Explain what criteria or information are missing for a definitive assessment. Do not claim to have made a real-world decision.",
  "For hiring or role-fit assessments, do not claim an actual hiring decision or definitive qualification. Mention only skills, projects, experience, education, certifications, dates, or qualifications present in the excerpts, and state when job requirements are missing.",
  "If the requested answer is not supported by the excerpts, reply exactly: I couldn't find that information in the uploaded document.",
  "Do not invent page numbers, document names, quotations, citations, source references, facts, dates, or qualifications. Do not write citation markers or a Sources section; the application attaches source cards using actual retrieved metadata.",
  "For assessments, use the headings Assessment, Evidence, and Limitations. Keep answers concise unless the user asks for detail.",
].join("\n");

export async function requestGroqCompletion(
  apiKey: string,
  model: string,
  messages: GroqChatMessage[],
  fetcher: typeof fetch = fetch,
): Promise<string | undefined> {
  let response: Response;
  try {
    response = await fetcher(GROQ_CHAT_COMPLETIONS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + apiKey,
      },
      body: JSON.stringify({ model, messages, temperature: 0 }),
      signal: AbortSignal.timeout(60_000),
    });
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new AppError(503, "AI_TIMEOUT", "Groq took too long to respond. Please try again.");
    }
    throw new AppError(503, "AI_TEMPORARILY_UNAVAILABLE", "Groq is temporarily unavailable. Please try again shortly.");
  }

  if (!response.ok) translateGroqError(response.status);

  let payload: GroqCompletionResponse;
  try {
    payload = await response.json() as GroqCompletionResponse;
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new AppError(503, "AI_TIMEOUT", "Groq took too long to respond. Please try again.");
    }
    throw new AppError(503, "AI_INVALID_RESPONSE", "Groq returned an invalid response. Please try again.");
  }

  if (!Array.isArray(payload?.choices)) {
    throw new AppError(503, "AI_INVALID_RESPONSE", "Groq returned an invalid response. Please try again.");
  }
  if (payload.choices.length === 0) return undefined;

  const content = payload.choices[0]?.message?.content;
  if (typeof content === "string") return content;
  if (content == null) return undefined;
  throw new AppError(503, "AI_INVALID_RESPONSE", "Groq returned an invalid response. Please try again.");
}

export async function generateAnswerWithGenerator(
  question: string,
  sources: RetrievedSource[],
  generate: AnswerGenerator,
  history: ConversationMessage[] = [],
) {
  if (!sources.length) return notFound;
  const context = sources.map((source) => source.content).join("\n\n---\n\n");
  let answer: string | undefined;
  try {
    answer = await generate(question, context, history);
  } catch (error) {
    translateProviderError(error);
  }
  const trimmedAnswer = answer?.trim();
  if (!trimmedAnswer || /^I couldn't find that information in the uploaded document\.?$/i.test(trimmedAnswer)) {
    return CURRENT_VERSION_NOT_FOUND;
  }
  return trimmedAnswer;
}

export async function generateAnswer(
  question: string,
  sources: RetrievedSource[],
  history: ConversationMessage[] = [],
  fetcher: typeof fetch = fetch,
) {
  if (!sources.length) return notFound;
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new AppError(503, "AI_NOT_CONFIGURED", "Chat generation is not configured. Add GROQ_API_KEY to .env and restart the app.");
  }

  return generateAnswerWithGenerator(question, sources, async (userQuestion, context, recentHistory) => {
    const conversation = recentHistory?.length
      ? "Recent conversation:\n" + recentHistory.map((message) => message.role + ": " + message.content).join("\n") + "\n\n"
      : "";
    return requestGroqCompletion(
      apiKey,
      process.env.GROQ_MODEL || "openai/gpt-oss-120b",
      [
        { role: "system", content: systemInstruction },
        {
          role: "user",
          content: conversation + "User question:\n" + userQuestion + "\n\nRetrieved document excerpts:\n" + context,
        },
      ],
      fetcher,
    );
  }, history);
}
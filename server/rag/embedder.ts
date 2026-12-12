import { AppError } from "../utils/errors";

export const EMBEDDING_MODEL_ID =
  process.env.JINA_EMBEDDING_MODEL || "jina-embeddings-v5-text-small";
export const EMBEDDING_DIMENSIONS = 512;
const JINA_EMBEDDINGS_URL = "https://api.jina.ai/v1/embeddings";
const EMBEDDING_BATCH_SIZE = 16;
const MAX_RATE_LIMIT_ATTEMPTS = 3;

export type EmbeddingTask = "retrieval.passage" | "retrieval.query";
export type LegacyEmbeddingTask = "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY";

type JinaEmbeddingItem = {
  index?: number;
  embedding?: unknown;
};

type JinaEmbeddingResponse = {
  data?: JinaEmbeddingItem[];
};

export type JinaEmbeddingServiceOptions = {
  apiKey?: () => string | undefined;
  model?: string;
  dimensions?: number;
  fetcher?: typeof fetch;
  sleep?: (milliseconds: number) => Promise<void>;
};

function providerUnavailable(): AppError {
  return new AppError(
    503,
    "EMBEDDING_UNAVAILABLE",
    "Embedding service temporarily unavailable.",
  );
}

function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return undefined;
  return Math.max(0, timestamp - Date.now());
}

function parseEmbeddings(payload: unknown, expectedCount: number): number[][] {
  if (!payload || typeof payload !== "object") {
    throw new AppError(502, "EMBEDDING_INVALID_RESPONSE", "Embedding service returned an invalid response.");
  }
  const data = (payload as JinaEmbeddingResponse).data;
  if (!Array.isArray(data) || data.length !== expectedCount) {
    throw new AppError(502, "EMBEDDING_INVALID_RESPONSE", "Embedding service returned an unexpected number of vectors.");
  }

  const indexed = data.every((item) => Number.isInteger(item.index));
  const output = Array<number[] | undefined>(expectedCount).fill(undefined);
  for (let position = 0; position < data.length; position++) {
    const item = data[position];
    const index = indexed ? item.index! : position;
    const vector = item.embedding;
    if (
      index < 0 ||
      index >= expectedCount ||
      output[index] ||
      !Array.isArray(vector) ||
      vector.length !== EMBEDDING_DIMENSIONS ||
      vector.some((value) => typeof value !== "number" || !Number.isFinite(value))
    ) {
      throw new AppError(502, "EMBEDDING_INVALID_RESPONSE", "Embedding service returned a vector with an unexpected shape.");
    }
    output[index] = vector as number[];
  }
  if (output.some((vector) => !vector)) {
    throw new AppError(502, "EMBEDDING_INVALID_RESPONSE", "Embedding service returned incomplete vectors.");
  }
  return output as number[][];
}

export function createJinaEmbeddingService(options: JinaEmbeddingServiceOptions = {}) {
  const readApiKey = options.apiKey ?? (() => process.env.JINA_API_KEY);
  const model = options.model ?? process.env.JINA_EMBEDDING_MODEL ?? "jina-embeddings-v5-text-small";
  const dimensions =
    options.dimensions ?? Number(process.env.JINA_EMBEDDING_DIMENSIONS || EMBEDDING_DIMENSIONS);
  const fetcher = options.fetcher ?? globalThis.fetch;
  const sleep = options.sleep ?? ((milliseconds: number) =>
    new Promise<void>((resolve) => setTimeout(resolve, milliseconds)));

  async function requestBatch(texts: string[], task: EmbeddingTask): Promise<number[][]> {
    const apiKey = readApiKey()?.trim();
    if (!apiKey) {
      throw new AppError(503, "EMBEDDING_NOT_CONFIGURED", "Jina embedding service is not configured.");
    }
    if (dimensions !== EMBEDDING_DIMENSIONS) {
      throw new AppError(
        503,
        "EMBEDDING_CONFIGURATION_ERROR",
        "Jina embedding dimensions must be configured to 512 to match the vector store.",
      );
    }

    const body = JSON.stringify({
      model,
      input: texts,
      task,
      dimensions,
      normalized: true,
    });

    for (let attempt = 0; attempt < MAX_RATE_LIMIT_ATTEMPTS; attempt++) {
      let response: Response;
      try {
        response = await fetcher(JINA_EMBEDDINGS_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + apiKey,
          },
          body,
          signal: AbortSignal.timeout(30_000),
        });
      } catch {
        throw providerUnavailable();
      }

      if (response.status === 429) {
        if (attempt + 1 === MAX_RATE_LIMIT_ATTEMPTS) {
          throw new AppError(
            503,
            "EMBEDDING_RATE_LIMITED",
            "Embedding service rate limit reached. Please retry shortly.",
          );
        }
        const retryAfter = parseRetryAfter(response.headers.get("Retry-After"));
        await sleep(retryAfter ?? 1000 * (2 ** attempt));
        continue;
      }
      if (response.status === 401 || response.status === 403) {
        throw new AppError(
          503,
          "EMBEDDING_AUTH_FAILED",
          "Embedding service authentication failed.",
        );
      }
      if (response.status >= 500 || response.status === 408 || response.status === 504) {
        throw providerUnavailable();
      }
      if (!response.ok) {
        throw new AppError(
          503,
          "EMBEDDING_PROVIDER_ERROR",
          "Embedding service could not process this request.",
        );
      }

      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        throw new AppError(502, "EMBEDDING_INVALID_RESPONSE", "Embedding service returned an invalid response.");
      }
      return parseEmbeddings(payload, texts.length);
    }

    throw new AppError(
      503,
      "EMBEDDING_RATE_LIMITED",
      "Embedding service rate limit reached. Please retry shortly.",
    );
  }

  async function embed(texts: string[], task: EmbeddingTask): Promise<number[][]> {
    if (texts.length === 0) return [];
    if (texts.some((text) => !text.trim())) {
      throw new AppError(400, "EMBEDDING_TEXT_REQUIRED", "Embedding text cannot be empty.");
    }

    const output: number[][] = [];
    for (let start = 0; start < texts.length; start += EMBEDDING_BATCH_SIZE) {
      const batch = texts.slice(start, start + EMBEDDING_BATCH_SIZE);
      output.push(...await requestBatch(batch, task));
    }
    return output;
  }

  return {
    embedDocuments: (texts: string[]) => embed(texts, "retrieval.passage"),
    embedQueries: (texts: string[]) => embed(texts, "retrieval.query"),
    async embedQuery(text: string) {
      const vectors = await embed(text ? [text] : [], "retrieval.query");
      return vectors[0] ?? [];
    },
  };
}

const jinaEmbeddingService = createJinaEmbeddingService();

export const embedDocuments = jinaEmbeddingService.embedDocuments;
export const embedQueries = jinaEmbeddingService.embedQueries;
export const embedQuery = jinaEmbeddingService.embedQuery;

export function generateEmbeddings(
  texts: string[],
  taskType: LegacyEmbeddingTask = "RETRIEVAL_DOCUMENT",
): Promise<number[][]> {
  return taskType === "RETRIEVAL_QUERY"
    ? embedQueries(texts)
    : embedDocuments(texts);
}
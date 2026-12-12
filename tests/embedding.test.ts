import assert from "node:assert/strict";
import test from "node:test";
import {
  createJinaEmbeddingService,
  EMBEDDING_DIMENSIONS,
} from "../server/rag/embedder";

function vector(value: number): number[] {
  return Array.from({ length: EMBEDDING_DIMENSIONS }, (_, index) => index === 0 ? value : 0);
}

function jsonResponse(body: unknown, status = 200, headers?: HeadersInit) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...Object.fromEntries(new Headers(headers).entries()) },
  });
}

test("Jina uses retrieval passage/query tasks and normalized 512-dimensional vectors", async () => {
  const requests: Array<{ task: string; model: string; dimensions: number; normalized: boolean; input: string[] }> = [];
  const service = createJinaEmbeddingService({
    apiKey: () => "private-jina-test-key",
    fetcher: async (input, init) => {
      assert.equal(String(input), "https://api.jina.ai/v1/embeddings");
      const headers = new Headers(init?.headers);
      assert.equal(headers.get("Authorization"), "Bearer private-jina-test-key");
      const body = JSON.parse(String(init?.body)) as typeof requests[number];
      requests.push(body);
      return jsonResponse({
        data: body.input.map((_, index) => ({ index, embedding: vector(index + 1) })),
        usage: { total_tokens: body.input.length * 2 },
      });
    },
  });

  const documents = await service.embedDocuments(["Primary role: Frontend Developer."]);
  const queries = await service.embedQueries(["What is the primary role?"]);

  assert.equal(documents[0].length, 512);
  assert.equal(queries[0].length, 512);
  assert.equal(requests[0].task, "retrieval.passage");
  assert.equal(requests[1].task, "retrieval.query");
  for (const request of requests) {
    assert.equal(request.model, "jina-embeddings-v5-text-small");
    assert.equal(request.dimensions, 512);
    assert.equal(request.normalized, true);
  }
});

test("Jina batches document chunks and restores response index order", async () => {
  const batchSizes: number[] = [];
  const service = createJinaEmbeddingService({
    apiKey: () => "private-jina-test-key",
    fetcher: async (_input, init) => {
      const body = JSON.parse(String(init?.body)) as { input: string[] };
      batchSizes.push(body.input.length);
      return jsonResponse({
        data: body.input.map((_, index) => ({ index, embedding: vector(index + 1) })).reverse(),
      });
    },
  });

  const texts = Array.from({ length: 17 }, (_, index) => "chunk " + index);
  const output = await service.embedDocuments(texts);

  assert.deepEqual(batchSizes, [16, 1]);
  assert.equal(output.length, 17);
  assert.equal(output[0][0], 1);
  assert.equal(output[15][0], 16);
  assert.equal(output[16][0], 1);
});

test("missing Jina key fails without making a request", async () => {
  let requests = 0;
  const service = createJinaEmbeddingService({
    apiKey: () => undefined,
    fetcher: async () => {
      requests++;
      return jsonResponse({});
    },
  });

  await assert.rejects(
    service.embedDocuments(["document text"]),
    (error: unknown) => {
      assert.equal((error as { code: string }).code, "EMBEDDING_NOT_CONFIGURED");
      assert.equal((error as Error).message, "Jina embedding service is not configured.");
      return true;
    },
  );
  assert.equal(requests, 0);
});

test("Jina 429 honors Retry-After", async () => {
  let requests = 0;
  const waits: number[] = [];
  const service = createJinaEmbeddingService({
    apiKey: () => "private-jina-test-key",
    sleep: async (milliseconds) => { waits.push(milliseconds); },
    fetcher: async () => {
      requests++;
      return requests === 1
        ? jsonResponse({ detail: "private-jina-test-key must not be surfaced" }, 429, { "Retry-After": "2" })
        : jsonResponse({ data: [{ index: 0, embedding: vector(1) }] });
    },
  });

  assert.equal((await service.embedQuery("query"))[0], 1);
  assert.equal(requests, 2);
  assert.deepEqual(waits, [2000]);
});

test("exhausted 429 retries use bounded exponential backoff and safe errors", async () => {
  let requests = 0;
  const waits: number[] = [];
  const service = createJinaEmbeddingService({
    apiKey: () => "private-jina-test-key",
    sleep: async (milliseconds) => { waits.push(milliseconds); },
    fetcher: async () => {
      requests++;
      return jsonResponse({ detail: "private-jina-test-key" }, 429);
    },
  });

  await assert.rejects(
    service.embedQuery("query"),
    (error: unknown) => {
      assert.equal((error as { code: string }).code, "EMBEDDING_RATE_LIMITED");
      assert.equal((error as Error).message, "Embedding service rate limit reached. Please retry shortly.");
      assert.doesNotMatch((error as Error).message, /private-jina-test-key/);
      return true;
    },
  );
  assert.equal(requests, 3);
  assert.deepEqual(waits, [1000, 2000]);
});

test("invalid credentials and provider failures return safe errors", async () => {
  const invalidKey = createJinaEmbeddingService({
    apiKey: () => "private-jina-test-key",
    fetcher: async () => jsonResponse({ detail: "private-jina-test-key rejected" }, 401),
  });
  await assert.rejects(
    invalidKey.embedQuery("query"),
    (error: unknown) => {
      assert.equal((error as { code: string }).code, "EMBEDDING_AUTH_FAILED");
      assert.equal((error as Error).message, "Embedding service authentication failed.");
      assert.doesNotMatch((error as Error).message, /private-jina-test-key|rejected/);
      return true;
    },
  );

  const unavailable = createJinaEmbeddingService({
    apiKey: () => "private-jina-test-key",
    fetcher: async () => jsonResponse({ detail: "private-jina-test-key internal detail" }, 503),
  });
  await assert.rejects(
    unavailable.embedQuery("query"),
    (error: unknown) => {
      assert.equal((error as { code: string }).code, "EMBEDDING_UNAVAILABLE");
      assert.equal((error as Error).message, "Embedding service temporarily unavailable.");
      assert.doesNotMatch((error as Error).message, /private-jina-test-key|internal detail/);
      return true;
    },
  );
});

test("wrong dimensions are rejected before insertion", async () => {
  const service = createJinaEmbeddingService({
    apiKey: () => "private-jina-test-key",
    dimensions: 384,
    fetcher: async () => jsonResponse({ data: [] }),
  });

  await assert.rejects(
    service.embedDocuments(["document text"]),
    (error: unknown) => (error as { code: string }).code === "EMBEDDING_CONFIGURATION_ERROR",
  );
});
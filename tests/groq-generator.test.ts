import assert from "node:assert/strict";
import test from "node:test";
import { generateAnswer, requestGroqCompletion } from "../server/rag/generator";
import type { RetrievedSource } from "../server/rag/retriever";

const source: RetrievedSource = {
  documentId: "document-1",
  documentVersionId: "version-2",
  versionNumber: 2,
  filename: "Resume.pdf",
  chunkId: "chunk-2",
  pageNumber: 4,
  page: 4,
  content: "Primary Role: Frontend Developer. Special Skill: React.",
  score: 0.9,
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("generateAnswer sends the grounded prompt and selected passages to Groq", async () => {
  const previousKey = process.env.GROQ_API_KEY;
  const previousModel = process.env.GROQ_MODEL;
  process.env.GROQ_API_KEY = "test-groq-key";
  process.env.GROQ_MODEL = "test-groq-model";
  let requestBody: Record<string, unknown> | undefined;

  try {
    const answer = await generateAnswer(
      "What is the primary role?",
      [source],
      [{ role: "assistant", content: "We are checking the current version." }],
      async (input, init) => {
        assert.equal(String(input), "https://api.groq.com/openai/v1/chat/completions");
        assert.equal(init?.method, "POST");
        const headers = new Headers(init?.headers);
        assert.equal(headers.get("Authorization"), "Bearer test-groq-key");
        requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return jsonResponse({ choices: [{ message: { content: "Frontend Developer" } }] });
      },
    );

    assert.equal(answer, "Frontend Developer");
    assert.equal(requestBody?.model, "test-groq-model");
    const messages = requestBody?.messages as Array<{ role: string; content: string }>;
    assert.equal(messages[0].role, "system");
    assert.match(messages[0].content, /Answer using only the retrieved excerpts/);
    assert.equal(messages[1].role, "user");
    assert.match(messages[1].content, /We are checking the current version/);
    assert.match(messages[1].content, /What is the primary role\?/);
    assert.match(messages[1].content, /Frontend Developer/);
    assert.doesNotMatch(JSON.stringify(requestBody), /test-groq-key/);
  } finally {
    if (previousKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = previousKey;
    if (previousModel === undefined) delete process.env.GROQ_MODEL;
    else process.env.GROQ_MODEL = previousModel;
  }
});

test("empty Groq completions use the existing grounded fallback", async () => {
  const previousKey = process.env.GROQ_API_KEY;
  process.env.GROQ_API_KEY = "test-groq-key";
  try {
    const answer = await generateAnswer("What is missing?", [source], [], async () => jsonResponse({ choices: [] }));
    assert.equal(answer, "I couldn't find that information in the current version of the document.");
  } finally {
    if (previousKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = previousKey;
  }
});

test("Groq provider errors are mapped without exposing response content or credentials", async () => {
  await assert.rejects(
    requestGroqCompletion("private-test-key", "openai/gpt-oss-120b", [], async () =>
      jsonResponse({ error: { message: "private-test-key provider detail" } }, 401),
    ),
    (error: unknown) => {
      assert.equal((error as { code: string }).code, "AI_KEY_REJECTED");
      assert.doesNotMatch((error as Error).message, /private-test-key|provider detail/);
      return true;
    },
  );

  await assert.rejects(
    requestGroqCompletion("private-test-key", "openai/gpt-oss-120b", [], async () =>
      jsonResponse({ error: { message: "rate limited" } }, 429),
    ),
    (error: unknown) => (error as { code: string }).code === "AI_RATE_LIMITED",
  );
});

test("malformed Groq responses fail with a safe application error", async () => {
  await assert.rejects(
    requestGroqCompletion("private-test-key", "openai/gpt-oss-120b", [], async () => jsonResponse({ error: "unexpected" })),
    (error: unknown) => {
      assert.equal((error as { code: string }).code, "AI_INVALID_RESPONSE");
      assert.doesNotMatch((error as Error).message, /private-test-key/);
      return true;
    },
  );
});
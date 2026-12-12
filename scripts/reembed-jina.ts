import "dotenv/config";
import { db } from "../server/db/client";
import {
  EMBEDDING_DIMENSIONS,
  EMBEDDING_MODEL_ID,
  embedDocuments,
} from "../server/rag/embedder";

const batchSize = 16;

async function main() {
  const preflight = await embedDocuments(["Jina embedding migration preflight."]);
  if (preflight.length !== 1 || preflight[0].length !== EMBEDDING_DIMENSIONS) {
    throw new Error("Jina preflight did not return a 512-dimensional vector.");
  }

  const documents = await db.query(
    "SELECT DISTINCT d.id,d.status FROM documents d " +
      "JOIN document_chunks c ON c.document_id=d.id ORDER BY d.id",
  );
  const documentRows = documents.rows as Array<{ id: string; status: string }>;
  const documentIds = documentRows.map((row) => row.id);
  const alreadyReindexing = documentRows.some((row) => row.status === "PROCESSING");
  if (documentRows.some((row) => row.status !== "READY" && row.status !== "PROCESSING")) {
    throw new Error("Cannot safely re-embed chunks belonging to a document that is not ready.");
  }

  const initial = await db.query(
    "SELECT count(*)::int AS remaining FROM document_chunks WHERE embedding_jina IS NULL",
  );
  const total = Number(initial.rows[0]?.remaining ?? 0);
  if (alreadyReindexing && total === 0) {
    throw new Error("A document is still processing but no Jina vectors are missing; review its status before retrying.");
  }

  if (documentIds.length > 0) {
    await db.query(
      "UPDATE documents SET status='PROCESSING',updated_at=now() " +
        "WHERE id=ANY($1::uuid[]) AND status='READY'",
      [documentIds],
    );
  }

  console.info("jina_embedding_backfill_started", {
    model: EMBEDDING_MODEL_ID,
    dimensions: EMBEDDING_DIMENSIONS,
    totalChunks: total,
    documents: documentIds.length,
  });

  let completed = 0;
  while (true) {
    const result = await db.query(
      "SELECT id,content FROM document_chunks WHERE embedding_jina IS NULL " +
        "ORDER BY created_at,id LIMIT $1",
      [batchSize],
    );
    const rows = result.rows as Array<{ id: string; content: string }>;
    if (rows.length === 0) break;

    const vectors = await embedDocuments(rows.map((row) => row.content));
    if (vectors.length !== rows.length || vectors.some((vector) => vector.length !== EMBEDDING_DIMENSIONS)) {
      throw new Error("Jina embedding count or dimension mismatch.");
    }

    const client = await db.connect();
    try {
      await client.query("BEGIN");
      for (let index = 0; index < rows.length; index++) {
        const updated = await client.query(
          "UPDATE document_chunks SET embedding_jina=$2::vector " +
            "WHERE id=$1 AND embedding_jina IS NULL",
          [rows[index].id, "[" + vectors[index].join(",") + "]"],
        );
        if (updated.rowCount !== 1) throw new Error("A chunk changed while the Jina backfill was running.");
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }

    completed += rows.length;
    console.info("jina_embedding_backfill_progress", {
      completedChunks: completed,
      totalChunks: total,
    });
  }

  const verification = await db.query(
    "SELECT count(*) FILTER (WHERE embedding_jina IS NULL)::int AS missing, " +
      "count(*) FILTER (WHERE embedding_jina IS NOT NULL AND vector_dims(embedding_jina) <> $1)::int AS wrong_dimensions " +
      "FROM document_chunks",
    [EMBEDDING_DIMENSIONS],
  );
  const missing = Number(verification.rows[0]?.missing ?? 0);
  const wrongDimensions = Number(verification.rows[0]?.wrong_dimensions ?? 0);
  if (missing > 0 || wrongDimensions > 0) {
    throw new Error("Jina backfill verification failed; documents remain unavailable until it is completed.");
  }

  if (documentIds.length > 0) {
    await db.query(
      "UPDATE documents d SET status='READY',updated_at=now() " +
        "WHERE d.id=ANY($1::uuid[]) AND d.status='PROCESSING' " +
        "AND NOT EXISTS (SELECT 1 FROM document_chunks c WHERE c.document_id=d.id AND c.embedding_jina IS NULL)",
      [documentIds],
    );
  }
  console.info("jina_embedding_backfill_complete", {
    totalChunks: Number((await db.query("SELECT count(*)::int AS count FROM document_chunks")).rows[0].count),
    dimensions: EMBEDDING_DIMENSIONS,
  });
}

main()
  .then(() => db.end())
  .catch(async (error: unknown) => {
    console.error("jina_embedding_backfill_failed", {
      code: typeof error === "object" && error && "code" in error
        ? String((error as { code: unknown }).code)
        : "BACKFILL_FAILED",
      message: error instanceof Error
        ? error.message
        : "Jina backfill failed; documents remain unavailable until it is completed.",
    });
    await db.end();
    process.exitCode = 1;
  });
import test from "node:test";
import assert from "node:assert/strict";
import { chunkPages } from "../server/rag/chunker";
import { RETRIEVAL_SQL } from "../server/rag/retriever";

test("chunks keep source page numbers and overlapping text", () => {
  const text = `${"A useful paragraph with searchable details. ".repeat(150)}\n\n${"Another section with important facts. ".repeat(100)}`;
  const chunks = chunkPages([{ pageNumber: 7, text }, { pageNumber: 8, text: "A short second page." }]);
  assert.ok(chunks.length > 2);
  assert.ok(chunks.filter(c => c.pageNumber === 7).length > 1);
  assert.equal(chunks.at(-1)?.pageNumber, 8);
  const longChunks = chunks.filter(c => c.pageNumber === 7);
  assert.ok(longChunks[0].content.length > 0);
  assert.ok(longChunks.some((chunk, i) => i > 0 && longChunks[i - 1].content.slice(-100).split(" ").some(word => word && chunk.content.includes(word))));
});

test("vector search scopes by owner, document group, and exact active version before ranking", () => {
  const where = RETRIEVAL_SQL.split("ORDER BY")[0].toLowerCase();
  assert.match(where, /c\.user_id\s*=\s*\$2/);
  assert.match(where, /d\.group_id\s*=\s*\$3/);
  assert.match(where, /d\.id\s*=\s*\$4/);
  assert.match(where, /c\.document_id\s*=\s*\$4/);
  assert.match(where, /d\.user_id\s*=\s*\$2/);
  assert.match(where, /d\.status\s*=\s*'ready'/);
});

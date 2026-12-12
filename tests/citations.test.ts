import assert from "node:assert/strict";
import test from "node:test";
import { groupSourcesByPage, sourceViewerHref } from "../lib/citations";
import type { ChatSource } from "../types";

function source(overrides: Partial<ChatSource>): ChatSource {
  return {
    documentId: "document-1",
    documentVersionId: "version-2",
    versionNumber: 2,
    filename: "Resume.pdf",
    documentName: "Resume.pdf",
    pageNumber: 3,
    page: 3,
    chunkId: "chunk-1",
    content: "React and JavaScript are listed as technical skills.",
    relevanceScore: 0.8,
    snippet: "React and JavaScript are listed as technical skills.",
    ...overrides,
  };
}

test("source cards consolidate chunks by document, version, and page while preserving relevance", () => {
  const grouped = groupSourcesByPage([
    source({ chunkId: "page-3-a", relevanceScore: 0.72, content: "React is listed." }),
    source({ chunkId: "page-2", pageNumber: 2, page: 2, relevanceScore: 0.86, content: "A project is described." }),
    source({ chunkId: "page-3-b", relevanceScore: 0.94, content: "JavaScript is listed." }),
    source({ chunkId: "other-version", documentVersionId: "version-1", versionNumber: 1, relevanceScore: 0.9 }),
  ]);

  assert.equal(grouped.length, 3);
  assert.equal(grouped[0].pageNumber, 3);
  assert.equal(grouped[0].documentVersionId, "version-2");
  assert.deepEqual(grouped[0].chunkIds, ["page-3-b", "page-3-a"]);
  assert.match(grouped[0].snippet, /JavaScript is listed/);
  assert.match(grouped[0].snippet, /React is listed/);
  assert.equal(grouped[1].documentVersionId, "version-1");
});

test("source navigation preserves the exact version and cited page", () => {
  assert.equal(
    sourceViewerHref(source({ documentId: "doc-a", documentVersionId: "version-2", pageNumber: 4 })),
    "/documents/doc-a/versions/version-2?page=4",
  );
});

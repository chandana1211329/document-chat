import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Client } from "pg";
import { CURRENT_VERSION_NOT_FOUND, generateAnswer, generateAnswerWithGenerator } from "../server/rag/generator";
import { retrieveWithDependencies, type RetrievalDependencies, type RetrievalRow } from "../server/rag/retriever";
import { resolveActiveDocumentVersion } from "../server/services/document-version.service";

function vector(x: number, y: number, z: number): string {
  const values = Array<number>(512).fill(0);
  values[0] = x;
  values[1] = y;
  values[2] = z;
  return "[" + values.join(",") + "]";
}

test("chat resolves a stale version URL and retrieves/cites only Version 2", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const connectionString = process.env.TEST_DATABASE_URL;
  if (!connectionString) throw new Error("TEST_DATABASE_URL is required for this database regression.");

  const client = new Client({ connectionString });
  await client.connect();
  await client.query("BEGIN");
  let queryQueue = Promise.resolve();
  const query = (sql: string, params: string[]) => {
    const result = queryQueue.then(() => client.query(sql, params));
    queryQueue = result.then(() => undefined, () => undefined);
    return result;
  };

  try {
    const userId = randomUUID();
    const groupId = randomUUID();
    const version1Id = randomUUID();
    const version2Id = randomUUID();
    await query(
      "INSERT INTO users(id,email,password_hash) VALUES($1,$2,'test-only')",
      [userId, "rag-version-" + randomUUID() + "@example.invalid"],
    );
    await query(
      "INSERT INTO documents(id,group_id,user_id,filename,storage_key,mime_type,file_size,status,version,is_active) " +
        "VALUES($1,$3,$2,'Resume.pdf','test/version-1.pdf','application/pdf',100,'READY',1,false), " +
        "($4,$3,$2,'Resume.pdf','test/version-2.pdf','application/pdf',100,'READY',2,true)",
      [version1Id, userId, groupId, version2Id],
    );

    const oldVersionVector = vector(1, 0, 0);
    const currentVersionVector = vector(0.5, 0.8660254, 0);
    const version1Chunks = [
      "Primary Role: Backend Developer",
      "Special Skill: COBOL",
      "Data handling",
      ...Array.from({ length: 9 }, (_, index) => "Version 1 obsolete detail " + index),
    ];
    for (let index = 0; index < version1Chunks.length; index++) {
      await query(
        "INSERT INTO document_chunks(document_id,user_id,chunk_index,page_number,content,embedding_jina) " +
          "VALUES($1,$2,$3,$4,$5,$6::vector)",
        [version1Id, userId, String(index), String(index + 1), version1Chunks[index], oldVersionVector],
      );
    }
    const version2Chunks = [
      "Primary Role: Frontend Developer",
      "Special Skill: React",
    ];
    for (let index = 0; index < version2Chunks.length; index++) {
      await query(
        "INSERT INTO document_chunks(document_id,user_id,chunk_index,page_number,content,embedding_jina) " +
          "VALUES($1,$2,$3,$4,$5,$6::vector)",
        [version2Id, userId, String(index), String(index + 20), version2Chunks[index], currentVersionVector],
      );
    }

    const queryer = async (sql: string, params: string[]) => {
      const result = await query(sql, params);
      return { rows: result.rows as Array<Record<string, unknown>> };
    };
    const activeVersion = await resolveActiveDocumentVersion(userId, version1Id, queryer);
    assert.equal(activeVersion.id, version2Id);
    assert.equal(activeVersion.version, 2);
    assert.equal(activeVersion.groupId, groupId);

    // Without version scope, Version 1 fills the top 10 and hides Version 2.
    const unscoped = await query(
      "SELECT c.document_id FROM document_chunks c JOIN documents d ON d.id=c.document_id " +
        "WHERE c.user_id=$2 AND d.group_id=$3 ORDER BY c.embedding_jina <=> $1::vector LIMIT 10",
      [oldVersionVector, userId, groupId],
    );
    assert.ok(unscoped.rows.every((row) => row.document_id === version1Id));

    const dependencies: RetrievalDependencies = {
      embed: async (queries) => queries.map((queryText) => {
        const normalized = queryText.toLowerCase();
        if (normalized.includes("cobol")) return [0, 0, 1, ...Array<number>(509).fill(0)];
        if (normalized.includes("special skill")) return [0, 1, 0, ...Array<number>(509).fill(0)];
        return [1, 0, 0, ...Array<number>(509).fill(0)];
      }),
      query: async (sql, params) => {
        const result = await query(sql, params);
        return result.rows as RetrievalRow[];
      },
    };

    const primaryRoleSources = await retrieveWithDependencies(
      userId, groupId, activeVersion.id, "What is the primary role?", dependencies,
    );
    const primaryRoleContext = primaryRoleSources.map((source) => source.content).join("\n");
    assert.match(primaryRoleContext, /Frontend Developer/);
    assert.doesNotMatch(primaryRoleContext, /Backend Developer|COBOL|Data handling/);
    const primaryRoleAnswer = await generateAnswerWithGenerator(
      "What is the primary role?",
      primaryRoleSources,
      async (_question, context) => {
        assert.match(context, /Frontend Developer/);
        assert.doesNotMatch(context, /Backend Developer|COBOL|Data handling/);
        return "Frontend Developer";
      },
    );
    assert.equal(primaryRoleAnswer, "Frontend Developer");
    assert.ok(primaryRoleSources.length > 0);
    assert.ok(primaryRoleSources.every((source) => source.documentVersionId === version2Id));
    assert.ok(primaryRoleSources.every((source) => source.versionNumber === 2));
    assert.ok(primaryRoleSources.every((source) => source.documentId === groupId));
    assert.ok(primaryRoleSources.every((source) => source.filename === "Resume.pdf"));
    assert.ok(primaryRoleSources.every((source) => source.pageNumber >= 20));

    const specialSkillSources = await retrieveWithDependencies(
      userId, groupId, activeVersion.id, "What is the special skill?", dependencies,
    );
    const specialSkillContext = specialSkillSources.map((source) => source.content).join("\n");
    assert.match(specialSkillContext, /React/);
    assert.doesNotMatch(specialSkillContext, /COBOL/);
    assert.ok(specialSkillSources.every((source) => source.documentVersionId === version2Id));
    const specialSkillAnswer = await generateAnswerWithGenerator(
      "What is the special skill?",
      specialSkillSources,
      async (_question, context) => {
        assert.match(context, /React/);
        assert.doesNotMatch(context, /COBOL/);
        return "React";
      },
    );
    assert.equal(specialSkillAnswer, "React");

    const cobolSources = await retrieveWithDependencies(
      userId, groupId, activeVersion.id, "Does the document mention COBOL?", dependencies,
    );
    assert.equal(cobolSources.length, 0);
    assert.equal(
      await generateAnswer("Does the document mention COBOL?", cobolSources),
      CURRENT_VERSION_NOT_FOUND,
    );
  } finally {
    await queryQueue;
    await client.query("ROLLBACK");
    await client.end();
  }
});

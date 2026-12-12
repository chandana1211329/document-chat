import { db } from "../db/client";
import { embedQueries } from "./embedder";

export type RetrievedSource = {
  documentId: string;
  documentVersionId: string;
  versionNumber: number;
  filename: string;
  chunkId: string;
  pageNumber: number;
  page: number;
  content: string;
  score: number;
};

export type RetrievalRow = {
  document_id: string;
  document_version_id: string;
  version_number: number;
  filename: string;
  chunk_id: string;
  page_number: number;
  content: string;
  score: number | string;
};

export type RetrievalDependencies = {
  embed: (texts: string[]) => Promise<number[][]>;
  query: (sql: string, params: string[]) => Promise<RetrievalRow[]>;
};

const resultsPerQuery = 10;
const maxSources = 10;
const minimumScore = 0.25;
const assessmentPattern = /\b(hire|hiring|role|position|job|assess(?:ment)?|evaluat(?:e|ion)|suitable|qualified|fit|match|recommend(?:ation)?|viable|feasible|effective|appropriate|successful|strong|weak|risk|benefit|pros|cons|complete|compliant|sufficient|adequate|align|compare|merit)\b/i;
const candidateAssessmentPattern = /\b(candidate|resume|résumé|cv|hire|hiring|applicant|job|role|position|professional\s+background)\b/i;

export const RETRIEVAL_SQL =
  "SELECT d.group_id AS document_id, c.document_id AS document_version_id, " +
  "d.version AS version_number, d.filename, c.id AS chunk_id, c.page_number, c.content, " +
  "1 - (c.embedding_jina <=> $1::vector) AS score " +
  "FROM document_chunks c JOIN documents d ON d.id = c.document_id " +
  "WHERE c.user_id = $2 AND d.user_id = $2 AND d.group_id = $3 " +
  "AND d.id = $4 AND c.document_id = $4 AND d.status = 'READY' AND c.embedding_jina IS NOT NULL " +
  "ORDER BY c.embedding_jina <=> $1::vector LIMIT " + resultsPerQuery;

function getRetrievalQueries(question: string): string[] {
  if (!assessmentPattern.test(question)) return [question];

  const queries = [
    question,
    "Document evidence that supports or weighs against this assessment: " + question,
    "Relevant criteria, outcomes, limitations, and missing information for assessing: " + question,
  ];

  if (candidateAssessmentPattern.test(question)) {
    queries.push(
      "Professional summary, work experience, responsibilities, and achievements relevant to: " + question,
      "Technical skills, projects, technologies, and certifications relevant to: " + question,
      "Education and qualifications relevant to: " + question,
    );
  }

  return queries;
}

const defaultDependencies: RetrievalDependencies = {
  embed: (texts) => embedQueries(texts),
  query: async (sql, params) => {
    const result = await db.query(sql, params);
    return result.rows as RetrievalRow[];
  },
};

export async function retrieveWithDependencies(
  userId: string,
  documentId: string,
  activeVersionId: string,
  question: string,
  dependencies: RetrievalDependencies,
): Promise<RetrievedSource[]> {
  const queries = getRetrievalQueries(question);
  const embeddings = await dependencies.embed(queries);
  const resultSets = await Promise.all(embeddings.map(async (embedding) => {
    const vector = "[" + embedding.join(",") + "]";
    const rows = await dependencies.query(RETRIEVAL_SQL, [vector, userId, documentId, activeVersionId]);
    return rows
      .filter((row) => Number(row.score) >= minimumScore)
      .map((row) => ({
        documentId: row.document_id,
        documentVersionId: row.document_version_id,
        versionNumber: Number(row.version_number),
        filename: row.filename,
        chunkId: row.chunk_id,
        pageNumber: Number(row.page_number),
        page: Number(row.page_number),
        content: row.content,
        score: Number(row.score),
      }));
  }));

  const sources: RetrievedSource[] = [];
  const seen = new Set<string>();
  for (let rank = 0; rank < resultsPerQuery && sources.length < maxSources; rank++) {
    for (const results of resultSets) {
      const source = results[rank];
      if (!source || seen.has(source.chunkId)) continue;
      seen.add(source.chunkId);
      sources.push(source);
      if (sources.length === maxSources) break;
    }
  }
  return sources.sort((left, right) => right.score - left.score);
}

export function retrieve(
  userId: string,
  documentId: string,
  activeVersionId: string,
  question: string,
): Promise<RetrievedSource[]> {
  return retrieveWithDependencies(userId, documentId, activeVersionId, question, defaultDependencies);
}

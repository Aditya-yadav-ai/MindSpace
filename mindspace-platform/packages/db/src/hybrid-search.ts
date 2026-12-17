import { sql } from "drizzle-orm";

import { db } from "./client.js";

export type HybridSearchMatch = {
  chunkId: string;
  captureId: string;
  captureTitle: string;
  captureUrl: string;
  captureDomain: string;
  screenshotDataUrl: string | null;
  content: string;
  bm25Score: number;
  vectorScore: number;
  rrfScore: number;
  sourceRegion: Record<string, unknown> | null;
};

export const DEFAULT_MIN_VECTOR_SCORE = 0.08;
export const DEFAULT_MIN_BM25_SCORE = 0.001;
export const DEFAULT_MIN_RRF_SCORE = 0.012;

/** Builds a safe PostgreSQL websearch OR query so conversational queries don't fail on single missing terms. */
export function buildBm25OrQuery(queryText: string): string {
  // eslint-disable-next-line no-control-regex
  const safe = queryText.replace(/[\u0000-\u001f\u007f]/g, " ");
  const tokens = (safe.match(/[a-zA-Z0-9]+/g) ?? []).filter((t) => t.length >= 2);
  if (tokens.length === 0) return "";
  return tokens.slice(0, 24).join(" OR ");
}

/**
 * Filters out low-relevance citations so unrelated captures (e.g., travel itineraries during
 * technical code queries) never pollute synthesized RAG answers.
 */
export function filterRelevantMatches<
  T extends { bm25Score: number; vectorScore: number; rrfScore: number },
>(
  matches: T[],
  thresholds?: {
    minBm25Score?: number;
    minVectorScore?: number;
    minRrfScore?: number;
  },
): T[] {
  const minBm25 = thresholds?.minBm25Score ?? DEFAULT_MIN_BM25_SCORE;
  const minVec = thresholds?.minVectorScore ?? DEFAULT_MIN_VECTOR_SCORE;
  const minRrf = thresholds?.minRrfScore ?? DEFAULT_MIN_RRF_SCORE;

  const qualified = matches.filter((m) => {
    const hasLexical = m.bm25Score >= minBm25;
    const hasSemantic = m.vectorScore >= minVec;
    return (hasLexical || hasSemantic) && m.rrfScore >= minRrf;
  });

  if (qualified.length <= 1) return qualified;

  const top = qualified[0]!;
  // Prune low-confidence tail citations whose RRF is far below a strong top hit
  return qualified.filter((m, idx) => {
    if (idx === 0) return true;
    return m.rrfScore >= top.rrfScore * 0.35;
  });
}

/**
 * Reciprocal Rank Fusion (RRF) combining PostgreSQL BM25 full-text ranking (`ts_rank_cd`)
 * and `pgvector` HNSW cosine similarity into one relevance-thresholded citation list.
 */
export async function hybridRagSearch(params: {
  userId: string;
  queryText: string;
  queryEmbedding: number[];
  limit?: number;
  kRrf?: number;
  minVectorScore?: number;
  minBm25Score?: number;
  minRrfScore?: number;
}): Promise<HybridSearchMatch[]> {
  const limit = params.limit ?? 8;
  const k = params.kRrf ?? 60;
  const minVectorScore = params.minVectorScore ?? DEFAULT_MIN_VECTOR_SCORE;
  const minBm25Score = params.minBm25Score ?? DEFAULT_MIN_BM25_SCORE;
  const minRrfScore = params.minRrfScore ?? DEFAULT_MIN_RRF_SCORE;
  const bm25Query = buildBm25OrQuery(params.queryText);
  const vectorLiteral = `[${params.queryEmbedding.join(",")}]`;

  const result = await db.execute<{
    chunk_id: string;
    capture_id: string;
    capture_title: string;
    capture_url: string;
    capture_domain: string;
    screenshot_data_url: string | null;
    content: string;
    bm25_score: number;
    vector_score: number;
    rrf_score: number;
    source_region: Record<string, unknown> | null;
  }>(sql`
    WITH bm25_hits AS (
      SELECT
        cc.id,
        cc.capture_id,
        cc.content,
        cc.source_region,
        ts_rank_cd(cc.search_vector, websearch_to_tsquery('english', ${bm25Query})) AS bm25_score,
        ROW_NUMBER() OVER (
          ORDER BY ts_rank_cd(cc.search_vector, websearch_to_tsquery('english', ${bm25Query})) DESC
        ) AS bm25_rank
      FROM capture_chunks cc
      WHERE cc.user_id = ${params.userId}::uuid
        AND cc.search_vector @@ websearch_to_tsquery('english', ${bm25Query})
      LIMIT 30
    ),
    vector_hits AS (
      SELECT
        cc.id,
        cc.capture_id,
        cc.content,
        cc.source_region,
        1 - (cc.embedding <=> ${vectorLiteral}::vector) AS vector_score,
        ROW_NUMBER() OVER (
          ORDER BY cc.embedding <=> ${vectorLiteral}::vector ASC
        ) AS vector_rank
      FROM capture_chunks cc
      WHERE cc.user_id = ${params.userId}::uuid
        AND cc.embedding IS NOT NULL
        AND (1 - (cc.embedding <=> ${vectorLiteral}::vector)) >= ${minVectorScore}
      LIMIT 30
    ),
    fused AS (
      SELECT
        COALESCE(b.id, v.id) AS chunk_id,
        COALESCE(b.capture_id, v.capture_id) AS capture_id,
        COALESCE(b.content, v.content) AS content,
        COALESCE(b.source_region, v.source_region) AS source_region,
        COALESCE(b.bm25_score, 0)::double precision AS bm25_score,
        COALESCE(v.vector_score, 0)::double precision AS vector_score,
        (
          COALESCE(1.0 / (${k} + b.bm25_rank), 0) +
          COALESCE(1.0 / (${k} + v.vector_rank), 0)
        )::double precision AS rrf_score
      FROM bm25_hits b
      FULL OUTER JOIN vector_hits v ON b.id = v.id
    )
    SELECT
      f.chunk_id,
      f.capture_id,
      c.title AS capture_title,
      c.url AS capture_url,
      c.domain AS capture_domain,
      c.screenshot_data_url,
      f.content,
      f.bm25_score,
      f.vector_score,
      f.rrf_score,
      f.source_region
    FROM fused f
    JOIN captures c ON c.id = f.capture_id
    WHERE (f.bm25_score >= ${minBm25Score} OR f.vector_score >= ${minVectorScore})
      AND f.rrf_score >= ${minRrfScore}
    ORDER BY f.rrf_score DESC
    LIMIT ${Math.max(limit * 2, 12)};
  `);

  const mapped = result.rows.map((row) => ({
    chunkId: row.chunk_id,
    captureId: row.capture_id,
    captureTitle: row.capture_title,
    captureUrl: row.capture_url,
    captureDomain: row.capture_domain,
    screenshotDataUrl: row.screenshot_data_url,
    content: row.content,
    bm25Score: Number(row.bm25_score),
    vectorScore: Number(row.vector_score),
    rrfScore: Number(row.rrf_score),
    sourceRegion: row.source_region,
  }));

  return filterRelevantMatches(mapped, {
    minBm25Score,
    minVectorScore,
    minRrfScore,
  }).slice(0, limit);
}

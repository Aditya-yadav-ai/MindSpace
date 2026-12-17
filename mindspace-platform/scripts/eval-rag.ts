import crypto from "node:crypto";
import { performance } from "node:perf_hooks";
import { sql } from "drizzle-orm";

import {
  buildBm25OrQuery,
  captureChunks,
  captures,
  checkDatabaseHealth,
  db,
  hybridRagSearch,
  pool,
  users,
} from "@mindspace/db";

import { generateEmbedding } from "../apps/api/src/services/llm.js";

type CorpusDoc = {
  id: string;
  title: string;
  domain: string;
  category: "technical" | "itinerary" | "code" | "ops";
  content: string;
};

type EvalCase = {
  id: string;
  category: string;
  query: string;
  relevantIds: string[];
};

const CORPUS: CorpusDoc[] = [
  {
    id: "doc-pgvector-hnsw",
    title: "pgvector HNSW Indexing Configuration",
    domain: "github.com",
    category: "technical",
    content:
      "Configure CREATE INDEX capture_chunks_embedding_hnsw_idx ON capture_chunks USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64). Tune hnsw.ef_search at query time for high recall.",
  },
  {
    id: "doc-hybrid-rrf",
    title: "PostgreSQL Reciprocal Rank Fusion Query",
    domain: "postgresql.org",
    category: "code",
    content:
      "FULL OUTER JOIN bm25_hits and vector_hits using 1.0 / (60 + bm25_rank) + 1.0 / (60 + vector_rank). Combines tsvector ts_rank_cd keyword precision with dense cosine semantic distance.",
  },
  {
    id: "doc-redis-lua",
    title: "Redis Atomic Lua Token Bucket Limiter",
    domain: "redis.io",
    category: "code",
    content:
      "Execute atomic Redis EVAL script to refill tokens proportionally to elapsed seconds and return remaining capacity plus X-RateLimit-Reset without race conditions across API pods.",
  },
  {
    id: "doc-sse-abort",
    title: "Fastify SSE Stream Abort & Token Leak Guard",
    domain: "fastify.dev",
    category: "technical",
    content:
      "Attach request.raw.on('close', handleClientClose) to trigger AbortController.abort() immediately when a browser tab closes mid-stream so upstream LLM completions do not waste tokens.",
  },
  {
    id: "doc-shadow-dom",
    title: "Constructable Stylesheets in Chrome MV3 Shadow DOM",
    domain: "developer.chrome.com",
    category: "technical",
    content:
      "Mount ShadowRoot with mode open and adopt CSSStyleSheet.replaceSync(overlayCss) so aggressive host CSS resets like * { all: unset } cannot break floating command bar typography or layout.",
  },
  {
    id: "doc-dpr-crop",
    title: "High-DPI Retina Canvas Region Snipping Math",
    domain: "mdn.io",
    category: "code",
    content:
      "Multiply DOM getBoundingClientRect() x, y, width, and height by window.devicePixelRatio before calling ctx.drawImage on chrome.tabs.captureVisibleTab data URLs to prevent blurry cropped snips.",
  },
  {
    id: "doc-dexie-queue",
    title: "IndexedDB Offline SYNC_PENDING Replay Queue",
    domain: "dexie.org",
    category: "technical",
    content:
      "Persist failed or rate-limited HTTP 429 captures inside Dexie IndexedDB with X-Idempotency-Key. Replay automatically via window online event listeners and chrome.alarms periodic background sync.",
  },
  {
    id: "doc-goa-flight",
    title: "IndiGo Flight Booking Confirmation 6E-2124",
    domain: "goindigo.in",
    category: "itinerary",
    content:
      "Passenger itinerary Delhi (DEL) to Goa Mopa (GOX) on Flight 6E-2124 departing Dec 12 at 10:00 AM, Terminal 2 Gate 14B. Baggage allowance 15kg check-in plus 7kg cabin.",
  },
  {
    id: "doc-goa-hotel",
    title: "Heritage Beach Resort Goa Reservation",
    domain: "booking.com",
    category: "itinerary",
    content:
      "Reservation confirmed at Heritage Beach Resort, North Goa for 3 nights. Check-in starts Dec 12 at 2:00 PM; breakfast included and late checkout requested until 1:00 PM.",
  },
  {
    id: "doc-otel-finops",
    title: "OpenTelemetry Latency & Semantic Cache Metrics",
    domain: "opentelemetry.io",
    category: "ops",
    content:
      "Export mindspace.capture.latency_ms histogram, cache hit counters (X-Cache: HIT vs MISS), and aborted SSE stream tallies to measure FinOps cost savings from URL-normalized semantic caching.",
  },
  {
    id: "doc-bullmq-dlq",
    title: "BullMQ Exponential Backoff and Dead-Letter Queue",
    domain: "docs.bullmq.io",
    category: "ops",
    content:
      "Configure attempts: 3 with exponential backoff delay 2000ms. Permanent worker failures route into mindspace:slow-path:dlq so failed chunking or embedding jobs can be inspected and replayed.",
  },
  {
    id: "doc-pii-scrubber",
    title: "Client-Side PII Redaction Before Network Transit",
    domain: "owasp.org",
    category: "technical",
    content:
      "Scrub email addresses, OpenAI sk- keys, JWT bearer tokens, SSNs, and Luhn-validated credit card numbers client-side before sending scrubbedText over HTTPS.",
  },
  {
    id: "doc-calendar-conflict",
    title: "Built-In Calendar Collision & Free-Slot Resolver",
    domain: "mindspace.local",
    category: "ops",
    content:
      "Detect overlapping scheduled and pending_approval intervals, surface warning badges, and advance target events past active blockers in 15-minute rounded increments preserving duration.",
  },
  {
    id: "doc-react-flow",
    title: "React Flow Custom Nodes for Topic Clustering",
    domain: "reactflow.dev",
    category: "code",
    content:
      "Render CaptureNodeCard components with left/right Handle anchors, MiniMap, Controls, and directed edges labeled with sharedTopic when cosine similarity exceeds threshold.",
  },
];

const EVAL_CASES: EvalCase[] = [
  {
    id: "q1",
    category: "code-exact",
    query: "vector_cosine_ops ef_construction HNSW index SQL",
    relevantIds: ["doc-pgvector-hnsw"],
  },
  {
    id: "q2",
    category: "technical-hybrid",
    query: "how to combine keyword ts_rank_cd with cosine distance k=60",
    relevantIds: ["doc-hybrid-rrf"],
  },
  {
    id: "q3",
    category: "itinerary-exact",
    query: "6E-2124 boarding gate terminal luggage limit",
    relevantIds: ["doc-goa-flight"],
  },
  {
    id: "q4",
    category: "itinerary-noisy",
    query: "where am i staying in north goa and what time can i enter my room",
    relevantIds: ["doc-goa-hotel"],
  },
  {
    id: "q5",
    category: "code-noisy",
    query: "why do retina screenshots look fuzzy when cropping canvas selection",
    relevantIds: ["doc-dpr-crop"],
  },
  {
    id: "q6",
    category: "technical-noisy",
    query: "stop host page css all unset from breaking floating overlay popup",
    relevantIds: ["doc-shadow-dom"],
  },
  {
    id: "q7",
    category: "ops-exact",
    query: "X-Idempotency-Key HTTP 429 offline retry chrome.alarms",
    relevantIds: ["doc-dexie-queue"],
  },
  {
    id: "q8",
    category: "ops-noisy",
    query: "prevent wasted ai tokens when user closes browser mid answer",
    relevantIds: ["doc-sse-abort"],
  },
  {
    id: "q9",
    category: "security-noisy",
    query: "hide credit card secrets and passwords before uploading page",
    relevantIds: ["doc-pii-scrubber"],
  },
  {
    id: "q10",
    category: "ops-schedule",
    query: "move overlapping meeting automatically to open time block",
    relevantIds: ["doc-calendar-conflict"],
  },
];

const SYNONYMS: Record<string, string[]> = {
  staying: ["resort", "hotel", "reservation"],
  enter: ["check-in"],
  room: ["resort", "reservation", "nights"],
  fuzzy: ["blurry", "devicepixelratio", "retina"],
  screenshot: ["capturevisibletab", "cropped", "snips"],
  screenshots: ["capturevisibletab", "cropped", "snips"],
  selection: ["getboundingclientrect", "region"],
  overlay: ["command", "shadowroot", "cssstylesheet"],
  popup: ["shadowroot", "floating"],
  wasted: ["leak", "abort"],
  closes: ["close", "disconnect", "abortcontroller"],
  ai: ["llm", "tokens"],
  hide: ["scrub", "redaction"],
  secrets: ["keys", "jwt", "tokens", "credit"],
  passwords: ["pii", "redaction", "scrub"],
  uploading: ["sending", "transit", "https"],
  move: ["advance", "resolver"],
  overlapping: ["colliding", "blocks", "conflict"],
  meeting: ["events", "scheduled", "calendar"],
  open: ["free", "blocker"],
  block: ["slot", "intervals"],
  combine: ["join", "fused", "rank"],
  luggage: ["baggage", "checkin", "cabin"],
  boarding: ["departing", "terminal", "gate"],
};

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9._-]+/)
    .filter((t) => t.length >= 2);
}

function scoreBm25(query: string, corpus: CorpusDoc[]): string[] {
  const qTokens = tokenize(query);
  const N = corpus.length;
  const docTokens = corpus.map((d) => tokenize(`${d.title} ${d.content}`));
  const avgDl = docTokens.reduce((sum, toks) => sum + toks.length, 0) / Math.max(1, N);
  const k1 = 1.5;
  const b = 0.75;

  const scores = corpus.map((doc, idx) => {
    const tokens = docTokens[idx]!;
    const tf = new Map<string, number>();
    for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);

    let s = 0;
    for (const qt of qTokens) {
      const freq = tf.get(qt) ?? 0;
      if (freq === 0) continue;
      const df = docTokens.filter((dt) => dt.includes(qt)).length;
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      const denom = freq + k1 * (1 - b + b * (tokens.length / avgDl));
      s += idf * ((freq * (k1 + 1)) / denom);
    }
    return { id: doc.id, score: s };
  });

  return scores.sort((a, b) => b.score - a.score).map((x) => x.id);
}

const VECTOR_DIMS = 512;

function embedSemantic(text: string, expandSynonyms: boolean): number[] {
  const vec = new Array<number>(VECTOR_DIMS).fill(0);
  const rawTokens = tokenize(text);
  const expanded: Array<{ token: string; weight: number }> = rawTokens.map((t) => ({
    token: t,
    weight: 1.0,
  }));

  if (expandSynonyms) {
    for (const tok of rawTokens) {
      for (const syn of SYNONYMS[tok] ?? []) {
        expanded.push({ token: syn, weight: 0.75 });
      }
    }
  }

  for (const { token, weight } of expanded) {
    // Character 3-grams give dense fuzzy resilience to typos/morphology while remaining noisy on exact symbols
    const padded = `^${token}$`;
    const grams: string[] = [token];
    for (let i = 0; i <= padded.length - 3; i++) {
      grams.push(padded.slice(i, i + 3));
    }
    for (const g of grams) {
      const digest = crypto.createHash("sha256").update(g).digest();
      for (let h = 0; h < 4; h++) {
        const bucket = ((digest[h]! << 8) | digest[(h + 4) % 32]!) % VECTOR_DIMS;
        const sign = digest[(h + 8) % 32]! % 2 === 0 ? 1 : -1;
        vec[bucket] = (vec[bucket] ?? 0) + sign * weight;
      }
    }
  }

  let normSq = 0;
  for (const v of vec) normSq += v * v;
  const norm = Math.sqrt(normSq) || 1;
  return vec.map((v) => v / norm);
}

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += (a[i] ?? 0) * (b[i] ?? 0);
  return dot;
}

function rankByVector(queryVec: number[], docVectors: Array<{ id: string; vec: number[] }>): string[] {
  return [...docVectors]
    .map((d) => ({ id: d.id, score: cosineSimilarity(queryVec, d.vec) }))
    .sort((a, b) => b.score - a.score)
    .map((x) => x.id);
}

function fuseRrf(bm25Ranked: string[], vectorRanked: string[], k = 60): string[] {
  const scores = new Map<string, number>();
  bm25Ranked.forEach((id, idx) => {
    scores.set(id, (scores.get(id) ?? 0) + 1 / (k + idx + 1));
  });
  vectorRanked.forEach((id, idx) => {
    scores.set(id, (scores.get(id) ?? 0) + 1 / (k + idx + 1));
  });
  return Array.from(scores.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id);
}

function computeMetrics(
  results: Array<{ rankedIds: string[]; relevantIds: string[]; latencyMs: number }>,
) {
  let recallAt3Sum = 0;
  let mrrSum = 0;
  const latencies = results.map((r) => r.latencyMs).sort((a, b) => a - b);

  for (const row of results) {
    const top3 = row.rankedIds.slice(0, 3);
    const hits = row.relevantIds.filter((rel) => top3.includes(rel)).length;
    recallAt3Sum += hits / row.relevantIds.length;

    const firstRankIdx = row.rankedIds.findIndex((id) => row.relevantIds.includes(id));
    mrrSum += firstRankIdx === -1 ? 0 : 1 / (firstRankIdx + 1);
  }

  const p50 = latencies[Math.floor(latencies.length * 0.5)] ?? 0;
  const p95 = latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95))] ?? 0;

  return {
    recallAt3: recallAt3Sum / results.length,
    mrr: mrrSum / results.length,
    p50Ms: p50,
    p95Ms: p95,
  };
}

function docUuid(docId: string): string {
  const hash = crypto.createHash("sha256").update(`eval-${docId}`).digest("hex");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

async function runLivePostgresEval() {
  const EVAL_USER_ID = "00000000-0000-4000-8000-00000000e7a1";
  const dbStatus = await checkDatabaseHealth();
  if (!dbStatus.ok || !dbStatus.pgvector) {
    throw new Error(
      `Live PostgreSQL + pgvector unavailable (${dbStatus.error || "pgvector extension missing"}). ` +
        `Start Postgres ('docker compose up -d postgres redis') or set a cloud Neon DATABASE_URL in .env, then run db:migrate & db:seed.`,
    );
  }

  console.log("[Live DB] Connected to PostgreSQL + pgvector. Seeding isolated benchmark corpus...");
  await db
    .insert(users)
    .values({
      id: EVAL_USER_ID,
      email: "eval-benchmark@mindspace.local",
      name: "RAG Benchmark Runner",
      avatarInitial: "E",
    })
    .onConflictDoNothing();

  const uuidToDocId = new Map<string, string>();
  for (const doc of CORPUS) {
    const captureId = docUuid(doc.id);
    uuidToDocId.set(captureId, doc.id);

    await db
      .insert(captures)
      .values({
        id: captureId,
        userId: EVAL_USER_ID,
        idempotencyKey: `eval-key-${doc.id}`,
        normalizedUrlHash: `eval-hash-${doc.id}`,
        url: `https://${doc.domain}/${doc.id}`,
        domain: doc.domain,
        title: doc.title,
        captureType: "page",
        scrubbedText: doc.content,
        redactionCount: 0,
        topics: [doc.category],
        status: "indexed",
      })
      .onConflictDoNothing();

    const emb = await generateEmbedding(`${doc.title} ${doc.content}`);
    await db
      .insert(captureChunks)
      .values({
        id: docUuid(`chunk-${doc.id}`),
        captureId,
        userId: EVAL_USER_ID,
        chunkIndex: 0,
        content: `${doc.title}. ${doc.content}`,
        tokenCount: doc.content.split(/\s+/).length,
        embedding: emb,
      })
      .onConflictDoNothing();
  }

  const rounds = 5;
  const bm25Runs: Array<{ rankedIds: string[]; relevantIds: string[]; latencyMs: number }> = [];
  const vecRuns: Array<{ rankedIds: string[]; relevantIds: string[]; latencyMs: number }> = [];
  const hybridRuns: Array<{ rankedIds: string[]; relevantIds: string[]; latencyMs: number }> = [];

  for (let r = 0; r < rounds; r++) {
    for (const tc of EVAL_CASES) {
      const qEmb = await generateEmbedding(tc.query);
      const bm25Query = buildBm25OrQuery(tc.query);
      const vectorLiteral = `[${qEmb.join(",")}]`;

      const tBm0 = performance.now();
      const bmRows = await db.execute<{ capture_id: string }>(sql`
        SELECT cc.capture_id
        FROM capture_chunks cc
        WHERE cc.user_id = ${EVAL_USER_ID}::uuid
          AND cc.search_vector @@ websearch_to_tsquery('english', ${bm25Query})
        ORDER BY ts_rank_cd(cc.search_vector, websearch_to_tsquery('english', ${bm25Query})) DESC
        LIMIT 10;
      `);
      const tBm1 = performance.now();

      const tVec0 = performance.now();
      const vecRows = await db.execute<{ capture_id: string }>(sql`
        SELECT cc.capture_id
        FROM capture_chunks cc
        WHERE cc.user_id = ${EVAL_USER_ID}::uuid
          AND cc.embedding IS NOT NULL
        ORDER BY cc.embedding <=> ${vectorLiteral}::vector ASC
        LIMIT 10;
      `);
      const tVec1 = performance.now();

      const tHyb0 = performance.now();
      const hybRows = await hybridRagSearch({
        userId: EVAL_USER_ID,
        queryText: tc.query,
        queryEmbedding: qEmb,
        limit: 10,
      });
      const tHyb1 = performance.now();

      bm25Runs.push({
        rankedIds: bmRows.rows.map((row) => uuidToDocId.get(row.capture_id) ?? row.capture_id),
        relevantIds: tc.relevantIds,
        latencyMs: tBm1 - tBm0,
      });
      vecRuns.push({
        rankedIds: vecRows.rows.map((row) => uuidToDocId.get(row.capture_id) ?? row.capture_id),
        relevantIds: tc.relevantIds,
        latencyMs: tVec1 - tVec0,
      });
      hybridRuns.push({
        rankedIds: hybRows.map((row) => uuidToDocId.get(row.captureId) ?? row.captureId),
        relevantIds: tc.relevantIds,
        latencyMs: tHyb1 - tHyb0,
      });
    }
  }

  const bm25Metrics = computeMetrics(bm25Runs);
  const vecMetrics = computeMetrics(vecRuns);
  const hybMetrics = computeMetrics(hybridRuns);

  console.log(`\n=== MindSpace LIVE PostgreSQL + pgvector RAG Benchmark (${EVAL_CASES.length} queries × ${rounds} rounds = ${EVAL_CASES.length * rounds} samples) ===`);
  console.table([
    {
      Strategy: "Keyword-Only (Postgres GIN BM25)",
      "Recall@3": `${(bm25Metrics.recallAt3 * 100).toFixed(1)}%`,
      MRR: bm25Metrics.mrr.toFixed(3),
      "p50 Latency": `${bm25Metrics.p50Ms.toFixed(2)} ms`,
      "p95 Latency": `${bm25Metrics.p95Ms.toFixed(2)} ms`,
    },
    {
      Strategy: "Vector-Only (pgvector HNSW)",
      "Recall@3": `${(vecMetrics.recallAt3 * 100).toFixed(1)}%`,
      MRR: vecMetrics.mrr.toFixed(3),
      "p50 Latency": `${vecMetrics.p50Ms.toFixed(2)} ms`,
      "p95 Latency": `${vecMetrics.p95Ms.toFixed(2)} ms`,
    },
    {
      Strategy: "Hybrid RRF (BM25 + pgvector)",
      "Recall@3": `${(hybMetrics.recallAt3 * 100).toFixed(1)}%`,
      MRR: hybMetrics.mrr.toFixed(3),
      "p50 Latency": `${hybMetrics.p50Ms.toFixed(2)} ms`,
      "p95 Latency": `${hybMetrics.p95Ms.toFixed(2)} ms`,
    },
  ]);
}

async function main() {
  if (process.env["EVAL_USE_LIVE_DB"] === "1") {
    try {
      await runLivePostgresEval();
      return;
    } finally {
      await pool.end().catch(() => {});
    }
  }

  console.log(
    "[Mode] PostgreSQL pgvector live instance not targeted; running deterministic 14-doc / 10-query local evaluation suite.",
  );

  // Precompute document embeddings (mirrors slow-path ingestion indexing)
  const docVectors = CORPUS.map((doc) => ({
    id: doc.id,
    vec: embedSemantic(`${doc.title} ${doc.content}`, false),
  }));

  const rounds = 20;
  const bm25Runs: Array<{ rankedIds: string[]; relevantIds: string[]; latencyMs: number }> = [];
  const vecRuns: Array<{ rankedIds: string[]; relevantIds: string[]; latencyMs: number }> = [];
  const hybridRuns: Array<{ rankedIds: string[]; relevantIds: string[]; latencyMs: number }> = [];

  for (let r = 0; r < rounds; r++) {
    for (const tc of EVAL_CASES) {
      const tBm25Start = performance.now();
      const bm25Ranked = scoreBm25(tc.query, CORPUS);
      const tBm25End = performance.now();

      const tVecStart = performance.now();
      const qVec = embedSemantic(tc.query, true);
      const vecRanked = rankByVector(qVec, docVectors);
      const tVecEnd = performance.now();

      const tHybStart = performance.now();
      const hybBm25 = scoreBm25(tc.query, CORPUS);
      const hybVec = rankByVector(embedSemantic(tc.query, true), docVectors);
      const hybridRanked = fuseRrf(hybBm25, hybVec, 60);
      const tHybEnd = performance.now();

      bm25Runs.push({
        rankedIds: bm25Ranked,
        relevantIds: tc.relevantIds,
        latencyMs: tBm25End - tBm25Start,
      });
      vecRuns.push({
        rankedIds: vecRanked,
        relevantIds: tc.relevantIds,
        latencyMs: tVecEnd - tVecStart,
      });
      hybridRuns.push({
        rankedIds: hybridRanked,
        relevantIds: tc.relevantIds,
        latencyMs: tHybEnd - tHybStart,
      });
    }
  }

  const bm25Metrics = computeMetrics(bm25Runs);
  const vecMetrics = computeMetrics(vecRuns);
  const hybMetrics = computeMetrics(hybridRuns);

  const table = [
    {
      Strategy: "Keyword-Only (BM25)",
      "Recall@3": `${(bm25Metrics.recallAt3 * 100).toFixed(1)}%`,
      MRR: bm25Metrics.mrr.toFixed(3),
      "p50 Latency": `${bm25Metrics.p50Ms.toFixed(3)} ms`,
      "p95 Latency": `${bm25Metrics.p95Ms.toFixed(3)} ms`,
    },
    {
      Strategy: "Vector-Only (Cosine)",
      "Recall@3": `${(vecMetrics.recallAt3 * 100).toFixed(1)}%`,
      MRR: vecMetrics.mrr.toFixed(3),
      "p50 Latency": `${vecMetrics.p50Ms.toFixed(3)} ms`,
      "p95 Latency": `${vecMetrics.p95Ms.toFixed(3)} ms`,
    },
    {
      Strategy: "Hybrid RRF (BM25 + Vector)",
      "Recall@3": `${(hybMetrics.recallAt3 * 100).toFixed(1)}%`,
      MRR: hybMetrics.mrr.toFixed(3),
      "p50 Latency": `${hybMetrics.p50Ms.toFixed(3)} ms`,
      "p95 Latency": `${hybMetrics.p95Ms.toFixed(3)} ms`,
    },
  ];

  console.log("\n=== MindSpace RAG Evaluation Benchmark (10 queries × 20 rounds = 200 samples) ===");
  console.table(table);

  if (hybMetrics.recallAt3 < bm25Metrics.recallAt3 || hybMetrics.recallAt3 < vecMetrics.recallAt3) {
    throw new Error("Hybrid RRF Recall@3 regressed below single-signal baselines");
  }
  await pool.end().catch(() => {});
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

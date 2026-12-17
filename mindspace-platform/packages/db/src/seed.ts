import { pool, db } from "./client.js";
import {
  calendarEvents,
  captureChunks,
  captureLinks,
  captures,
  users,
} from "./schema.js";

const DEFAULT_USER_ID = "00000000-0000-4000-8000-000000000001";
const CAPTURE_1_ID = "10000000-0000-4000-8000-000000000101";
const CAPTURE_2_ID = "10000000-0000-4000-8000-000000000102";

/** Deterministic normalized 1536-dim embedding for reproducible seed tests without external API keys. */
function deterministicSeedEmbedding(seedValue: number): number[] {
  const vec = new Array<number>(1536);
  let normSq = 0;
  for (let i = 0; i < 1536; i++) {
    const val = Math.sin((i + 1) * seedValue * 0.137) * Math.cos((i + 3) * 0.051);
    vec[i] = val;
    normSq += val * val;
  }
  const norm = Math.sqrt(normSq) || 1;
  for (let i = 0; i < 1536; i++) {
    vec[i] = Number((vec[i]! / norm).toFixed(6));
  }
  return vec;
}

async function seedDatabase() {
  console.log("[db:seed] Seeding default workspace user, sample captures, chunks, and calendar events...");

  // 1. Default Test User
  await db
    .insert(users)
    .values({
      id: DEFAULT_USER_ID,
      email: "aditya@mindspace.local",
      name: "Aditya Yadav",
      avatarInitial: "A",
      dailyTokenQuota: 500_000,
    })
    .onConflictDoNothing();

  // 2. Two Sample Captures (Architecture RFC & Flight Booking)
  await db
    .insert(captures)
    .values([
      {
        id: CAPTURE_1_ID,
        userId: DEFAULT_USER_ID,
        idempotencyKey: "seed-capture-pgvector-hybrid-rag",
        normalizedUrlHash: "seed_hash_hybrid_rag_v1",
        url: "https://engineering.mindspace.local/docs/hybrid-rag",
        domain: "engineering.mindspace.local",
        title: "Hybrid RAG Architecture: BM25 + pgvector RRF",
        captureType: "page",
        scrubbedText:
          "MindSpace indexes captured web knowledge using both PostgreSQL tsvector keyword ranking and 1536-dimensional pgvector cosine similarity with HNSW indexing. Reciprocal Rank Fusion merges exact identifier matches with semantic conceptual similarity. Follow-up benchmark review scheduled for tomorrow at 10:00 AM.",
        redactionCount: 0,
        summaryMarkdown:
          "- Combines PostgreSQL `ts_rank_cd` BM25 ranking with `pgvector` HNSW cosine search\n- Uses Reciprocal Rank Fusion (RRF, k=60) for balanced retrieval precision\n- Redacts emails and API secrets client-side before ingestion",
        topics: ["rag", "pgvector", "architecture"],
        status: "indexed",
        cacheHit: false,
        modelUsed: "seed-deterministic",
        latencyMs: 42,
      },
      {
        id: CAPTURE_2_ID,
        userId: DEFAULT_USER_ID,
        idempotencyKey: "seed-capture-indigo-goa-itinerary",
        normalizedUrlHash: "seed_hash_indigo_goa_v1",
        url: "https://indigo.in/booking/6E-2124",
        domain: "indigo.in",
        title: "Goa Flight Itinerary 6E-2124",
        captureType: "region_snip",
        scrubbedText:
          "IndiGo Flight 6E-2124 departing New Delhi (DEL) Terminal 3 on Dec 18 at 10:30 AM arriving Goa (GOI) at 1:05 PM. Cabin bag limit 7 kg, check-in allowance 15 kg. Receipt sent to [EMAIL_REDACTED].",
        redactionCount: 1,
        summaryMarkdown:
          "- Flight **6E-2124**: New Delhi (DEL T3) → Goa (GOI)\n- Departure: **Dec 18, 10:30 AM** (15 kg check-in baggage)\n- Contact email scrubbed prior to storage",
        topics: ["travel", "goa", "flight"],
        status: "indexed",
        cacheHit: false,
        modelUsed: "seed-deterministic",
        latencyMs: 38,
      },
    ])
    .onConflictDoNothing();

  // 3. Vector + Full-Text Chunks for Hybrid Search testing
  await db
    .insert(captureChunks)
    .values([
      {
        id: "20000000-0000-4000-8000-000000000201",
        captureId: CAPTURE_1_ID,
        userId: DEFAULT_USER_ID,
        chunkIndex: 0,
        content:
          "MindSpace indexes captured web knowledge using both PostgreSQL tsvector keyword ranking and 1536-dimensional pgvector cosine similarity with HNSW indexing.",
        tokenCount: 22,
        embedding: deterministicSeedEmbedding(1),
        sourceRegion: { snippetOffset: 0 },
      },
      {
        id: "20000000-0000-4000-8000-000000000202",
        captureId: CAPTURE_2_ID,
        userId: DEFAULT_USER_ID,
        chunkIndex: 0,
        content:
          "IndiGo Flight 6E-2124 departing New Delhi Terminal 3 on Dec 18 at 10:30 AM arriving Goa. Check-in baggage allowance is 15 kg.",
        tokenCount: 23,
        embedding: deterministicSeedEmbedding(2),
        sourceRegion: { x: 120, y: 180, width: 640, height: 220 },
      },
    ])
    .onConflictDoNothing();

  // 4. Semantic Graph Link (for React Flow)
  await db
    .insert(captureLinks)
    .values({
      userId: DEFAULT_USER_ID,
      sourceCaptureId: CAPTURE_1_ID,
      targetCaptureId: CAPTURE_2_ID,
      sharedTopic: "mindspace-knowledge",
      similarityScore: 0.72,
    })
    .onConflictDoNothing();

  // 5. Two Custom Calendar Events (one approved & scheduled, one pending HITL approval)
  const now = Date.now();
  const oneHour = 3_600_000;
  const oneDay = 86_400_000;

  await db
    .insert(calendarEvents)
    .values([
      {
        id: "30000000-0000-4000-8000-000000000301",
        userId: DEFAULT_USER_ID,
        captureId: CAPTURE_1_ID,
        title: "Hybrid RAG Benchmark Review",
        description: "Verify p95 retrieval latency across BM25 and HNSW cosine similarity.",
        location: "Local Engineering Desk",
        startAt: new Date(now + oneDay),
        endAt: new Date(now + oneDay + oneHour),
        status: "scheduled",
        priority: "high",
        reminderMinutesBefore: 15,
      },
      {
        id: "30000000-0000-4000-8000-000000000302",
        userId: DEFAULT_USER_ID,
        captureId: CAPTURE_2_ID,
        title: "IndiGo 6E-2124 Check-in & Airport Departure",
        description: "Web check-in 24h prior; 15 kg luggage allowance confirmed.",
        location: "New Delhi T3 → Goa",
        startAt: new Date(now + oneDay * 5),
        endAt: new Date(now + oneDay * 5 + oneHour * 2),
        status: "pending_approval",
        priority: "medium",
        reminderMinutesBefore: 60,
      },
    ])
    .onConflictDoNothing();

  console.log("[db:seed] Seed complete.");
  await pool.end();
}

seedDatabase().catch((err) => {
  console.error("[db:seed] Seed failed:", err);
  process.exit(1);
});

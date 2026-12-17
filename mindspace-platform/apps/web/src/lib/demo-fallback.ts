import type { CalendarEventItem } from "./calendar-conflicts";

export interface CaptureRecord {
  id: string;
  userId: string;
  url: string;
  domain: string;
  title: string;
  captureType: "page" | "region_snip" | "manual";
  scrubbedText: string;
  redactionCount: number;
  screenshotDataUrl?: string | null;
  summaryMarkdown: string;
  topics: string[];
  cacheHit?: boolean;
  createdAt: string;
}

export interface RagCitation {
  chunkId: string;
  captureId: string;
  captureTitle: string;
  captureUrl: string;
  captureDomain: string;
  screenshotDataUrl?: string | null;
  content: string;
  bm25Score: number;
  vectorScore: number;
  rrfScore: number;
  sourceRegion?: {
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    snippetOffset?: number;
  } | null;
}

export interface GraphNodeData {
  id: string;
  title: string;
  domain: string;
  topics: string[];
  captureType?: string;
  summaryMarkdown?: string | null;
  url?: string;
}

export interface GraphEdgeData {
  id: string;
  sourceCaptureId: string;
  targetCaptureId: string;
  sharedTopic?: string | null;
  relationReason?: string | null;
  similarityScore: number;
}

function makeSvgPreview(title: string, accent: string, subtitle: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="320" viewBox="0 0 640 320">
    <rect width="640" height="320" rx="16" fill="#FAF8F5" stroke="#E8E4DD" stroke-width="2"/>
    <rect x="24" y="24" width="592" height="44" rx="10" fill="#FFFFFF" stroke="#E8E4DD"/>
    <circle cx="46" cy="46" r="8" fill="${accent}"/>
    <text x="66" y="51" font-family="ui-sans-serif, system-ui" font-size="14" font-weight="600" fill="#1C1917">${title}</text>
    <rect x="24" y="88" width="380" height="196" rx="12" fill="#FFFFFF" stroke="#E8E4DD"/>
    <text x="42" y="122" font-family="ui-monospace, monospace" font-size="12" fill="#57534E">${subtitle}</text>
    <rect x="42" y="142" width="280" height="12" rx="6" fill="#F2EFE9"/>
    <rect x="42" y="168" width="330" height="12" rx="6" fill="#F2EFE9"/>
    <rect x="42" y="194" width="240" height="12" rx="6" fill="#E7E5E4"/>
    <rect x="420" y="88" width="196" height="196" rx="12" fill="${accent}" fill-opacity="0.09" stroke="${accent}" stroke-opacity="0.35"/>
    <text x="442" y="124" font-family="ui-sans-serif, system-ui" font-size="13" font-weight="600" fill="#1C1917">Captured Region</text>
    <text x="442" y="148" font-family="ui-sans-serif, system-ui" font-size="11" fill="#57534E">DPR 2.0x Crop</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function todayAt(hour: number, minute = 0): string {
  const now = new Date();
  const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute, 0, 0);
  return dt.toISOString();
}

function addDaysAt(days: number, hour: number, minute = 0): string {
  const now = new Date();
  const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour, minute, 0, 0);
  return dt.toISOString();
}

export const DEMO_USER_ID = "00000000-0000-4000-8000-000000000001";

export const INITIAL_DEMO_CAPTURES: CaptureRecord[] = [
  {
    id: "10000000-0000-4000-8000-000000000001",
    userId: DEMO_USER_ID,
    url: "https://nextjs.org/docs/app/building-your-application/routing",
    domain: "nextjs.org",
    title: "Next.js App Router & Streaming Suspense Architecture",
    captureType: "page",
    scrubbedText:
      "Server Components stream UI chunks progressively while keeping database queries and API secrets isolated on the server. Client boundaries use 'use client' for interactive timelines and React Flow canvases.",
    redactionCount: 1,
    screenshotDataUrl: makeSvgPreview("Next.js App Router", "#D97706", "RSC + Streaming Suspense Boundaries"),
    summaryMarkdown:
      "Server Components reduce client bundle size by keeping data fetching server-side, paired with TanStack Query optimistic mutations for interactive sub-trees.",
    topics: ["architecture", "nextjs", "frontend"],
    cacheHit: true,
    createdAt: new Date(Date.now() - 45 * 60_000).toISOString(),
  },
  {
    id: "10000000-0000-4000-8000-000000000002",
    userId: DEMO_USER_ID,
    url: "https://github.com/pgvector/pgvector#hnsw",
    domain: "github.com",
    title: "pgvector HNSW Indexing & Hybrid RRF Ranking",
    captureType: "region_snip",
    scrubbedText:
      "HNSW indexes support vector_cosine_ops with m=16 and ef_construction=64. Combining PostgreSQL tsvector BM25 full-text scores with vector distance via Reciprocal Rank Fusion (k=60) boosts recall on technical queries.",
    redactionCount: 0,
    screenshotDataUrl: makeSvgPreview("pgvector HNSW + BM25", "#059669", "CREATE INDEX ... USING hnsw (embedding)"),
    summaryMarkdown:
      "Reciprocal Rank Fusion merges keyword matches (GIN tsvector) and semantic similarity (HNSW cosine) into a unified ranked citation list.",
    topics: ["rag", "pgvector", "architecture"],
    cacheHit: false,
    createdAt: new Date(Date.now() - 120 * 60_000).toISOString(),
  },
  {
    id: "10000000-0000-4000-8000-000000000003",
    userId: DEMO_USER_ID,
    url: "https://redis.io/docs/latest/develop/use/rate-limiting/",
    domain: "redis.io",
    title: "Redis Lua Token Bucket & Semantic Response Caching",
    captureType: "page",
    scrubbedText:
      "Atomic Redis Lua scripts enforce per-user token bucket quotas without race conditions. Normalizing URLs and hashing payloads unlocks sub-20ms semantic cache hits at zero LLM cost.",
    redactionCount: 2,
    screenshotDataUrl: makeSvgPreview("Redis FinOps Cache", "#6366F1", "EVAL token_bucket_lua -> X-Cache: HIT"),
    summaryMarkdown:
      "Atomic Lua token buckets prevent duplicate capture bursts while SHA-256 semantic hashing serves repeated captures in <20ms.",
    topics: ["redis", "architecture", "finops"],
    cacheHit: true,
    createdAt: new Date(Date.now() - 240 * 60_000).toISOString(),
  },
  {
    id: "10000000-0000-4000-8000-000000000004",
    userId: DEMO_USER_ID,
    url: "https://reactflow.dev/learn/concepts/custom-nodes",
    domain: "reactflow.dev",
    title: "React Flow Custom Nodes & Semantic Topic Clustering",
    captureType: "region_snip",
    scrubbedText:
      "Custom React Flow nodes render domain metadata, topic pills, and edge weights derived from shared topics and pgvector similarity scores above 0.72.",
    redactionCount: 0,
    screenshotDataUrl: makeSvgPreview("Semantic Graph", "#0284C7", "Handle + Custom CaptureNode Card"),
    summaryMarkdown:
      "React Flow renders interactive semantic capture clusters with edge labels for shared topic links and similarity confidence.",
    topics: ["frontend", "rag", "graph"],
    cacheHit: false,
    createdAt: new Date(Date.now() - 360 * 60_000).toISOString(),
  },
];

export const INITIAL_DEMO_EVENTS: CalendarEventItem[] = [
  {
    id: "20000000-0000-4000-8000-000000000001",
    userId: DEMO_USER_ID,
    captureId: "10000000-0000-4000-8000-000000000002",
    title: "Tune pgvector HNSW ef_search benchmark",
    description: "Compare recall@10 across ef_search=40, 80, 120 using seeded dataset.",
    startAt: todayAt(10, 0),
    endAt: todayAt(11, 0),
    status: "scheduled",
    priority: "high",
    reminderMinutesBefore: 15,
  },
  {
    id: "20000000-0000-4000-8000-000000000002",
    userId: DEMO_USER_ID,
    captureId: "10000000-0000-4000-8000-000000000003",
    title: "Review Redis FinOps Cache Hit Telemetry",
    description: "Audit X-Cache HIT ratio and OpenTelemetry p95 stream latency.",
    startAt: todayAt(10, 30),
    endAt: todayAt(11, 30),
    status: "pending_approval",
    priority: "high",
    reminderMinutesBefore: 10,
  },
  {
    id: "20000000-0000-4000-8000-000000000003",
    userId: DEMO_USER_ID,
    captureId: "10000000-0000-4000-8000-000000000001",
    title: "Design Review: Keyboard-First Capture Navigation",
    description: "Verify J/K/Enter/Esc accessibility flows across desktop viewports.",
    startAt: todayAt(14, 0),
    endAt: todayAt(14, 45),
    status: "scheduled",
    priority: "medium",
    reminderMinutesBefore: 15,
  },
  {
    id: "20000000-0000-4000-8000-000000000004",
    userId: DEMO_USER_ID,
    captureId: "10000000-0000-4000-8000-000000000004",
    title: "Publish ADR-003 on Shadow DOM & Constructable CSS",
    description: "Document CSSStyleSheet isolation strategy and focus restoration.",
    startAt: addDaysAt(1, 11, 0),
    endAt: addDaysAt(1, 12, 0),
    status: "pending_approval",
    priority: "low",
    reminderMinutesBefore: 15,
  },
];

export function searchDemoRag(query: string, captures: CaptureRecord[], limit = 6): {
  mode: string;
  answer: string;
  citations: RagCitation[];
} {
  const terms = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);

  const scored = captures
    .map((c) => {
      const hay = `${c.title} ${c.scrubbedText} ${c.summaryMarkdown} ${c.topics.join(" ")}`.toLowerCase();
      const hits = terms.reduce((acc, t) => acc + (hay.includes(t) ? 1 : 0), 0);
      return { c, hits };
    })
    .filter((row) => row.hits > 0)
    .sort((a, b) => b.hits - a.hits)
    .slice(0, limit);

  const citations: RagCitation[] = scored.map(({ c, hits }, index) => ({
    chunkId: `${c.id}-chunk-${index}`,
    captureId: c.id,
    captureTitle: c.title,
    captureUrl: c.url,
    captureDomain: c.domain,
    screenshotDataUrl: c.screenshotDataUrl ?? null,
    content: c.scrubbedText,
    bm25Score: hits > 0 ? Number((0.45 + hits * 0.14).toFixed(2)) : 0.21,
    vectorScore: hits > 0 ? Number((0.76 + Math.min(0.2, hits * 0.04)).toFixed(2)) : 0.61,
    rrfScore: hits > 0 ? Number((0.031 + hits * 0.004).toFixed(3)) : 0.016,
    sourceRegion: { x: 24, y: 88, width: 380, height: 196 },
  }));

  const top = citations.slice(0, 3);
  const answer =
    top.length > 0
      ? [
          `**Synthesized Notes — ${query}**`,
          ...top.map((cit, i) => {
            const firstSentence = cit.content.replace(/([.!?])\s+/g, "$1\n").split("\n")[0] || cit.content;
            const trimmed = /[.!?]$/.test(firstSentence.trim()) ? firstSentence.trim() : `${firstSentence.trim()}.`;
            return `- **${cit.captureTitle}** [${i + 1}]: ${trimmed}`;
          }),
        ].join("\n\n")
      : "No captured knowledge met the relevance threshold for that query.";

  return {
    mode: "offline_demo_fallback",
    answer,
    citations,
  };
}

export function buildDemoGraph(captures: CaptureRecord[]): {
  nodes: GraphNodeData[];
  edges: GraphEdgeData[];
} {
  const nodes: GraphNodeData[] = captures.map((c) => ({
    id: c.id,
    title: c.title,
    domain: c.domain,
    topics: c.topics,
    captureType: c.captureType,
    summaryMarkdown: c.summaryMarkdown,
    url: c.url,
  }));

  const edges: GraphEdgeData[] = [];
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i]!;
      const b = nodes[j]!;
      const shared = a.topics.find((t) => b.topics.includes(t));
      if (shared) {
        edges.push({
          id: `edge-${a.id}-${b.id}`,
          sourceCaptureId: a.id,
          targetCaptureId: b.id,
          sharedTopic: shared,
          similarityScore: 0.84,
        });
      }
    }
  }

  return { nodes, edges };
}

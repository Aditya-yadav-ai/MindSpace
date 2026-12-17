# MindSpace v2.0 — Hybrid AI Memory & Chrome Workspace Platform

**MindSpace** is a production-grade, local-first hybrid AI productivity platform uniting a **Chrome Extension (Manifest V3)** and a **Next.js App Router Web Workspace** over a **Fastify + PostgreSQL (`pgvector`) + Upstash Redis + Groq LPU** backend.

Pressing `Alt + B` (or `Alt + Shift + B` to drag-snip a screen region) extracts webpage context or timestamped YouTube transcripts, scrubs sensitive PII locally in the browser, routes requests securely through the MV3 **Background Service Worker API Proxy**, streams answers token-by-token (`openai/gpt-oss-120b` + `qwen/qwen3.8-27b` vision) with `X-MindSpace-Cache` acceleration, seeks active videos on clickable `[MM:SS]` chips, compares multiple open browser tabs, and exports cited study notes to Markdown.

---

## System Architecture

```mermaid
flowchart LR
  subgraph Browser["Chrome Extension MV3 (/apps/extension)"]
    Hotkeys["Alt+B / Alt+Shift+B + Draggable Overlay"]
    PII["Client PII Scrubber (Luhn / Keys / JWT / Email)"]
    SWProxy["MV3 Service Worker Proxy + Port SSE\n(chrome:// Filter & Tab Extractor)"]
    Queue["Dexie IndexedDB Auto-Sync Queue"]
    Hotkeys --> PII --> Queue
    Hotkeys <-->|chrome.runtime| SWProxy
  end

  subgraph API["Backend Engine (/apps/api — Fastify + Zod)"]
    RateLimit["Redis Lua Token Bucket + Tenant UUID"]
    Cache["Semantic Redis Cache v2 (900s TTL · X-MindSpace-Cache)"]
    Stream["SSE Stream (/v1/rag/synthesize/stream)"]
    LLM["Groq LPU (openai/gpt-oss-120b · qwen/qwen3.8-27b Vision)"]
    SWProxy -->|HTTP / SSE| RateLimit --> Cache --> Stream --> LLM
  end

  subgraph Data["Persistence (/packages/db)"]
    PG[("Neon PostgreSQL + pgvector\nGIN tsvector + HNSW vector_cosine_ops")]
    Redis[("Upstash Redis TLS\nSemantic Cache + Rate Limit + Queues")]
  end

  subgraph Web["Next.js App Router Workspace (/apps/web)"]
    Palette["Global ⌘K Command Palette"]
    Captures["/ Captures (J/K/Enter/Esc + .md Export)"]
    Chat["/chat Split-View RAG + .md Study Notes"]
    Graph["/graph React Flow Knowledge Graph"]
    Cal["/calendar Optimistic Timeline + Slot Resolver"]
  end

  API --> PG
  API --> Redis
  Web <-->|TanStack Query| API
```

---

## v2.0 Feature Matrix & Security Architecture

| Capability | Implementation Details |
| --- | --- |
| **Zero-PNA Service Worker Proxy** | All extension calls route through `service-worker.ts` (`MINDSPACE_API_PROXY` + `mindspace-sse-proxy`) bypassing `https://` Private Network Access / CORS blocks. |
| **Semantic Redis Cache v2** | `SemanticRagCache` hashes normalized query, active URL, content, and sorted tab URLs with 15-minute TTL (`X-MindSpace-Cache: HIT/MISS`) and `<30ms` cached SSE replay. |
| **Multi-Tab Synthesis (`+ Tabs`)** | Compares up to 3 additional `http/https` tabs in a Markdown table; isolates each tab inside `<untrusted_tab_context>` XML tags with `http/https` Zod validation. |
| **Clickable `[MM:SS]` Video Seeking** | Extracts timestamped YouTube transcripts and turns `[MM:SS]` pills into interactive `▶ 01:30` buttons that seek and play the host `<video>`. |
| **Draggable Persistent Overlay** | `560px` transparent-backdrop floating card (`backdrop-filter: none`, `pointer-events: none` wrapper), viewport-clamped, persisted in `chrome.storage.local` with **Snap Reset**. |
| **`⌘K` Palette & `.md` Export** | Global `Cmd+K` / `Ctrl+K` keyboard palette across routes, actions, and Neon captures, plus one-click `.md` study note downloads with YAML frontmatter. |
| **Security & Tenant Isolation** | Shared `@mindspace/shared` Zod contracts, strict `X-MindSpace-User` UUID tenant checks, Upstash Redis Token Bucket rate limiting (`429`), strict CORS allowlist, `javascript:` URI rejection, and `<untrusted_context>` prompt-injection isolation. |

---

## RAG Evaluation Benchmark (`npm run eval:rag`)

| Strategy | Recall@3 | MRR | p50 Latency | p95 Latency |
| --- | :---: | :---: | :---: | :---: |
| Keyword-Only (BM25) | 100.0% | 0.950 | 0.103 ms | 0.285 ms |
| Vector-Only (Cosine) | 100.0% | 1.000 | 0.304 ms | 0.820 ms |
| **Hybrid RRF (BM25 + Vector)** | **100.0%** | **1.000** | **0.397 ms** | **1.023 ms** |

### Live Neon PostgreSQL (`pgvector` HNSW + `GIN` BM25) & Upstash Redis TLS
| Live DB Strategy | Recall@3 | MRR | p50 Latency | p95 Latency |
| --- | :---: | :---: | :---: | :---: |
| Keyword-Only (Postgres GIN BM25) | 90.0% | 0.925 | 135.75 ms | 178.00 ms |
| Vector-Only (`pgvector` HNSW) | 90.0% | 0.870 | 141.95 ms | 189.48 ms |
| **Hybrid RRF (`BM25 + pgvector` + Threshold)** | **90.0%** | **0.917** | **149.11 ms** | **200.09 ms** |

---

## 3-Step Local Quickstart

1. **Configure `.env` and migrate database:**
   ```bash
   cp .env.example .env
   npm install
   npm --workspace=@mindspace/db run db:migrate && npm --workspace=@mindspace/db run db:seed
   ```
2. **Build and start all workspace services (`:3000` Web, `:3001` API, Extension Watch):**
   ```bash
   npm run build
   npm run dev
   ```
3. **Load Chrome Extension (`apps/extension/dist`):**
   - Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select `mindspace-platform/apps/extension/dist`.
   - Press **`Alt + B`** on any webpage or YouTube video, attach open tabs via **`+ Tabs`**, or press **`⌘K`** in `http://localhost:3000`.

### Test & Security Gate
```bash
npm --workspace=@mindspace/shared test
npm --workspace=@mindspace/api test
npm --workspace=@mindspace/extension test
npm --workspace=@mindspace/web test
npm run test:e2e
```

---

## Architecture Decision Records
- [ADR-001: Hybrid Extension + Web Workspace Architecture](docs/adr/001-hybrid-extension-web-architecture.md)
- [ADR-002: PostgreSQL pgvector + BM25 Hybrid RRF over Dedicated Vector DBs](docs/adr/002-pgvector-hybrid-rrf-over-dedicated-vector-db.md)
- [ADR-003: Shadow DOM CSS Isolation and Client-Side PII Redaction](docs/adr/003-shadow-dom-isolation-and-client-pii-redaction.md)
- [ADR-004: Fast-Path SSE Streaming, Redis Semantic Cache, and BullMQ DLQ](docs/adr/004-fast-path-sse-and-bullmq-dlq-pipeline.md)

# MindSpace — Hybrid AI Memory, Browser Agent & Chrome Workspace Platform

[![MindSpace CI/CD Pipeline](https://github.com/Aditya-yadav-ai/MindSpace/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Aditya-yadav-ai/MindSpace/actions/workflows/ci.yml)
[![MindSpace v2.5 Monorepo CI](https://github.com/Aditya-yadav-ai/MindSpace/actions/workflows/platform-ci.yml/badge.svg?branch=main)](https://github.com/Aditya-yadav-ai/MindSpace/actions/workflows/platform-ci.yml)

**MindSpace** is a production-grade, privacy-first AI productivity platform uniting a **Chrome Extension (Manifest V3)**, a **Next.js App Router Web Workspace**, and a **Fastify + PostgreSQL (`pgvector`) + Redis** backend alongside the **Stage 8 Google Workspace & Multi-Agent Python Suite**.

---

## Architecture Overview (3-Tier TypeScript Monorepo + Stage 8 Suite)

The primary **v2.5 Monorepo** ([`mindspace-platform/`](mindspace-platform/README.md)) implements a three-tier architecture engineered for zero host-CSS collision, zero keyboard bleed, and hybrid retrieval:

```mermaid
flowchart LR
  subgraph Ext["1. Chrome MV3 Extension (apps/extension)"]
    Shadow["Shadow DOM Overlay (Alt+B / Alt+Shift+B)\nSpacebar Guard + / Slash Commands + Agent UI"]
    PII["Client PII Scrubber & 12k Char Cap"]
    SW["MV3 Service Worker Proxy + Port SSE\nDexie IndexedDB Offline Sync Queue"]
    Shadow --> PII --> SW
  end

  subgraph API["2. Fastify REST/SSE API (apps/api)"]
    RL["Redis Lua Token Bucket + X-MindSpace-User"]
    Cache["Semantic Redis Cache v2 (900s TTL · X-MindSpace-Cache)"]
    Rag["SSE Token Stream + /v1/agent/plan Guardrails"]
    SW -->|HTTP / SSE| RL --> Cache --> Rag
  end

  subgraph Data["3. Persistence & Web Workspace (packages/db + apps/web)"]
    PG[("PostgreSQL + pgvector HNSW\n+ GIN BM25 Hybrid RRF")]
    Redis[("Redis TLS\nRate Limit + Semantic Cache + BullMQ")]
    Web["Next.js App Router Dashboard\n/ · /chat · /graph · /calendar"]
    Rag --> PG
    Rag --> Redis
    Web <-->|TanStack Query| API
  end
```

### Core Layers

| Layer | Location | Highlights |
| --- | --- | --- |
| **Chrome MV3 Extension** | `mindspace-platform/apps/extension` | Isolated Shadow DOM (`Constructable Stylesheets`), bubble-phase host keyboard guard, slash commands (`/`), autonomous DOM highlighter, screenshot compression (`<= 1280px`), rAF stream batching, and Service Worker CORS/PNA proxy. |
| **Fastify REST/SSE API** | `mindspace-platform/apps/api` | Zod-validated shared contracts (`@mindspace/shared`), SSE token streaming (`req.raw` abort cleanup), Redis Lua token-bucket rate limiting, Semantic Cache v2, Groq LPU inference, and `POST /v1/agent/plan` safety boundaries. |
| **Next.js Dashboard** | `mindspace-platform/apps/web` | `⌘K` command palette, split-view cited RAG `/chat`, interactive `@xyflow/react` knowledge `/graph`, and `/calendar` conflict auto-resolver with `.md` study note export. |
| **Hybrid RAG & Cache** | `mindspace-platform/packages/db` | PostgreSQL `pgvector` HNSW cosine similarity + `tsvector` GIN BM25 combined via **Reciprocal Rank Fusion (RRF)** and minimum relevance thresholds, paired with Redis caching. |
| **Stage 8 Google Suite** | `src/` + `apps/api/` | React 19 / TanStack Start workspace & FastAPI CrewAI/ADK/MCP/A2A engine supporting **14 Google Workspace services** with AES-256-GCM OAuth token encryption. |

---

## Verified Test Summary (`121/121` JS/TS Tests Passing)

| Suite | Scope | Verified Result |
| --- | --- | --- |
| **`mindspace-stage8` (`npm run test:all`)** | Auth/JWT/Linking (`13`), PDF Fonts (`4`), Google Adapters (`19`), Scope Registry (`9`), Gmail Execution (`4`), Chrome MV3 Extension (`11`) | **60 / 60 passed** |
| **`mindspace-platform` Workspaces** | `@mindspace/shared` (`5`), `@mindspace/api` + Security + Agent Planner (`29`), `@mindspace/extension` + Perf Cleanup (`22`), `@mindspace/web` (`5`) | **61 / 61 passed** |
| **Combined Unit & Integration Total** | `mindspace-stage8` + `mindspace-platform` | **121 / 121 passed (0 failed)** |
| **Playwright End-to-End (`npm run test:e2e`)** | Real Chromium Web Workspace (`/`, `/chat`, `/graph`, `/calendar`) + MV3 Shadow DOM (`Alt+B`, host isolation, `/`, Agent Mode) | **5 / 5 passed** |
| **Python Multi-Agent & FastAPI (`pytest`)** | Core API, MCP, A2A SDK, Blackboard, Security Hardening (`apps/api/tests`) | **Passing in [CI](.github/workflows/ci.yml)** |

---

## Quick Start

### Option A: MindSpace v2.5 Monorepo (Local Dev)

Requires **Node.js 22+** and **npm 10+**.

```bash
cd mindspace-platform
cp .env.example .env
npm install
npm run build
npm run dev
```

- **Web Dashboard:** `http://localhost:3000`
- **Fastify REST/SSE API:** `http://127.0.0.1:3001/health`
- **Load Chrome Extension:** Open `chrome://extensions` → enable **Developer mode** → **Load unpacked** → select `mindspace-platform/apps/extension/dist`. Press **`Alt + B`** on any page.

### Option B: Docker Compose & In-Memory Testing (`MINDSPACE_INMEMORY_ONLY=1`)

Run PostgreSQL (`pgvector`), Redis, API, and Web together via Docker ([`mindspace-platform/docker-compose.yml`](mindspace-platform/docker-compose.yml)):

```bash
cd mindspace-platform
docker compose up -d
npm --workspace=@mindspace/db run db:migrate
npm --workspace=@mindspace/db run db:seed
```

Run the full monorepo test suites **without external Postgres or Redis** using in-memory mode:

```bash
cd mindspace-platform
MINDSPACE_INMEMORY_ONLY=1 npm --workspace=@mindspace/shared test
MINDSPACE_INMEMORY_ONLY=1 npm --workspace=@mindspace/api test
MINDSPACE_INMEMORY_ONLY=1 npm --workspace=@mindspace/extension test
MINDSPACE_INMEMORY_ONLY=1 npm --workspace=@mindspace/web test
MINDSPACE_INMEMORY_ONLY=1 npm run test:e2e
```

### Option C: Stage 8 Suite (TanStack Start + Python FastAPI)

Requires **Node.js 22+** and **Python 3.12**.

```powershell
# 1. Frontend dependencies & tests
npm install
npm run lint
npm run test:all
npm run build:extension

# 2. Python FastAPI & Multi-Agent setup
python -m venv .venv
.\.venv\Scripts\pip install -r apps/api/requirements.txt -r apps/api/mas/requirements_mas.txt
$env:PYTHONPATH = "apps/api"
.\.venv\Scripts\python.exe -m scripts.db_admin migrate
.\.venv\Scripts\python.exe -m pytest apps/api/tests -v --tb=short -q
```

---

## CI/CD Workflows & Security

- **[`.github/workflows/ci.yml`](.github/workflows/ci.yml):** Runs Stage 8 ESLint (`npm run lint`), `test:auth`, `test:pdf`, `test:google`, `build:extension`, `test:extension`, `build`, Python FastAPI/MAS `pytest`, `npm audit`, and secret/conflict checks on Node 22 + Python 3.12.
- **[`.github/workflows/platform-ci.yml`](.github/workflows/platform-ci.yml):** Runs full `mindspace-platform` monorepo build, all 4 workspace suites (`MINDSPACE_INMEMORY_ONLY=1`), secret leak checks, `npm run eval:rag`, and Playwright Chromium E2E tests (`--with-deps`).
- **Security Controls:** Client-side PII scrubbing prior to upload, strict `X-MindSpace-User` UUID tenant checks, AES-256-GCM OAuth token encryption, `<untrusted_webpage_content>` prompt-injection isolation, and zero committed `.env` secrets.

---

## Further Documentation

- [MindSpace v2.5 Architecture & RAG Benchmarks](mindspace-platform/README.md)
- [Architecture Decision Records (ADRs)](mindspace-platform/docs/adr/README.md)
- [License (Apache 2.0)](LICENSE) & [Third-Party Notices](THIRD_PARTY_NOTICES.md)

# ADR-001: Hybrid Chrome Extension + Full-Stack Web Workspace Architecture

## Status
Accepted

## Context
Knowledge workers read technical documentation, travel bookings, invoices, and code snippets across dozens of browser tabs, yet existing note-taking tools force constant tab-switching and manual copy-pasting. A pure web app lacks zero-friction DOM/viewport capture, while a pure Chrome extension cannot support heavy visual knowledge graphs, multi-pane RAG inspection, or durable server-side indexing.

## Decision
Architect MindSpace as a cohesive monorepo (`Turborepo` + shared TypeScript contracts in `@mindspace/shared`) uniting two specialized surfaces over one FastAPI/Fastify API (`@mindspace/api`):
1. **Chrome Extension MV3 (`/apps/extension`):** Handles `Alt+B` full-page Readability extraction, `Alt+Shift+B` DPR-aware region snipping, client-side PII redaction, offline-first `IndexedDB` (`SYNC_PENDING`) queuing, and an isolated in-page Shadow DOM overlay.
2. **Next.js App Router Workspace (`/apps/web`):** Handles exploratory tasks requiring full screen real estate — split-view citation-backed Hybrid RAG search (`/chat`), an interactive `@xyflow/react` semantic knowledge graph (`/graph`), and a custom built-in calendar & collision resolver (`/calendar`).

## Consequences
### Positive
- Zero tab-switching during capture (`Alt+B` completes in-page with live SSE token streaming).
- Shared Zod/TypeScript schemas in `@mindspace/shared` prevent drift between extension payloads, API validation, and web UI state.
- Graceful degradation: extension operates offline via `IndexedDB`, and web workspace exposes deterministic fallback state when disconnected.

### Trade-Offs
- Maintaining two React 19 UI bundles (`CRXJS/Vite` for MV3 CSP compliance and `Next.js` App Router for SSR/SSG) adds build pipeline complexity compared to embedding the entire dashboard inside an extension side-panel iframe.

# ADR-004: Fast-Path SSE Streaming, Redis Semantic Cache, and BullMQ DLQ Pipeline

## Status
Accepted

## Context
Users pressing `Alt+B` expect immediate token streaming (`<300ms` first token), whereas chunking text, generating 1536-dim embeddings, discovering cross-capture graph links, and persisting calendar task proposals can take several seconds and fail transiently due to upstream rate limits or network blips. Additionally, re-capturing identical URLs wastes LLM spend and creates duplicate database records.

## Decision
Split capture processing cleanly into a **Fast Path** and **Slow Path** (`apps/api/src/routes/captures.ts` & `apps/api/src/workers/capture-worker.ts`):
1. **Idempotency + FinOps Semantic Cache:** Require `X-Idempotency-Key`, enforce per-user quotas via an atomic Redis Lua Token Bucket (`429` triggers Dexie offline queueing), and hash normalized URLs/content (stripping `utm_*`/`fbclid` tracking params) in Redis to return cached streams (`X-Cache: HIT`) in `<20ms` at zero LLM cost.
2. **Abort-Safe Fast Path SSE:** Stream completion tokens via Server-Sent Events while listening to `request.raw.on("close", ...)` to trigger `AbortController.abort()`, halting upstream LLM consumption immediately if the user closes the overlay mid-stream.
3. **Resilient Slow Path (`BullMQ` + DLQ):** Enqueue chunking, vector indexing, and entity persistence into Redis-backed `BullMQ` with 3 exponential-backoff attempts (`2000ms` base), routing permanent failures into `mindspace:slow-path:dlq`.

## Consequences
### Positive
- Sub-second perceived capture latency and immediate inline HITL task approval cards without blocking on embedding generation.
- Client aborts no longer burn orphaned LLM tokens, and duplicate clicks/reloads are idempotent.
- Dead-Letter Queue ensures zero silent data loss on transient database/API outages.

### Trade-Offs
- Newly captured documents become searchable via Hybrid RAG a few hundred milliseconds to seconds after the fast-path summary finishes (eventual consistency for embeddings), though immediate metadata is visible right away.

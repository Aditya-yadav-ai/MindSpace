import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { desc, eq } from "drizzle-orm";

import { captureLinks, captures, db, filterRelevantMatches, hybridRagSearch } from "@mindspace/db";
import { SynthesizeRequestSchema } from "@mindspace/shared";

import {
  enforceRateLimit,
  isAllowedCorsOrigin,
  resolveTenantUserId,
} from "../lib/security.js";
import { computeRagCacheKey, RAG_CACHE_TTL_SECONDS, SemanticRagCache } from "../services/cache.js";
import { executeUserGmailDraft } from "../services/google-oauth.js";
import {
  detectPromptMode,
  generateEmbedding,
  isConversationalGreeting,
  isGmailDraftIntent,
  streamSynthesisWithLlm,
  synthesizeRagAnswerWithLlm,
} from "../services/llm.js";
import type { RedisGateway } from "../services/redis.js";
import { recordAbortedStream, recordCacheEvent, recordLatency } from "../telemetry.js";
import type { InMemoryCaptureEntry } from "./captures.js";

export function registerRagRoutes(
  app: FastifyInstance,
  deps: {
    redis: RedisGateway;
    memoryCaptures: InMemoryCaptureEntry[];
    rateLimitCapacity?: number;
  },
) {
  const rlCapacity = deps.rateLimitCapacity ?? 30;
  const ragCache = new SemanticRagCache(deps.redis);

  const resolveValidatedRagRequest = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ) => {
    const userId = resolveTenantUserId(request);
    if (!userId) {
      void reply.status(400).send({ error: "Invalid X-MindSpace-User UUID header" });
      return null;
    }

    const { allowed } = await enforceRateLimit({
      redis: deps.redis,
      userId,
      reply,
      capacity: rlCapacity,
    });
    if (!allowed) return null;

    const parsed = SynthesizeRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      void reply.status(400).send({ error: "Invalid RAG request", issues: parsed.error.issues });
      return null;
    }

    return { userId, data: parsed.data };
  };

  const handleRagSearchAndSynthesize = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ) => {
    const reqCtx = await resolveValidatedRagRequest(request, reply);
    if (!reqCtx) return;
    const { userId, data } = reqCtx;

    const active = data.activeCapture ?? data.activePage;

    // 1. Conversational greetings route directly to Groq LLM without database retrieval
    if (isConversationalGreeting(data.query)) {
      const chat = await synthesizeRagAnswerWithLlm({
        query: data.query,
        activePage: active,
        citations: [],
      });
      return {
        ok: true,
        mode: "conversational_llm",
        modelUsed: chat.modelUsed,
        answer: chat.answer,
        citations: [],
      };
    }

    // 1b. Gmail Draft Intent -> execute real Gmail drafts.create (never output manual copy-paste template)
    if (isGmailDraftIntent(data.query)) {
      void reply.header("X-MindSpace-Cache", "BYPASS");
      const draftResult = await executeUserGmailDraft({
        userId,
        prompt: data.query,
        activePage: active,
      });
      if (draftResult.status === "draft_created") {
        const answer = [
          `**Saved to Gmail Drafts**`,
          `- **To:** ${draftResult.to || "(blank recipient — open in Gmail to add)"}`,
          `- **Subject:** ${draftResult.subject || "MindSpace Draft"}`,
          `- **Draft ID:** \`${draftResult.draftId}\``,
          ``,
          `${draftResult.bodyPreview ?? ""}`,
        ].join("\n");
        return {
          ok: true,
          mode: "gmail_draft_created",
          modelUsed: "gmail-api-v1",
          answer,
          citations: [],
          gmailDraft: draftResult,
        };
      }
      return {
        ok: true,
        mode: `gmail_${draftResult.status}`,
        modelUsed: "gmail-oauth-gate",
        answer: `**Connect Google Account Required**\n- ${draftResult.message}`,
        citations: [],
        googleAction: draftResult,
      };
    }

    // 2. Prioritize explicit intent / promptMode against active webpage/YouTube context & additionalTabs
    const rawMode = data.intent ?? data.promptMode;
    const resolvedMode =
      rawMode && rawMode !== "chat" && rawMode !== "general"
        ? rawMode
        : detectPromptMode(data.query);
    const asksSavedMemories = /\b(saved|memories|history|earlier|previous|knowledge\s+base|past\s+captures)\b/i.test(
      data.query,
    );
    const hasAdditionalTabs = Boolean(data.additionalTabs && data.additionalTabs.length > 0);
    const cacheEligible = !active?.screenshotDataUrl && !data.bypassCache && !asksSavedMemories;
    const cacheKey = computeRagCacheKey({
      tenantId: userId,
      intent: resolvedMode,
      query: data.query,
      activeUrl: active?.url,
      contentText: active?.text,
      additionalTabs: data.additionalTabs,
    });

    if (cacheEligible) {
      const hit = await ragCache.get(cacheKey);
      if (hit) {
        void reply.header("X-MindSpace-Cache", "HIT");
        recordCacheEvent(true, Math.max(12, Math.ceil(hit.answer.length / 4)));
        return {
          ok: true,
          cached: true,
          mode: hit.mode,
          modelUsed: hit.modelUsed,
          answer: hit.answer,
          citations: hit.citations,
        };
      }
      void reply.header("X-MindSpace-Cache", "MISS");
      recordCacheEvent(false);
    } else {
      void reply.header("X-MindSpace-Cache", "MISS");
    }

    if ((active?.text?.trim() || active?.screenshotDataUrl || hasAdditionalTabs) && !asksSavedMemories) {
      const synth = await synthesizeRagAnswerWithLlm({
        query: data.query,
        promptMode: resolvedMode,
        activePage: active,
        additionalTabs: data.additionalTabs,
        citations: [],
      });
      const responseMode = active?.screenshotDataUrl
        ? "groq_vision_active_tab"
        : hasAdditionalTabs
          ? "groq_multi_tab_synthesis"
          : resolvedMode === "summarize"
            ? "llm_page_summary"
            : "groq_active_tab";
      if (cacheEligible) {
        await ragCache.set(
          cacheKey,
          {
            mode: responseMode,
            modelUsed: synth.modelUsed,
            intent: resolvedMode,
            answer: synth.answer,
            citations: [],
            cachedAt: new Date().toISOString(),
          },
          RAG_CACHE_TTL_SECONDS,
        );
      }
      return {
        ok: true,
        cached: false,
        mode: responseMode,
        modelUsed: synth.modelUsed,
        answer: synth.answer,
        citations: [],
      };
    }

    const queryEmbedding = await generateEmbedding(data.query);

    let dbQueriedSuccessfully = false;
    if (process.env["MINDSPACE_INMEMORY_ONLY"] !== "1") {
      try {
        const matches = await hybridRagSearch({
          userId,
          queryText: data.query,
          queryEmbedding,
          limit: data.limit,
        });
        dbQueriedSuccessfully = true;

        if (matches.length > 0) {
          const synth = await synthesizeRagAnswerWithLlm({
            query: data.query,
            promptMode: resolvedMode,
            activePage: active,
            citations: matches,
          });
          return {
            ok: true,
            mode: "pgvector_hybrid_rrf",
            modelUsed: synth.modelUsed,
            answer: synth.answer,
            citations: matches,
          };
        }
      } catch {
        /* Postgres optional during unit runs — deterministic keyword match over memoryCaptures */
      }
    }

    const terms = data.query
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 2);

    const userCaptures = deps.memoryCaptures.filter((c) => c.userId === userId);
    const rawLocalHits = userCaptures
      .map((cap) => {
        const hay = `${cap.title} ${cap.scrubbedText} ${cap.summaryMarkdown}`.toLowerCase();
        const hits = terms.filter((term) => hay.includes(term)).length;
        const overlapRatio = terms.length > 0 ? hits / terms.length : 0;
        return { cap, hits, overlapRatio };
      })
      .filter((row) => row.hits > 0)
      .sort((a, b) => b.hits - a.hits)
      .slice(0, data.limit)
      .map(({ cap, hits, overlapRatio }) => ({
        chunkId: `${cap.id}-0`,
        captureId: cap.id,
        captureTitle: cap.title,
        captureUrl: cap.url,
        captureDomain: cap.domain,
        screenshotDataUrl: cap.screenshotDataUrl ?? null,
        content: cap.scrubbedText.slice(0, 600),
        bm25Score: hits,
        vectorScore: Number((0.45 + overlapRatio * 0.5).toFixed(2)),
        rrfScore: Number((0.014 + overlapRatio * 0.02).toFixed(3)),
        sourceRegion: null,
      }));

    const localHits = filterRelevantMatches(rawLocalHits, {
      minBm25Score: 1,
      minVectorScore: 0.55,
      minRrfScore: 0.015,
    });

    const synth = await synthesizeRagAnswerWithLlm({
      query: data.query,
      promptMode: resolvedMode,
      activePage: active,
      citations: localHits,
    });

    if (localHits.length === 0 && dbQueriedSuccessfully) {
      return {
        ok: true,
        mode: "pgvector_hybrid_rrf",
        modelUsed: synth.modelUsed,
        answer: synth.answer,
        citations: [],
      };
    }

    return {
      ok: true,
      mode: "in_memory_fallback",
      modelUsed: synth.modelUsed,
      answer: synth.answer,
      citations: localHits,
    };
  };

  app.post("/v1/rag/search", handleRagSearchAndSynthesize);
  app.post("/v1/rag/synthesize", handleRagSearchAndSynthesize);

  app.post("/v1/rag/synthesize/stream", async (request, reply) => {
    const reqCtx = await resolveValidatedRagRequest(request, reply);
    if (!reqCtx) return;
    const { userId, data } = reqCtx;

    const active = data.activeCapture ?? data.activePage;

    if (isGmailDraftIntent(data.query)) {
      const draftResult = await executeUserGmailDraft({
        userId,
        prompt: data.query,
        activePage: active,
      });
      const answer =
        draftResult.status === "draft_created"
          ? [
              `**Saved to Gmail Drafts**`,
              `- **To:** ${draftResult.to || "(blank recipient — open in Gmail to add)"}`,
              `- **Subject:** ${draftResult.subject || "MindSpace Draft"}`,
              `- **Draft ID:** \`${draftResult.draftId}\``,
              ``,
              `${draftResult.bodyPreview ?? ""}`,
            ].join("\n")
          : `**Connect Google Account Required**\n- ${draftResult.message}`;

      reply.hijack();
      const originHeader = request.headers.origin;
      const streamHeaders: Record<string, string> = {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
        "X-MindSpace-Cache": "BYPASS",
      };
      if (originHeader && isAllowedCorsOrigin(originHeader)) {
        streamHeaders["Access-Control-Allow-Origin"] = originHeader;
        streamHeaders["Vary"] = "Origin";
      }
      reply.raw.writeHead(200, streamHeaders);
      reply.raw.write(`data: ${JSON.stringify({ token: answer })}\n\n`);
      reply.raw.write(
        `data: ${JSON.stringify({
          done: true,
          cached: false,
          modelUsed: draftResult.status === "draft_created" ? "gmail-api-v1" : "gmail-oauth-gate",
          intent: "chat",
          answer,
          ...(draftResult.status === "draft_created"
            ? { gmailDraft: draftResult }
            : { googleAction: draftResult }),
        })}\n\n`,
      );
      reply.raw.end();
      return;
    }

    const rawMode = data.intent ?? data.promptMode;
    const resolvedMode =
      rawMode && rawMode !== "chat" && rawMode !== "general"
        ? rawMode
        : detectPromptMode(data.query);
    const cacheEligible =
      !active?.screenshotDataUrl &&
      !data.bypassCache &&
      !isConversationalGreeting(data.query);
    const cacheKey = computeRagCacheKey({
      tenantId: userId,
      intent: resolvedMode,
      query: data.query,
      activeUrl: active?.url,
      contentText: active?.text,
      additionalTabs: data.additionalTabs,
    });
    const cachedHit = cacheEligible ? await ragCache.get(cacheKey) : null;

    reply.hijack();
    const originHeader = request.headers.origin;
    const streamHeaders: Record<string, string> = {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      "X-MindSpace-Cache": cachedHit ? "HIT" : "MISS",
    };
    if (originHeader && isAllowedCorsOrigin(originHeader)) {
      streamHeaders["Access-Control-Allow-Origin"] = originHeader;
      streamHeaders["Vary"] = "Origin";
    }
    reply.raw.writeHead(200, streamHeaders);

    if (cachedHit) {
      const started = performance.now();
      recordCacheEvent(true, Math.max(12, Math.ceil(cachedHit.answer.length / 4)));
      const chunks = cachedHit.answer.match(/\S+\s*/g) ?? [cachedHit.answer];
      for (const chunk of chunks) {
        if (reply.raw.writableEnded) break;
        reply.raw.write(`data: ${JSON.stringify({ token: chunk })}\n\n`);
      }
      if (!reply.raw.writableEnded) {
        reply.raw.write(
          `data: ${JSON.stringify({
            done: true,
            cached: true,
            modelUsed: cachedHit.modelUsed,
            intent: cachedHit.intent,
            answer: cachedHit.answer,
          })}\n\n`,
        );
        reply.raw.end();
      }
      recordLatency(performance.now() - started);
      return;
    }

    if (cacheEligible) {
      recordCacheEvent(false);
    }

    const abortController = new AbortController();
    const onDisconnect = () => {
      abortController.abort();
      recordAbortedStream();
    };
    request.raw.on("close", onDisconnect);

    try {
      const result = await streamSynthesisWithLlm({
        query: data.query,
        promptMode: resolvedMode,
        activePage: active,
        additionalTabs: data.additionalTabs,
        citations: [],
        signal: abortController.signal,
        onToken: (delta) => {
          if (!abortController.signal.aborted && !reply.raw.writableEnded) {
            reply.raw.write(`data: ${JSON.stringify({ token: delta })}\n\n`);
          }
        },
      });

      if (!abortController.signal.aborted && result.answer.trim() && cacheEligible) {
        await ragCache.set(
          cacheKey,
          {
            mode: "groq_stream",
            modelUsed: result.modelUsed,
            intent: result.intent,
            answer: result.answer,
            citations: [],
            cachedAt: new Date().toISOString(),
          },
          RAG_CACHE_TTL_SECONDS,
        );
      }

      if (!abortController.signal.aborted && !reply.raw.writableEnded) {
        reply.raw.write(
          `data: ${JSON.stringify({
            done: true,
            cached: false,
            modelUsed: result.modelUsed,
            intent: result.intent,
            answer: result.answer,
          })}\n\n`,
        );
      }
    } finally {
      request.raw.off("close", onDisconnect);
      if (!reply.raw.writableEnded) {
        reply.raw.end();
      }
    }
  });

  app.get("/v1/graph", async (request, reply) => {
    const userId = resolveTenantUserId(request);
    if (!userId) {
      return reply.status(400).send({ error: "Invalid X-MindSpace-User UUID header" });
    }

    if (process.env["MINDSPACE_INMEMORY_ONLY"] !== "1") {
      try {
        const nodes = await db
          .select()
          .from(captures)
          .where(eq(captures.userId, userId))
          .orderBy(desc(captures.createdAt))
          .limit(40);
        const edges = await db
          .select()
          .from(captureLinks)
          .where(eq(captureLinks.userId, userId))
          .limit(80);
        if (nodes.length > 0) {
          return { ok: true, nodes, edges };
        }
      } catch {
        /* fallback below */
      }
    }

    const nodes = deps.memoryCaptures
      .filter((c) => c.userId === userId)
      .map((c) => ({
      id: c.id,
      title: c.title,
      domain: c.domain,
      topics: c.topics,
    }));

    const edges: Array<{
      id: string;
      sourceCaptureId: string;
      targetCaptureId: string;
      sharedTopic: string;
      similarityScore: number;
    }> = [];

    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const shared = nodes[i]!.topics.find((t) => nodes[j]!.topics.includes(t));
        if (shared) {
          edges.push({
            id: `edge-${nodes[i]!.id}-${nodes[j]!.id}`,
            sourceCaptureId: nodes[i]!.id,
            targetCaptureId: nodes[j]!.id,
            sharedTopic: shared,
            similarityScore: 0.78,
          });
        }
      }
    }

    return { ok: true, nodes, edges };
  });
}

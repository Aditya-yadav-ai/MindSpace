import crypto from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { captures, db } from "@mindspace/db";
import type { SseEventFrame } from "@mindspace/shared";

import {
  enforceRateLimit,
  isSafeHttpUrl,
  isSafeImageDataUrl,
  resolveTenantUserId,
  stripNullAndControlChars,
} from "../lib/security.js";
import { streamCaptureSummary, summarizeTextNonStreaming } from "../services/llm.js";
import { scrubPii } from "../services/pii-scrubber.js";
import { computeSemanticHash, type RedisGateway } from "../services/redis.js";
import {
  recordAbortedStream,
  recordCacheEvent,
  recordLatency,
  recordRateLimitBlock,
  recordTokensGenerated,
  withSpan,
} from "../telemetry.js";
import type { CaptureQueueManager } from "../workers/capture-worker.js";

const DEFAULT_USER_ID = "00000000-0000-4000-8000-000000000001";

const CaptureStreamBody = z.object({
  url: z
    .string()
    .min(1)
    .max(4096)
    .refine(isSafeHttpUrl, "Only http:// and https:// URLs are permitted"),
  domain: z.string().max(255).optional(),
  title: z.string().min(1).max(512).transform(stripNullAndControlChars),
  captureType: z.enum(["page", "region_snip", "manual"]).default("page"),
  scrubbedText: z.string().min(1).max(120_000).transform(stripNullAndControlChars),
  redactionCount: z.number().int().min(0).default(0),
  screenshotDataUrl: z
    .string()
    .max(2_000_000)
    .refine(isSafeImageDataUrl, "Screenshot must be a valid base64 PNG/JPEG/WEBP/GIF data URL")
    .optional(),
  regionClipMeta: z
    .object({
      x: z.number(),
      y: z.number(),
      width: z.number(),
      height: z.number(),
      selector: z.string().optional(),
    })
    .optional(),
});

export type InMemoryCaptureEntry = {
  id: string;
  userId: string;
  url: string;
  domain: string;
  title: string;
  captureType: "page" | "region_snip" | "manual";
  scrubbedText: string;
  redactionCount: number;
  screenshotDataUrl?: string | undefined;
  summaryMarkdown: string;
  topics: string[];
  cacheHit: boolean;
  createdAt: string;
};

export function registerCaptureRoutes(
  app: FastifyInstance,
  deps: {
    redis: RedisGateway;
    queue: CaptureQueueManager;
    memoryCaptures: InMemoryCaptureEntry[];
    rateLimitCapacity?: number;
  },
) {
  const rlCapacity = deps.rateLimitCapacity ?? 30;

  app.post("/v1/captures/stream", async (request, reply) => {
    const started = performance.now();
    const idempotencyKey = String(request.headers["x-idempotency-key"] || "").trim();
    const userId = resolveTenantUserId(request);
    if (!userId) {
      return reply.status(400).send({ error: "Invalid X-MindSpace-User UUID header" });
    }

    if (!idempotencyKey) {
      return reply.status(400).send({
        error: "Missing required X-Idempotency-Key header",
      });
    }

    const parsed = CaptureStreamBody.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(422).send({
        error: "Invalid capture payload",
        issues: parsed.error.issues,
      });
    }

    const { allowed, rl } = await enforceRateLimit({
      redis: deps.redis,
      userId,
      reply,
      capacity: rlCapacity,
    });
    if (!allowed) return;

    const payload = parsed.data;
    const serverScrub = scrubPii(payload.scrubbedText);
    const totalRedactions = payload.redactionCount + serverScrub.redactionCount;
    const domain =
      payload.domain ||
      (() => {
        try {
          return new URL(payload.url).hostname.replace(/^www\./, "");
        } catch {
          return "web";
        }
      })();

    // Check idempotency key first (Redis -> Postgres -> Memory)
    const idemHit = await deps.redis.getIdempotentCapture(userId, idempotencyKey);
    if (idemHit) {
      recordCacheEvent(true, 120);
      reply.hijack();
      reply.raw.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Cache": "HIT",
        "X-Idempotent-Replay": "true",
        "X-RateLimit-Limit": String(rl.limit),
        "X-RateLimit-Remaining": String(rl.remaining),
        "X-RateLimit-Reset": String(rl.resetAtUnix),
      });
      const writeFrame = (frame: SseEventFrame) => {
        reply.raw.write(`data: ${JSON.stringify(frame)}\n\n`);
      };
      writeFrame({
        type: "meta",
        captureId: idemHit.captureId,
        cacheHit: true,
        modelUsed: "idempotent-replay",
        latencyMs: Math.round(performance.now() - started),
      });
      writeFrame({ type: "token", delta: idemHit.summaryMarkdown });
      writeFrame({
        type: "done",
        captureId: idemHit.captureId,
        topics: ["knowledge"],
        cached: true,
      });
      reply.raw.end();
      return;
    }

    const existingDbRow =
      process.env["MINDSPACE_INMEMORY_ONLY"] === "1"
        ? []
        : await db
            .select()
            .from(captures)
            .where(and(eq(captures.userId, userId), eq(captures.idempotencyKey, idempotencyKey)))
            .limit(1)
            .catch(() => []);

    if (existingDbRow[0]) {
      recordCacheEvent(true, 120);
      const row = existingDbRow[0];
      reply.hijack();
      reply.raw.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Cache": "HIT",
        "X-Idempotent-Replay": "true",
        "X-RateLimit-Limit": String(rl.limit),
        "X-RateLimit-Remaining": String(rl.remaining),
        "X-RateLimit-Reset": String(rl.resetAtUnix),
      });
      reply.raw.write(
        `data: ${JSON.stringify({
          type: "meta",
          captureId: row.id,
          cacheHit: true,
          modelUsed: row.modelUsed || "idempotent-replay",
        } satisfies SseEventFrame)}\n\n`,
      );
      reply.raw.write(
        `data: ${JSON.stringify({ type: "token", delta: row.summaryMarkdown || "" } satisfies SseEventFrame)}\n\n`,
      );
      reply.raw.write(
        `data: ${JSON.stringify({
          type: "done",
          captureId: row.id,
          topics: row.topics,
          cached: true,
        } satisfies SseEventFrame)}\n\n`,
      );
      reply.raw.end();
      return;
    }

    // Check Redis Semantic Cache (`X-Cache: HIT / MISS`)
    const semanticHash = computeSemanticHash(payload.url, serverScrub.scrubbedText);
    const cached = await deps.redis.getCachedSummary(semanticHash);
    const captureId = crypto.randomUUID();

    // Wire clean client abort signal (`req.raw.on('close', ...)` + `reply.raw.on('close', ...)`)
    const abortController = new AbortController();
    let streamFinished = false;
    const handleClientClose = () => {
      if (!streamFinished && !abortController.signal.aborted) {
        abortController.abort();
        recordAbortedStream();
      }
    };
    request.raw.on("close", handleClientClose);
    request.raw.on("aborted", handleClientClose);
    reply.raw.on("close", () => {
      if (!streamFinished && !reply.raw.writableEnded) {
        handleClientClose();
      }
    });

    reply.hijack();
    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Cache": cached ? "HIT" : "MISS",
      "X-RateLimit-Limit": String(rl.limit),
      "X-RateLimit-Remaining": String(rl.remaining),
      "X-RateLimit-Reset": String(rl.resetAtUnix),
    });

    const writeSse = (frame: SseEventFrame) => {
      if (abortController.signal.aborted || reply.raw.destroyed || reply.raw.writableEnded) {
        return;
      }
      reply.raw.write(`data: ${JSON.stringify(frame)}\n\n`);
    };

    try {
      if (cached) {
        recordCacheEvent(true, cached.estimatedTokens);
        const latencyMs = Number((performance.now() - started).toFixed(2));
        recordLatency(latencyMs);

        writeSse({
          type: "meta",
          captureId,
          cacheHit: true,
          modelUsed: cached.modelUsed,
          latencyMs,
        });
        writeSse({ type: "token", delta: cached.summaryMarkdown });
        for (const proposal of cached.proposals) {
          writeSse({ type: "proposal", proposal });
        }
        writeSse({
          type: "done",
          captureId,
          topics: cached.topics,
          cached: true,
        });

        await deps.redis.setIdempotentCapture(userId, idempotencyKey, {
          captureId,
          summaryMarkdown: cached.summaryMarkdown,
        });
        deps.memoryCaptures.unshift({
          id: captureId,
          userId,
          url: payload.url,
          domain,
          title: payload.title,
          captureType: payload.captureType,
          scrubbedText: serverScrub.scrubbedText,
          redactionCount: totalRedactions,
          screenshotDataUrl: payload.screenshotDataUrl,
          summaryMarkdown: cached.summaryMarkdown,
          topics: cached.topics,
          cacheHit: true,
          createdAt: new Date().toISOString(),
        });
        await deps.queue.enqueueSlowPath({
          captureId,
          userId,
          title: payload.title,
          scrubbedText: serverScrub.scrubbedText,
          proposals: cached.proposals,
        });
        streamFinished = true;
        reply.raw.end();
        return;
      }

      recordCacheEvent(false);

      await withSpan(
        "captures.fast_path_stream",
        {
          "mindspace.user_id": userId,
          "mindspace.capture_type": payload.captureType,
          "mindspace.cache_hit": false,
        },
        async () => {
          writeSse({
            type: "meta",
            captureId,
            cacheHit: false,
            modelUsed: payload.screenshotDataUrl ? "vision-fast-path" : "text-fast-path",
          });

          const result = await streamCaptureSummary({
            title: payload.title,
            scrubbedText: serverScrub.scrubbedText,
            screenshotDataUrl: payload.screenshotDataUrl,
            signal: abortController.signal,
            onToken: (delta) => writeSse({ type: "token", delta }),
          });

          if (result.aborted || abortController.signal.aborted) {
            return;
          }

          recordTokensGenerated(result.tokensGenerated);
          const latencyMs = Number((performance.now() - started).toFixed(2));
          recordLatency(latencyMs);

          for (const proposal of result.proposals) {
            writeSse({ type: "proposal", proposal });
          }

          await deps.redis.setCachedSummary(semanticHash, {
            captureId,
            summaryMarkdown: result.summaryMarkdown,
            topics: result.topics,
            modelUsed: result.modelUsed,
            proposals: result.proposals,
            estimatedTokens: result.tokensGenerated,
            cachedAt: new Date().toISOString(),
          });

          await deps.redis.setIdempotentCapture(userId, idempotencyKey, {
            captureId,
            summaryMarkdown: result.summaryMarkdown,
          });

          if (process.env["MINDSPACE_INMEMORY_ONLY"] !== "1") {
            await db
              .insert(captures)
              .values({
                id: captureId,
                userId,
                idempotencyKey,
                normalizedUrlHash: semanticHash,
                url: payload.url,
                domain,
                title: payload.title,
                captureType: payload.captureType,
                scrubbedText: serverScrub.scrubbedText,
                redactionCount: totalRedactions,
                screenshotDataUrl: payload.screenshotDataUrl ?? null,
                regionClipMeta: payload.regionClipMeta ?? null,
                summaryMarkdown: result.summaryMarkdown,
                topics: result.topics,
                status: "queued",
                cacheHit: false,
                modelUsed: result.modelUsed,
                latencyMs: Math.round(latencyMs),
              })
              .catch(() => {});
          }

          deps.memoryCaptures.unshift({
            id: captureId,
            userId,
            url: payload.url,
            domain,
            title: payload.title,
            captureType: payload.captureType,
            scrubbedText: serverScrub.scrubbedText,
            redactionCount: totalRedactions,
            screenshotDataUrl: payload.screenshotDataUrl,
            summaryMarkdown: result.summaryMarkdown,
            topics: result.topics,
            cacheHit: false,
            createdAt: new Date().toISOString(),
          });

          await deps.queue.enqueueSlowPath({
            captureId,
            userId,
            title: payload.title,
            scrubbedText: serverScrub.scrubbedText,
            proposals: result.proposals,
          });

          writeSse({
            type: "done",
            captureId,
            topics: result.topics,
            cached: false,
          });
        },
      );

      streamFinished = true;
      if (!reply.raw.writableEnded && !reply.raw.destroyed) {
        reply.raw.end();
      }
    } catch (err) {
      if (!abortController.signal.aborted && !reply.raw.destroyed) {
        writeSse({
          type: "error",
          message: err instanceof Error ? err.message : "Streaming capture failed",
          retryable: true,
        });
      }
      streamFinished = true;
      if (!reply.raw.writableEnded && !reply.raw.destroyed) {
        reply.raw.end();
      }
    } finally {
      request.raw.off("close", handleClientClose);
      request.raw.off("aborted", handleClientClose);
    }
  });

  const SummarizeBody = z.object({
    title: z.string().min(1).max(512).default("Captured Page").transform(stripNullAndControlChars),
    text: z.string().min(1).max(120_000).transform(stripNullAndControlChars),
    screenshotDataUrl: z
      .string()
      .max(2_000_000)
      .refine(isSafeImageDataUrl, "Screenshot must be a valid base64 PNG/JPEG/WEBP/GIF data URL")
      .optional(),
  });

  app.post("/v1/summarize", async (request, reply) => {
    const userId = resolveTenantUserId(request);
    if (!userId) {
      return reply.status(400).send({ error: "Invalid X-MindSpace-User UUID header" });
    }

    const { allowed, rl } = await enforceRateLimit({
      redis: deps.redis,
      userId,
      reply,
      capacity: rlCapacity,
    });
    if (!allowed) return;

    const parsed = SummarizeBody.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(422).send({
        error: "Invalid summarize payload",
        issues: parsed.error.issues,
      });
    }

    const scrubbed = scrubPii(parsed.data.text);
    const result = await summarizeTextNonStreaming({
      title: parsed.data.title,
      scrubbedText: scrubbed.scrubbedText,
      screenshotDataUrl: parsed.data.screenshotDataUrl,
    });

    return {
      ok: true,
      summaryMarkdown: result.summaryMarkdown,
      topics: result.topics,
      proposals: result.proposals,
      modelUsed: result.modelUsed,
      redactionCount: scrubbed.redactionCount,
    };
  });

  app.get("/v1/captures", async (request, reply) => {
    const userId = resolveTenantUserId(request);
    if (!userId) {
      return reply.status(400).send({ error: "Invalid X-MindSpace-User UUID header" });
    }
    const dbRows =
      process.env["MINDSPACE_INMEMORY_ONLY"] === "1"
        ? null
        : await db
            .select()
            .from(captures)
            .where(eq(captures.userId, userId))
            .orderBy(desc(captures.createdAt))
            .limit(30)
            .catch(() => null);

    if (dbRows && dbRows.length > 0) {
      return { ok: true, captures: dbRows };
    }
    return {
      ok: true,
      captures: deps.memoryCaptures.filter((c) => c.userId === userId).slice(0, 30),
    };
  });
}

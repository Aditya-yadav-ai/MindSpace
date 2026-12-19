import cors from "@fastify/cors";
import Fastify, { type FastifyInstance } from "fastify";

import { checkDatabaseHealth } from "@mindspace/db";

import { isAllowedCorsOrigin, resolveTenantUserId } from "./lib/security.js";
import { registerAgentRoutes } from "./routes/agent.js";
import { registerCalendarRoutes, type InMemoryCalendarEvent } from "./routes/calendar.js";
import { registerCaptureRoutes, type InMemoryCaptureEntry } from "./routes/captures.js";
import { registerGoogleRoutes } from "./routes/google.js";
import { registerRagRoutes } from "./routes/rag.js";
import { scrubPii } from "./services/pii-scrubber.js";
import { RedisGateway } from "./services/redis.js";
import { getMetricsSnapshot, initTelemetry, shutdownTelemetry } from "./telemetry.js";
import { CaptureQueueManager } from "./workers/capture-worker.js";

export type AppContext = {
  app: FastifyInstance;
  redis: RedisGateway;
  queue: CaptureQueueManager;
};

export async function buildApiServer(opts?: {
  redisUrl?: string;
  enableWorker?: boolean;
  rateLimitCapacity?: number;
}): Promise<AppContext> {
  const telemetry = initTelemetry();
  const app = Fastify({ logger: false, bodyLimit: 2 * 1024 * 1024 });

  app.setErrorHandler((err, _request, reply) => {
    const statusCode =
      err && typeof err === "object" && "statusCode" in err && typeof err.statusCode === "number"
        ? err.statusCode
        : 500;
    const message =
      statusCode < 500 && err instanceof Error
        ? err.message
        : "Internal server error";
    void reply.status(statusCode).send({ error: message });
  });

  await app.register(cors, {
    origin: (origin, cb) => {
      cb(null, isAllowedCorsOrigin(origin));
    },
    methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Idempotency-Key", "X-MindSpace-User"],
    exposedHeaders: [
      "X-Cache",
      "X-MindSpace-Cache",
      "X-RateLimit-Limit",
      "X-RateLimit-Remaining",
      "X-RateLimit-Reset",
    ],
  });

  const redisUrl = opts?.redisUrl ?? process.env["REDIS_URL"];
  const redis = new RedisGateway(redisUrl);
  await redis.init();

  const queue = new CaptureQueueManager(redisUrl);
  await queue.init(opts?.enableWorker ?? true);

  const memoryCaptures: InMemoryCaptureEntry[] = [];
  const memoryEvents: InMemoryCalendarEvent[] = [];

  app.get("/health", async () => {
    const dbHealth = await checkDatabaseHealth();
    return {
      ok: true,
      service: "mindspace-api",
      redisConnected: redis.isRedisConnected(),
      postgresConnected: dbHealth.ok,
      pgvectorEnabled: dbHealth.pgvector,
      telemetryEnabled: telemetry.enabled,
    };
  });

  app.get("/metrics", async () => ({
    ok: true,
    ...getMetricsSnapshot(),
  }));

  app.get("/v1/metrics", async (request, reply) => {
    if (!isAllowedCorsOrigin(request.headers.origin)) {
      return reply.status(403).send({ error: "Origin not permitted for observability metrics" });
    }
    const userId = resolveTenantUserId(request);
    if (!userId) {
      return reply.status(400).send({ error: "Invalid X-MindSpace-User UUID header" });
    }
    return {
      ok: true,
      ...getMetricsSnapshot(),
    };
  });

  app.post("/v1/scrub", async (request) => {
    const body = (request.body as { text?: string } | undefined) ?? {};
    return scrubPii(String(body.text || ""));
  });

  registerCaptureRoutes(app, {
    redis,
    queue,
    memoryCaptures,
    ...(opts?.rateLimitCapacity !== undefined
      ? { rateLimitCapacity: opts.rateLimitCapacity }
      : {}),
  });
  registerRagRoutes(app, {
    redis,
    memoryCaptures,
    ...(opts?.rateLimitCapacity !== undefined
      ? { rateLimitCapacity: opts.rateLimitCapacity }
      : {}),
  });
  registerCalendarRoutes(app, { memoryEvents });
  registerAgentRoutes(app, {
    redis,
    ...(opts?.rateLimitCapacity !== undefined
      ? { rateLimitCapacity: opts.rateLimitCapacity }
      : {}),
  });
  registerGoogleRoutes(app, {
    redis,
    ...(opts?.rateLimitCapacity !== undefined
      ? { rateLimitCapacity: opts.rateLimitCapacity }
      : {}),
  });

  app.addHook("onClose", async () => {
    await queue.close();
    await redis.close();
    await shutdownTelemetry();
  });

  return { app, redis, queue };
}

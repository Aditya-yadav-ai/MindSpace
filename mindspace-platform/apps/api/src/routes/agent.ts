import type { FastifyInstance } from "fastify";

import { AgentPlanRequestSchema } from "@mindspace/shared";

import {
  enforceRateLimit,
  isAllowedCorsOrigin,
  resolveTenantUserId,
} from "../lib/security.js";
import { planBrowserAgentTask } from "../services/agent-planner.js";
import { appendAuditEntry, readAuditEntries } from "../services/audit-log.js";
import type { RedisGateway } from "../services/redis.js";

export function registerAgentRoutes(
  app: FastifyInstance,
  deps: { redis: RedisGateway; rateLimitCapacity?: number },
) {
  const rlCapacity = deps.rateLimitCapacity ?? 30;

  app.get("/v1/agent/audit", async (request, reply) => {
    if (!isAllowedCorsOrigin(request.headers.origin)) {
      return reply.status(403).send({ error: "Origin not permitted" });
    }
    const userId = resolveTenantUserId(request);
    if (!userId) {
      return reply.status(400).send({ error: "Invalid X-MindSpace-User UUID header" });
    }
    return {
      ok: true,
      entries: readAuditEntries(40),
    };
  });

  app.post("/v1/agent/plan", async (request, reply) => {
    if (!isAllowedCorsOrigin(request.headers.origin)) {
      return reply.status(403).send({ error: "Origin not permitted" });
    }

    const userId = resolveTenantUserId(request);
    if (!userId) {
      return reply.status(400).send({ error: "Invalid X-MindSpace-User UUID header" });
    }

    const { allowed } = await enforceRateLimit({
      redis: deps.redis,
      userId,
      reply,
      capacity: rlCapacity,
    });
    if (!allowed) {
      return;
    }

    const parsed = AgentPlanRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: "Validation failed",
        issues: parsed.error.flatten(),
      });
    }

    const plan = await planBrowserAgentTask(parsed.data);
    appendAuditEntry({
      event: "browser_agent_planned",
      actor: "browser-planner",
      status: "completed",
      detail: `Planned ${plan.steps.length} steps for "${plan.goal.slice(0, 90)}"`,
    });
    return plan;
  });
}

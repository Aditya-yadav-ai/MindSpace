import type { FastifyInstance } from "fastify";

import { GmailDraftRequestSchema } from "@mindspace/shared";

import {
  enforceRateLimit,
  isAllowedCorsOrigin,
  resolveTenantUserId,
} from "../lib/security.js";
import {
  createGoogleAuthorizationUrl,
  disconnectGoogleAccount,
  executeUserGmailDraft,
  getGoogleAuthStatus,
  handleGoogleOAuthCallback,
} from "../services/google-oauth.js";
import type { RedisGateway } from "../services/redis.js";

export function registerGoogleRoutes(
  app: FastifyInstance,
  deps: { redis: RedisGateway; rateLimitCapacity?: number },
) {
  const rlCapacity = deps.rateLimitCapacity ?? 30;

  app.get("/v1/google/status", async (request, reply) => {
    if (!isAllowedCorsOrigin(request.headers.origin)) {
      return reply.status(403).send({ error: "Origin not permitted" });
    }
    const userId = resolveTenantUserId(request);
    if (!userId) {
      return reply.status(400).send({ error: "Invalid X-MindSpace-User UUID header" });
    }
    return getGoogleAuthStatus(userId);
  });

  app.get("/v1/google/oauth/start", async (request, reply) => {
    if (!isAllowedCorsOrigin(request.headers.origin)) {
      return reply.status(403).send({ error: "Origin not permitted" });
    }
    const userId = resolveTenantUserId(request);
    if (!userId) {
      return reply.status(400).send({ error: "Invalid X-MindSpace-User UUID header" });
    }
    const res = createGoogleAuthorizationUrl(userId);
    if (!res.ok) {
      return reply.status(400).send({ ok: false, error: res.error });
    }
    return { ok: true, authUrl: res.authUrl };
  });

  app.get("/v1/google/oauth/callback", async (request, reply) => {
    const query = (request.query ?? {}) as { code?: string; state?: string; error?: string };
    if (query.error) {
      return reply
        .type("text/html; charset=utf-8")
        .status(400)
        .send(`<html><body style="font-family:sans-serif;padding:32px;"><h2>Google Sign-In Cancelled</h2><p>${String(query.error).replace(/[<>&]/g, "")}</p></body></html>`);
    }
    if (!query.code || !query.state) {
      return reply.status(400).send({ error: "Missing code or state parameter" });
    }

    const result = await handleGoogleOAuthCallback({
      code: query.code,
      state: query.state,
    });
    if (!result.ok) {
      return reply
        .type("text/html; charset=utf-8")
        .status(400)
        .send(`<html><body style="font-family:sans-serif;padding:32px;"><h2>Google Connection Failed</h2><p>${result.error.replace(/[<>&]/g, "")}</p></body></html>`);
    }

    return reply
      .type("text/html; charset=utf-8")
      .send(`<html><body style="font-family:sans-serif;padding:32px;background:#090d16;color:#f8fafc;"><h2>Google Connected to MindSpace</h2><p>Signed in as <strong>${result.email.replace(/[<>&]/g, "")}</strong> with Gmail Drafts enabled. You can close this tab and return to MindSpace.</p></body></html>`);
  });

  app.post("/v1/google/gmail/draft", async (request, reply) => {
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
    if (!allowed) return;

    const parsed = GmailDraftRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: "Validation failed", issues: parsed.error.flatten() });
    }

    return executeUserGmailDraft({
      userId,
      to: parsed.data.to,
      subject: parsed.data.subject,
      body: parsed.data.body,
      prompt: parsed.data.prompt,
      activePage: parsed.data.activeCapture,
    });
  });

  app.post("/v1/google/disconnect", async (request, reply) => {
    if (!isAllowedCorsOrigin(request.headers.origin)) {
      return reply.status(403).send({ error: "Origin not permitted" });
    }
    const userId = resolveTenantUserId(request);
    if (!userId) {
      return reply.status(400).send({ error: "Invalid X-MindSpace-User UUID header" });
    }
    disconnectGoogleAccount(userId);
    return { ok: true };
  });
}

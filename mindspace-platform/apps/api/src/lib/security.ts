import type { FastifyReply, FastifyRequest } from "fastify";

import { recordRateLimitBlock } from "../telemetry.js";
import type { RedisGateway } from "../services/redis.js";

export const DEFAULT_USER_ID = "00000000-0000-4000-8000-000000000001";
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Resolves and strictly validates the tenant UUID from `X-MindSpace-User`.
 * Returns `null` if an attacker passes a malformed non-UUID header so routes return HTTP 400.
 */
export function resolveTenantUserId(request: FastifyRequest): string | null {
  const raw = request.headers["x-mindspace-user"];
  if (raw === undefined || raw === "") return DEFAULT_USER_ID;
  const trimmed = String(raw).trim();
  if (!UUID_REGEX.test(trimmed)) return null;
  return trimmed.toLowerCase();
}

/**
 * Strictly permits http: and https: URLs so stored `javascript:` or `data:` XSS URLs are rejected.
 */
export function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

/** Validates image data URLs cleanly so XSS HTML/script data URIs cannot sneak into vision prompts. */
export function isSafeImageDataUrl(rawUrl: string): boolean {
  return /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(rawUrl.trim());
}

/** Strips UTF-8 null bytes and non-printable control characters safely. */
export function stripNullAndControlChars(input: string): string {
  // eslint-disable-next-line no-control-regex
  return input.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
}

/**
 * Shared Redis Token Bucket enforcement with standardized X-RateLimit-* response headers.
 */
export async function enforceRateLimit(params: {
  redis: RedisGateway;
  userId: string;
  reply: FastifyReply;
  capacity: number;
  refillPerSec?: number;
}): Promise<{ allowed: boolean; rl: { limit: number; remaining: number; resetAtUnix: number } }> {
  const rl = await params.redis.consumeTokenBucket(
    params.userId,
    params.capacity,
    params.refillPerSec ?? 0.5,
  );
  params.reply.header("X-RateLimit-Limit", String(rl.limit));
  params.reply.header("X-RateLimit-Remaining", String(rl.remaining));
  params.reply.header("X-RateLimit-Reset", String(rl.resetAtUnix));

  if (!rl.allowed) {
    recordRateLimitBlock();
    void params.reply.status(429).send({
      error: "Rate limit exceeded. Request can be retried shortly.",
      retryAfterUnix: rl.resetAtUnix,
    });
    return { allowed: false, rl };
  }

  return { allowed: true, rl };
}

/** Allows only localhost/127.0.0.1, chrome-extension://, and configured ALLOWED_ORIGINS. */
export function isAllowedCorsOrigin(origin?: string): boolean {
  if (!origin) return true;
  const extra = (process.env["ALLOWED_ORIGINS"] || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (extra.includes(origin)) return true;

  if (origin.startsWith("chrome-extension://")) return true;

  try {
    const parsed = new URL(origin);
    if (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

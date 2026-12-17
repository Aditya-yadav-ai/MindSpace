import crypto from "node:crypto";
import { Redis } from "ioredis";

import type { DetectedTaskProposal } from "@mindspace/shared";

export type RateLimitResult = {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtUnix: number;
};

export type CachedSummaryEntry = {
  captureId: string;
  summaryMarkdown: string;
  topics: string[];
  modelUsed: string;
  proposals: DetectedTaskProposal[];
  estimatedTokens: number;
  cachedAt: string;
};

const TRACKING_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "fbclid",
  "gclid",
  "ref",
]);

/** Normalizes URLs by removing hashes and analytics tracking parameters so cache hits maximize. */
export function normalizeUrlForCache(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    parsed.hash = "";
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (TRACKING_PARAMS.has(key.toLowerCase()) || key.toLowerCase().startsWith("utm_")) {
        parsed.searchParams.delete(key);
      }
    }
    parsed.searchParams.sort();
    return parsed.toString().toLowerCase();
  } catch {
    return trimmed.toLowerCase();
  }
}

export function computeSemanticHash(url: string, scrubbedText: string): string {
  const normUrl = normalizeUrlForCache(url);
  const normText = scrubbedText.replace(/\s+/g, " ").trim().slice(0, 12_000).toLowerCase();
  return crypto.createHash("sha256").update(`${normUrl}\n${normText}`).digest("hex");
}

const TOKEN_BUCKET_LUA = `
local key = KEYS[1]
local capacity = tonumber(ARGV[1])
local refill_per_sec = tonumber(ARGV[2])
local now_sec = tonumber(ARGV[3])
local requested = tonumber(ARGV[4])

local data = redis.call("HMGET", key, "tokens", "last_refill")
local tokens = tonumber(data[1])
local last_refill = tonumber(data[2])

if tokens == nil or last_refill == nil then
  tokens = capacity
  last_refill = now_sec
else
  local elapsed = math.max(0, now_sec - last_refill)
  tokens = math.min(capacity, tokens + (elapsed * refill_per_sec))
  last_refill = now_sec
end

local allowed = 0
if tokens >= requested then
  tokens = tokens - requested
  allowed = 1
end

redis.call("HMSET", key, "tokens", tostring(tokens), "last_refill", tostring(last_refill))
redis.call("EXPIRE", key, math.ceil(capacity / math.max(refill_per_sec, 0.01)) + 60)
return { allowed, math.floor(tokens), math.ceil(now_sec + ((capacity - tokens) / math.max(refill_per_sec, 0.01))) }
`;

export class RedisGateway {
  private client: Redis | null = null;
  private redisHealthy = false;
  private memoryBuckets = new Map<string, { tokens: number; lastRefillSec: number }>();
  private memoryCache = new Map<string, { expiresAt: number; entry: CachedSummaryEntry }>();
  private memoryIdempotency = new Map<string, { captureId: string; summaryMarkdown: string }>();

  constructor(private readonly redisUrl?: string) {}

  async init(): Promise<boolean> {
    if (process.env["MINDSPACE_INMEMORY_ONLY"] === "1" || !this.redisUrl) {
      this.redisHealthy = false;
      return false;
    }

    try {
      const parsed = new URL(this.redisUrl);
      const isTls = parsed.protocol === "rediss:";
      const client = new Redis(this.redisUrl, {
        lazyConnect: true,
        connectTimeout: 5_000,
        maxRetriesPerRequest: 1,
        enableReadyCheck: true,
        ...(isTls ? { tls: { servername: parsed.hostname } } : {}),
        retryStrategy: () => null,
      });
      client.on("error", () => {
        this.redisHealthy = false;
      });
      await client.connect();
      await client.ping();
      this.client = client;
      this.redisHealthy = true;
      return true;
    } catch {
      this.redisHealthy = false;
      return false;
    }
  }

  isRedisConnected(): boolean {
    return this.redisHealthy && this.client !== null;
  }

  getRawClient(): Redis | null {
    return this.isRedisConnected() ? this.client : null;
  }

  /** Atomic Redis Token Bucket limiter (with exact in-process fallback when Redis is offline). */
  async consumeTokenBucket(
    userId: string,
    capacity = 30,
    refillPerSec = 0.5,
  ): Promise<RateLimitResult> {
    const key = `mindspace:rl:${userId}`;
    const nowSec = Date.now() / 1000;

    if (this.redisHealthy && this.client) {
      try {
        const res = (await this.client.eval(
          TOKEN_BUCKET_LUA,
          1,
          key,
          String(capacity),
          String(refillPerSec),
          String(nowSec),
          "1",
        )) as [number, number, number];
        return {
          allowed: res[0] === 1,
          limit: capacity,
          remaining: Math.max(0, Number(res[1] ?? 0)),
          resetAtUnix: Number(res[2] ?? Math.ceil(nowSec + 60)),
        };
      } catch {
        this.redisHealthy = false;
      }
    }

    const curr = this.memoryBuckets.get(key) ?? { tokens: capacity, lastRefillSec: nowSec };
    const elapsed = Math.max(0, nowSec - curr.lastRefillSec);
    let tokens = Math.min(capacity, curr.tokens + elapsed * refillPerSec);
    let allowed = false;
    if (tokens >= 1) {
      tokens -= 1;
      allowed = true;
    }
    this.memoryBuckets.set(key, { tokens, lastRefillSec: nowSec });
    return {
      allowed,
      limit: capacity,
      remaining: Math.floor(tokens),
      resetAtUnix: Math.ceil(nowSec + (capacity - tokens) / Math.max(refillPerSec, 0.01)),
    };
  }

  async getCachedSummary(hash: string): Promise<CachedSummaryEntry | null> {
    const key = `mindspace:cache:summary:${hash}`;
    if (this.redisHealthy && this.client) {
      try {
        const raw = await this.client.get(key);
        if (!raw) return null;
        return JSON.parse(raw) as CachedSummaryEntry;
      } catch {
        this.redisHealthy = false;
      }
    }

    const mem = this.memoryCache.get(key);
    if (!mem) return null;
    if (mem.expiresAt < Date.now()) {
      this.memoryCache.delete(key);
      return null;
    }
    return mem.entry;
  }

  async setCachedSummary(
    hash: string,
    entry: CachedSummaryEntry,
    ttlSeconds = 3600,
  ): Promise<void> {
    const key = `mindspace:cache:summary:${hash}`;
    if (this.redisHealthy && this.client) {
      try {
        await this.client.set(key, JSON.stringify(entry), "EX", ttlSeconds);
        return;
      } catch {
        this.redisHealthy = false;
      }
    }

    this.memoryCache.set(key, {
      expiresAt: Date.now() + ttlSeconds * 1000,
      entry,
    });
  }

  async getIdempotentCapture(
    userId: string,
    idempotencyKey: string,
  ): Promise<{ captureId: string; summaryMarkdown: string } | null> {
    const key = `mindspace:idem:${userId}:${idempotencyKey}`;
    if (this.redisHealthy && this.client) {
      try {
        const raw = await this.client.get(key);
        if (raw) return JSON.parse(raw) as { captureId: string; summaryMarkdown: string };
      } catch {
        this.redisHealthy = false;
      }
    }
    return this.memoryIdempotency.get(key) ?? null;
  }

  async setIdempotentCapture(
    userId: string,
    idempotencyKey: string,
    record: { captureId: string; summaryMarkdown: string },
    ttlSeconds = 86_400,
  ): Promise<void> {
    const key = `mindspace:idem:${userId}:${idempotencyKey}`;
    if (this.redisHealthy && this.client) {
      try {
        await this.client.set(key, JSON.stringify(record), "EX", ttlSeconds);
        return;
      } catch {
        this.redisHealthy = false;
      }
    }
    this.memoryIdempotency.set(key, record);
  }

  async close(): Promise<void> {
    if (this.client) {
      await this.client.quit().catch(() => {});
      this.client = null;
      this.redisHealthy = false;
    }
  }
}

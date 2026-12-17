import crypto from "node:crypto";

import type { AdditionalTabContext } from "@mindspace/shared";

import { normalizeUrlForCache, type RedisGateway } from "./redis.js";

export interface CachedRagEntry {
  mode: string;
  modelUsed: string;
  intent: string;
  answer: string;
  citations: Array<{
    chunkId: string;
    captureId: string;
    captureTitle: string;
    captureUrl: string;
    captureDomain: string;
    screenshotDataUrl: string | null;
    content: string;
    bm25Score: number;
    vectorScore: number;
    rrfScore: number;
    sourceRegion: string | null;
  }>;
  cachedAt: string;
}

export const RAG_CACHE_TTL_SECONDS = 900; // 15 minutes

export function computeRagCacheKey(params: {
  tenantId: string;
  intent: string;
  query: string;
  activeUrl?: string | undefined;
  contentText?: string | undefined;
  additionalTabs?: AdditionalTabContext[] | undefined;
}): string {
  const normQuery = params.query.replace(/\s+/g, " ").trim().toLowerCase();
  const normUrl = normalizeUrlForCache(params.activeUrl || "");
  const normContent = (params.contentText || "").replace(/\s+/g, " ").trim().slice(0, 12_000).toLowerCase();
  const contentHash = crypto.createHash("sha256").update(normContent).digest("hex");
  const sortedTabUrls = (params.additionalTabs ?? [])
    .map((t) => normalizeUrlForCache(t.url))
    .sort()
    .join(",");

  const rawComposite = `${normQuery}|${normUrl}|${contentHash}|${sortedTabUrls}`;
  const digest = crypto.createHash("sha256").update(rawComposite).digest("hex");
  return `mindspace:rag:v2:${params.tenantId}:${params.intent}:${digest}`;
}

export class SemanticRagCache {
  private memoryLru = new Map<string, { expiresAt: number; entry: CachedRagEntry }>();

  constructor(
    private readonly redis: RedisGateway,
    private readonly maxMemoryEntries = 250,
  ) {}

  async get(key: string): Promise<CachedRagEntry | null> {
    const rawClient = this.redis.getRawClient();
    if (rawClient) {
      try {
        const raw = await rawClient.get(key);
        if (raw) {
          return JSON.parse(raw) as CachedRagEntry;
        }
      } catch {
        /* fallback cleanly to in-memory LRU */
      }
    }

    const mem = this.memoryLru.get(key);
    if (!mem) return null;
    if (mem.expiresAt < Date.now()) {
      this.memoryLru.delete(key);
      return null;
    }
    // Refresh LRU order on read
    this.memoryLru.delete(key);
    this.memoryLru.set(key, mem);
    return mem.entry;
  }

  async set(
    key: string,
    entry: CachedRagEntry,
    ttlSeconds = RAG_CACHE_TTL_SECONDS,
  ): Promise<void> {
    if (this.memoryLru.has(key)) {
      this.memoryLru.delete(key);
    } else if (this.memoryLru.size >= this.maxMemoryEntries) {
      const oldestKey = this.memoryLru.keys().next().value;
      if (oldestKey !== undefined) {
        this.memoryLru.delete(oldestKey);
      }
    }
    this.memoryLru.set(key, {
      expiresAt: Date.now() + ttlSeconds * 1000,
      entry,
    });

    const rawClient = this.redis.getRawClient();
    if (rawClient) {
      try {
        await rawClient.set(key, JSON.stringify(entry), "EX", ttlSeconds);
      } catch {
        /* in-memory LRU already saved */
      }
    }
  }
}

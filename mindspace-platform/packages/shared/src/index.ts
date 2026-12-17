/**
 * Shared TypeScript contracts across @mindspace/extension, @mindspace/api, and @mindspace/web.
 */

export * from "./contracts.js";

export type CaptureKind = "page" | "region_snip" | "manual";

export interface CapturePayload {
  idempotencyKey: string;
  url: string;
  domain: string;
  title: string;
  captureType: CaptureKind;
  scrubbedText: string;
  redactionCount: number;
  screenshotDataUrl?: string | undefined;
  regionClipMeta?: {
    x: number;
    y: number;
    width: number;
    height: number;
    selector?: string;
  } | undefined;
}

export interface DetectedTaskProposal {
  id: string;
  title: string;
  description?: string | undefined;
  startAtIso: string;
  endAtIso: string;
  priority: "low" | "medium" | "high";
  status: "pending_approval" | "scheduled" | "dismissed";
}

export type SseEventFrame =
  | { type: "meta"; captureId: string; cacheHit: boolean; modelUsed: string; latencyMs?: number }
  | { type: "token"; delta: string }
  | { type: "proposal"; proposal: DetectedTaskProposal }
  | { type: "done"; captureId: string; topics: string[]; cached: boolean }
  | { type: "error"; message: string; retryable: boolean };

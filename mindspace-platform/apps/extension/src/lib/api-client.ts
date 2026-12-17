import {
  HealthResponseSchema,
  type AdditionalTabContext,
  type AgentPlanRequest,
  type AgentPlanResponse,
  type CapturePayload,
  type SmartChipIntent,
  type SseEventFrame,
} from "@mindspace/shared";

import type { ApiProxyResponse } from "../background/api-proxy.js";
import type { BrowserTabSummary } from "../background/tab-utils.js";
import { enqueueOfflineCapture, flushOfflineCaptures, type OfflineCaptureRecord } from "./offline-queue.js";

export const DEFAULT_API_BASE = "http://127.0.0.1:3001";

export async function getConfiguredApiBase(): Promise<string> {
  if (typeof chrome !== "undefined" && chrome.storage?.local?.get) {
    try {
      const stored = await chrome.storage.local.get({ apiBaseUrl: DEFAULT_API_BASE });
      return String(stored["apiBaseUrl"] || DEFAULT_API_BASE).replace(/\/+$/, "");
    } catch {
      /* fallback */
    }
  }
  return DEFAULT_API_BASE;
}

/**
 * Shared SSE line block parser used by both /v1/captures/stream and /v1/rag/synthesize/stream.
 */
function parseSseDataBlocks(bodyText: string): Array<Record<string, unknown>> {
  const frames: Array<Record<string, unknown>> = [];
  for (const block of bodyText.split("\n\n")) {
    const line = block.split("\n").find((l) => l.startsWith("data:"));
    if (!line) continue;
    try {
      const parsed = JSON.parse(line.slice(5).trim()) as Record<string, unknown>;
      frames.push(parsed);
    } catch {
      /* ignore malformed frame */
    }
  }
  return frames;
}

/**
 * Routes HTTP calls through the MV3 Background Service Worker when inside Chrome
 * so HTTPS pages (like youtube.com) bypass Private Network Access / CORS preflight blocks.
 */
async function proxyFetch(
  path: string,
  init?: {
    method?: "GET" | "POST" | "PATCH" | "DELETE";
    headers?: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
  },
): Promise<ApiProxyResponse> {
  if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
    return await new Promise<ApiProxyResponse>((resolve) => {
      let settled = false;
      const onAbort = () => {
        if (!settled) {
          settled = true;
          resolve({ ok: false, status: 0, headers: {}, bodyText: "", error: "Aborted" });
        }
      };
      init?.signal?.addEventListener("abort", onAbort, { once: true });

      try {
        chrome.runtime.sendMessage(
          {
            type: "MINDSPACE_API_PROXY",
            path,
            method: init?.method ?? "GET",
            headers: init?.headers ?? {},
            body: init?.body,
          },
          (response?: ApiProxyResponse) => {
            if (settled) return;
            settled = true;
            init?.signal?.removeEventListener("abort", onAbort);
            if (chrome.runtime.lastError || !response) {
              resolve({
                ok: false,
                status: 0,
                headers: {},
                bodyText: "",
                error: chrome.runtime.lastError?.message || "Service worker proxy unavailable",
              });
              return;
            }
            resolve(response);
          },
        );
      } catch (err) {
        if (!settled) {
          settled = true;
          resolve({
            ok: false,
            status: 0,
            headers: {},
            bodyText: "",
            error: err instanceof Error ? err.message : "Proxy dispatch error",
          });
        }
      }
    });
  }

  const apiBase = await getConfiguredApiBase();
  try {
    const res = await fetch(`${apiBase}${path}`, {
      method: init?.method ?? "GET",
      headers: init?.headers ?? {},
      ...(init?.body !== undefined ? { body: init.body } : {}),
      ...(init?.signal !== undefined ? { signal: init.signal } : {}),
    });
    const bodyText = await res.text();
    const outHeaders: Record<string, string> = {};
    const xCache = res.headers.get("X-Cache");
    if (xCache) outHeaders["x-cache"] = xCache;
    return {
      ok: res.ok,
      status: res.status,
      headers: outHeaders,
      bodyText,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      headers: {},
      bodyText: "",
      error: err instanceof Error ? err.message : "Network error",
    };
  }
}

export async function checkApiHealthViaExtension(): Promise<boolean> {
  const res = await proxyFetch("/health", { method: "GET" });
  if (!res.ok || !res.bodyText) return false;
  try {
    const parsed = HealthResponseSchema.safeParse(JSON.parse(res.bodyText));
    return parsed.success && parsed.data.ok;
  } catch {
    return res.ok;
  }
}

export async function replayRecordViaHttp(
  record: OfflineCaptureRecord,
): Promise<{ ok: boolean; error?: string }> {
  const res = await proxyFetch("/v1/captures/stream", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Idempotency-Key": record.idempotencyKey,
    },
    body: JSON.stringify(record.payload),
  });
  if (!res.ok) {
    return { ok: false, error: res.error || `HTTP ${res.status}` };
  }
  return { ok: true };
}

export async function syncPendingQueue(): Promise<{ synced: number; remaining: number; failed: number }> {
  return flushOfflineCaptures(replayRecordViaHttp);
}

/**
 * Streams /v1/captures/stream SSE frames through the MV3 Service Worker proxy with AbortSignal cleanup.
 */
export async function streamCaptureToApi(params: {
  payload: CapturePayload;
  signal: AbortSignal;
  onMeta?: (info: { captureId: string; cacheHit: boolean; modelUsed: string; latencyMs?: number | undefined }) => void;
  onToken: (delta: string) => void;
  onProposal?: (proposal: Extract<SseEventFrame, { type: "proposal" }>["proposal"]) => void;
  onDone?: (info: { captureId: string; topics: string[]; cached: boolean }) => void;
  onQueuedOffline?: (reason: string) => void;
}): Promise<void> {
  const apiBase = await getConfiguredApiBase();

  const res = await proxyFetch("/v1/captures/stream", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Idempotency-Key": params.payload.idempotencyKey,
    },
    body: JSON.stringify(params.payload),
    signal: params.signal,
  });

  if (params.signal.aborted) return;

  if (res.status === 0 || res.status === 429 || res.status >= 500) {
    await enqueueOfflineCapture({
      apiBaseUrl: apiBase,
      payload: params.payload,
      lastError: res.error || `HTTP ${res.status}`,
    });
    params.onQueuedOffline?.("Offline · Will auto-sync");
    return;
  }

  if (!res.ok) {
    throw new Error(`API returned HTTP ${res.status}`);
  }

  const headerCacheHit = res.headers["x-cache"] === "HIT";
  for (const rawFrame of parseSseDataBlocks(res.bodyText)) {
    if (params.signal.aborted) break;
    const frame = rawFrame as unknown as SseEventFrame;
    if (frame.type === "meta") {
      params.onMeta?.({
        captureId: frame.captureId,
        cacheHit: frame.cacheHit || headerCacheHit,
        modelUsed: frame.modelUsed,
        latencyMs: frame.latencyMs,
      });
    } else if (frame.type === "token") {
      params.onToken(frame.delta);
    } else if (frame.type === "proposal") {
      params.onProposal?.(frame.proposal);
    } else if (frame.type === "done") {
      params.onDone?.({
        captureId: frame.captureId,
        topics: frame.topics,
        cached: frame.cached,
      });
    }
  }
}

function cleanLocalFallbackText(text: string): string {
  return text
    .replace(/[=_\-*~─═|]{4,}/g, " ")
    .replace(/(?:^|\s)\[\d{1,3}\]\s*(?:MATCH|MISS|DEBUG|INFO|PASS|FAIL)\b[:\s-]*/gi, " ")
    .replace(/(?:^|\s)GT\s*:\s*/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function detectClientIntent(query: string, explicit?: SmartChipIntent): SmartChipIntent {
  if (explicit && explicit !== "chat") return explicit;
  const q = query.toLowerCase();
  if (/\b(quiz|test me|self[- ]test|mcq|questions)\b/i.test(q)) return "quiz";
  if (/\b(takeaways?|key insights?|lessons?|action items?)\b/i.test(q)) return "takeaways";
  if (/\b(summarize|summarise|tldr|tl;dr|overview)\b/i.test(q)) return "summarize";
  return explicit ?? "chat";
}

function buildLocalIntentFallback(params: {
  intent: SmartChipIntent;
  title: string;
  text: string;
}): string {
  const cleaned = cleanLocalFallbackText(params.text);
  const sentences = cleaned
    .replace(/([.!?])\s+/g, "$1\n")
    .split("\n")
    .map((s) => s.trim())
    .filter((s) => s.length >= 20);

  if (params.intent === "quiz") {
    const q1 = sentences[0] || params.title;
    const q2 = sentences[1] || "Core concepts covered in this page";
    return [
      `**Self-Test Quiz — ${params.title}**`,
      `1. What main concept is introduced in: "${q1}"?`,
      `2. How does the key mechanism described in this context work?`,
      `3. How would you apply this architecture pattern cleanly?`,
      ``,
      `### Answer Key`,
      `- **Q1:** ${q1}`,
      `- **Q2:** ${q2}`,
      `- **Q3:** Combines reliability, low latency, and isolation cleanly.`,
    ].join("\n");
  }

  if (params.intent === "takeaways") {
    const items = sentences.slice(0, 5).map((s, i) => `- **Point ${i + 1}:** ${s}`);
    return `**Key Takeaways — ${params.title}**\n${items.join("\n") || `- **Highlight:** ${params.title}`}`;
  }

  const overview = sentences[0] || `Overview of ${params.title}.`;
  const themes = sentences.slice(0, 3).map((s, i) => `- **Theme ${i + 1}:** ${s}`);
  return `**Overview — ${params.title}**\n${overview}\n\n**Core Themes**\n${themes.join("\n") || `- **Topic:** ${params.title}`}`;
}

export async function listOpenTabsViaExtension(): Promise<BrowserTabSummary[]> {
  if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
    return await new Promise<BrowserTabSummary[]>((resolve) => {
      try {
        chrome.runtime.sendMessage(
          { type: "MINDSPACE_LIST_TABS" },
          (res?: { ok?: boolean; tabs?: BrowserTabSummary[] }) => {
            if (chrome.runtime.lastError || !res?.ok) {
              resolve([]);
              return;
            }
            resolve(res.tabs ?? []);
          },
        );
      } catch {
        resolve([]);
      }
    });
  }
  return [];
}

export async function extractTabTextViaExtension(
  tabId: number,
): Promise<AdditionalTabContext | null> {
  if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
    return await new Promise<AdditionalTabContext | null>((resolve) => {
      try {
        chrome.runtime.sendMessage(
          { type: "MINDSPACE_EXTRACT_TAB_TEXT", tabId },
          (res?: { ok?: boolean; tab?: AdditionalTabContext }) => {
            if (chrome.runtime.lastError || !res?.ok || !res.tab) {
              resolve(null);
              return;
            }
            resolve(res.tab);
          },
        );
      } catch {
        resolve(null);
      }
    });
  }
  return null;
}

export async function askChatViaApi(params: {
  query: string;
  intent?: SmartChipIntent | undefined;
  additionalTabs?: AdditionalTabContext[] | undefined;
  activePage: {
    title: string;
    text: string;
    url: string;
    screenshotDataUrl?: string | undefined;
  };
}): Promise<{ answer: string; modelUsed: string }> {
  const intent = detectClientIntent(params.query, params.intent);
  const res = await proxyFetch("/v1/rag/synthesize", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      query: params.query,
      intent,
      limit: 5,
      activeCapture: params.activePage,
      ...(params.additionalTabs && params.additionalTabs.length > 0
        ? { additionalTabs: params.additionalTabs }
        : {}),
    }),
  });

  if (res.ok && res.bodyText) {
    try {
      const data = JSON.parse(res.bodyText) as {
        answer?: string;
        modelUsed?: string;
      };
      if (data.answer) {
        return {
          answer: data.answer,
          modelUsed: data.modelUsed ?? "rag-llm",
        };
      }
    } catch {
      /* fallback below */
    }
  }

  return {
    answer: buildLocalIntentFallback({
      intent,
      title: params.activePage.title,
      text: params.activePage.text,
    }),
    modelUsed: "local-structured",
  };
}

/**
 * Streams live SSE tokens via SW `chrome.runtime.connect` Port (or proxyFetch fallback) from POST /v1/rag/synthesize/stream.
 */
export async function askChatStreamViaApi(params: {
  query: string;
  intent?: SmartChipIntent | undefined;
  additionalTabs?: AdditionalTabContext[] | undefined;
  activePage: {
    title: string;
    text: string;
    url: string;
    screenshotDataUrl?: string | undefined;
  };
  signal?: AbortSignal | undefined;
  onToken: (delta: string) => void;
}): Promise<{ answer: string; modelUsed: string }> {
  const intent = detectClientIntent(params.query, params.intent);
  const payloadStr = JSON.stringify({
    query: params.query,
    intent,
    limit: 5,
    activeCapture: params.activePage,
    ...(params.additionalTabs && params.additionalTabs.length > 0
      ? { additionalTabs: params.additionalTabs }
      : {}),
  });

  if (typeof chrome !== "undefined" && chrome.runtime?.connect) {
    const portResult = await new Promise<{ answer: string; modelUsed: string } | null>((resolve) => {
      try {
        const port = chrome.runtime.connect({ name: "mindspace-sse-proxy" });
        let acc = "";
        let modelUsed = "groq-stream";
        let settled = false;

        const cleanup = () => {
          params.signal?.removeEventListener("abort", onAbort);
          try {
            port.disconnect();
          } catch {
            /* ignore */
          }
        };

        const onAbort = () => {
          if (!settled) {
            settled = true;
            cleanup();
            resolve({ answer: acc, modelUsed });
          }
        };
        params.signal?.addEventListener("abort", onAbort, { once: true });

        port.onMessage.addListener(
          (msg: {
            type?: string;
            frame?: { token?: string; done?: boolean; modelUsed?: string; answer?: string };
          }) => {
            if (settled) return;
            if (msg.type === "frame" && msg.frame) {
              if (typeof msg.frame.token === "string") {
                acc += msg.frame.token;
                params.onToken(msg.frame.token);
              }
              if (msg.frame.done) {
                settled = true;
                cleanup();
                resolve({
                  answer: msg.frame.answer || acc,
                  modelUsed: msg.frame.modelUsed || modelUsed,
                });
              }
            } else if (msg.type === "end") {
              settled = true;
              cleanup();
              resolve(acc ? { answer: acc, modelUsed } : null);
            } else if (msg.type === "error") {
              settled = true;
              cleanup();
              resolve(null);
            }
          },
        );

        port.onDisconnect.addListener(() => {
          if (!settled) {
            settled = true;
            resolve(acc ? { answer: acc, modelUsed } : null);
          }
        });

        port.postMessage({
          path: "/v1/rag/synthesize/stream",
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: payloadStr,
        });
      } catch {
        resolve(null);
      }
    });

    if (portResult && portResult.answer) {
      return portResult;
    }
  }

  const res = await proxyFetch("/v1/rag/synthesize/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: payloadStr,
    ...(params.signal !== undefined ? { signal: params.signal } : {}),
  });

  if (res.ok && res.bodyText) {
    let acc = "";
    let finalAnswer = "";
    let modelUsed = "sse-stream";
    for (const frame of parseSseDataBlocks(res.bodyText)) {
      if (typeof frame["token"] === "string") {
        acc += frame["token"];
        params.onToken(frame["token"]);
      }
      if (frame["done"] === true) {
        if (typeof frame["modelUsed"] === "string") modelUsed = frame["modelUsed"];
        if (typeof frame["answer"] === "string") finalAnswer = frame["answer"];
      }
    }
    if (finalAnswer || acc) {
      return { answer: finalAnswer || acc, modelUsed };
    }
  }

  const nonStream = await askChatViaApi({
    query: params.query,
    intent,
    additionalTabs: params.additionalTabs,
    activePage: params.activePage,
  });
  params.onToken(nonStream.answer);
  return nonStream;
}

export async function planAgentTaskViaApi(
  req: AgentPlanRequest,
  opts?: { signal?: AbortSignal },
): Promise<AgentPlanResponse> {
  const res = await proxyFetch("/v1/agent/plan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
    ...(opts?.signal !== undefined ? { signal: opts.signal } : {}),
  });

  if (res.ok && res.bodyText) {
    try {
      const parsed = JSON.parse(res.bodyText) as AgentPlanResponse;
      if (parsed && Array.isArray(parsed.steps)) {
        return parsed;
      }
    } catch {
      /* fallback below */
    }
  }

  return {
    goal: req.goal,
    steps: [
      {
        id: "step-1",
        tool: "scroll_and_scan",
        label: `Scan "${req.activeCapture?.title || "Active Page"}"`,
        status: "pending",
        requiresApproval: false,
      },
      {
        id: "step-2",
        tool: "highlight_on_page",
        label: "Highlight key phrases on page",
        status: "pending",
        requiresApproval: false,
      },
      {
        id: "step-3",
        tool: "save_structured_note",
        label: "Save structured note to MindSpace",
        status: "pending",
        requiresApproval: false,
      },
    ],
    finalReport: "Completed local offline browser agent execution.",
  };
}

import {
  detectOverlappingEventIds,
  type CalendarEventItem,
  type CalendarEventPriority,
  type CalendarEventStatus,
} from "./calendar-conflicts";
import {
  buildDemoGraph,
  INITIAL_DEMO_CAPTURES,
  INITIAL_DEMO_EVENTS,
  searchDemoRag,
  type CaptureRecord,
  type GraphEdgeData,
  type GraphNodeData,
  type RagCitation,
} from "./demo-fallback";

const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:4000"
).replace(/\/$/, "");

export type DataSourceMode = "live" | "demo_fallback";

// Mutable client-side fallback store so optimistic mutations + reloads feel stateful when API is offline
let demoEventsStore: CalendarEventItem[] = INITIAL_DEMO_EVENTS.map((e) => ({ ...e }));

async function fetchJsonWithTimeout<T>(url: string, init?: RequestInit, timeoutMs = 6_000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchCaptures(): Promise<{
  captures: CaptureRecord[];
  sourceMode: DataSourceMode;
}> {
  try {
    const data = await fetchJsonWithTimeout<{ ok: boolean; captures: CaptureRecord[] }>(
      `${API_BASE_URL}/v1/captures`,
    );
    return {
      captures: data.captures.length > 0 ? data.captures : INITIAL_DEMO_CAPTURES,
      sourceMode: "live",
    };
  } catch {
    return {
      captures: INITIAL_DEMO_CAPTURES,
      sourceMode: "demo_fallback",
    };
  }
}

export async function searchRag(query: string, limit = 6): Promise<{
  mode: string;
  answer: string;
  citations: RagCitation[];
  sourceMode: DataSourceMode;
}> {
  try {
    const data = await fetchJsonWithTimeout<{
      ok: boolean;
      mode: string;
      answer: string;
      citations: RagCitation[];
    }>(
      `${API_BASE_URL}/v1/rag/search`,
      {
        method: "POST",
        body: JSON.stringify({ query, limit }),
      },
      12_000,
    );
    if (data.citations.length === 0) {
      const demo = searchDemoRag(query, INITIAL_DEMO_CAPTURES, limit);
      return { ...demo, mode: `${data.mode} (seeded fallback)`, sourceMode: "live" };
    }
    return {
      mode: data.mode,
      answer: data.answer,
      citations: data.citations,
      sourceMode: "live",
    };
  } catch {
    const demo = searchDemoRag(query, INITIAL_DEMO_CAPTURES, limit);
    return { ...demo, sourceMode: "demo_fallback" };
  }
}

export async function fetchGraph(): Promise<{
  nodes: GraphNodeData[];
  edges: GraphEdgeData[];
  sourceMode: DataSourceMode;
}> {
  try {
    const data = await fetchJsonWithTimeout<{
      ok: boolean;
      nodes: GraphNodeData[];
      edges: GraphEdgeData[];
    }>(`${API_BASE_URL}/v1/graph`);
    if (data.nodes.length > 0) {
      return { nodes: data.nodes, edges: data.edges, sourceMode: "live" };
    }
    return { ...buildDemoGraph(INITIAL_DEMO_CAPTURES), sourceMode: "live" };
  } catch {
    return { ...buildDemoGraph(INITIAL_DEMO_CAPTURES), sourceMode: "demo_fallback" };
  }
}

export interface CalendarApiPayload {
  events: CalendarEventItem[];
  conflictIds: string[];
  sourceMode: DataSourceMode;
}

export async function fetchCalendar(): Promise<CalendarApiPayload> {
  try {
    const data = await fetchJsonWithTimeout<{
      ok: boolean;
      events: CalendarEventItem[];
      conflictIds: string[];
    }>(`${API_BASE_URL}/v1/calendar`);
    if (data.events.length === 0) {
      return {
        events: demoEventsStore,
        conflictIds: detectOverlappingEventIds(demoEventsStore),
        sourceMode: "live",
      };
    }
    return {
      events: data.events,
      conflictIds: detectOverlappingEventIds(data.events),
      sourceMode: "live",
    };
  } catch {
    return {
      events: demoEventsStore.map((e) => ({ ...e })),
      conflictIds: detectOverlappingEventIds(demoEventsStore),
      sourceMode: "demo_fallback",
    };
  }
}

export async function patchCalendarEvent(params: {
  id: string;
  patch: {
    title?: string;
    startAt?: string;
    endAt?: string;
    status?: CalendarEventStatus;
    priority?: CalendarEventPriority;
  };
}): Promise<{ ok: boolean; id: string; sourceMode: DataSourceMode }> {
  try {
    const data = await fetchJsonWithTimeout<{ ok: boolean; id: string }>(
      `${API_BASE_URL}/v1/calendar/${encodeURIComponent(params.id)}`,
      {
        method: "PATCH",
        body: JSON.stringify(params.patch),
      },
    );
    return { ok: data.ok, id: data.id, sourceMode: "live" };
  } catch {
    demoEventsStore = demoEventsStore.map((ev) =>
      ev.id === params.id ? { ...ev, ...params.patch } : ev,
    );
    return { ok: true, id: params.id, sourceMode: "demo_fallback" };
  }
}

export async function deleteCalendarEvent(id: string): Promise<{
  ok: boolean;
  id: string;
  sourceMode: DataSourceMode;
}> {
  try {
    const data = await fetchJsonWithTimeout<{ ok: boolean; id: string }>(
      `${API_BASE_URL}/v1/calendar/${encodeURIComponent(id)}`,
      {
        method: "DELETE",
      },
    );
    return { ok: data.ok, id: data.id, sourceMode: "live" };
  } catch {
    demoEventsStore = demoEventsStore.filter((ev) => ev.id !== id);
    return { ok: true, id, sourceMode: "demo_fallback" };
  }
}

export async function checkApiHealth(): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(`${API_BASE_URL}/health`, { signal: controller.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export interface WebGoogleAuthStatus {
  configured: boolean;
  connected: boolean;
  email?: string;
  scopes: string[];
  connectUrl?: string;
  services: Array<{ id: string; name: string; connected: boolean }>;
}

export interface WebGmailDraftResult {
  status: "draft_created" | "auth_required" | "oauth_not_configured" | "error";
  draftId?: string;
  messageId?: string;
  webUrl?: string;
  to?: string;
  subject?: string;
  bodyPreview?: string;
  connectUrl?: string;
  message: string;
}

export interface WebAuditEntry {
  timestamp: string;
  event: string;
  actor: string;
  status: string;
  detail: string;
}

export async function fetchGoogleAuthStatus(): Promise<WebGoogleAuthStatus | null> {
  try {
    return await fetchJsonWithTimeout<WebGoogleAuthStatus>(`${API_BASE_URL}/v1/google/status`);
  } catch {
    return null;
  }
}

export async function startGoogleOAuthWeb(): Promise<{ ok: boolean; authUrl?: string; error?: string }> {
  try {
    const res = await fetch(`${API_BASE_URL}/v1/google/oauth/start`);
    return (await res.json()) as { ok: boolean; authUrl?: string; error?: string };
  } catch {
    return { ok: false, error: "Could not reach MindSpace API." };
  }
}

export async function createGmailDraftWeb(payload: {
  to?: string;
  subject?: string;
  body?: string;
}): Promise<WebGmailDraftResult> {
  try {
    return await fetchJsonWithTimeout<WebGmailDraftResult>(`${API_BASE_URL}/v1/google/gmail/draft`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  } catch {
    return {
      status: "error",
      message: "MindSpace API is unreachable. Start apps/api before saving Gmail drafts.",
    };
  }
}

export async function disconnectGoogleWeb(): Promise<void> {
  try {
    await fetchJsonWithTimeout(`${API_BASE_URL}/v1/google/disconnect`, { method: "POST" });
  } catch {
    /* ignore */
  }
}

export async function fetchAgentAuditEntries(): Promise<WebAuditEntry[]> {
  try {
    const res = await fetchJsonWithTimeout<{ ok: boolean; entries: WebAuditEntry[] }>(
      `${API_BASE_URL}/v1/agent/audit`,
    );
    return res.entries ?? [];
  } catch {
    return [];
  }
}

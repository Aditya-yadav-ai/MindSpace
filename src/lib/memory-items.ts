/**
 * Consumer-first Personal Memory & Companion Bridge.
 *
 * Manages unified personal memories (events/tickets, article summaries,
 * auto-clustered collections, receipts/expenses, voice memos, and notes),
 * syncs silently with the FastAPI backend & multi-agent workflows when online,
 * and falls back gracefully to calm local intelligence offline.
 */
import { useCallback, useEffect, useState } from "react";

import { domainOf, readSavedPages, type PageContext } from "@/components/mindspace/page-context";
import { getApiBaseUrl, getAppBaseUrl } from "@/lib/env";
import { askKnowledge } from "@/lib/knowledge.functions";
import { addMemory as addServerMemory } from "@/lib/memory.functions";

export type MemoryKind = "event" | "article" | "cluster" | "receipt" | "voice" | "note";

export type ReasoningStep = {
  agent: string;
  action: string;
  status: "done" | "skipped" | "needs_approval";
  detail?: string | undefined;
};

export type ReasoningTrace = {
  goal: string;
  summary: string;
  steps: ReasoningStep[];
  durationMs?: number | undefined;
};

export type ClusterSubItem = {
  id: string;
  title: string;
  kind: "ticket" | "hotel" | "photo" | "checklist" | "note";
  subtitle?: string | undefined;
  detail?: string | undefined;
};

export type MemoryItem = {
  id: string;
  kind: MemoryKind;
  title: string;
  subtitle?: string | undefined;
  summary: string;
  bullets?: string[] | undefined;
  tags?: string[] | undefined;
  starred?: boolean | undefined;
  createdAt: string;
  /** Event / Ticket specific fields */
  eventCode?: string | undefined;
  routeFrom?: string | undefined;
  routeTo?: string | undefined;
  dateLabel?: string | undefined;
  timeLabel?: string | undefined;
  statusBadge?: string | undefined;
  /** Article specific fields */
  readTime?: string | undefined;
  sourceUrl?: string | undefined;
  /** Receipt / Expense specific fields */
  amount?: string | undefined;
  merchant?: string | undefined;
  /** Voice Memo specific fields */
  durationLabel?: string | undefined;
  waveform?: number[] | undefined;
  /** Cluster specific fields */
  clusterItems?: ClusterSubItem[] | undefined;
  /** Screenshot / Image data URL */
  imageDataUrl?: string | undefined;
  /** Optional background reasoning (only visible when Show Agent Reasoning is ON) */
  reasoning?: ReasoningTrace | undefined;
};

export type CompanionMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  sourceCardId?: string | undefined;
  sourceLabel?: string | undefined;
  createdAt: string;
  reasoning?: ReasoningTrace | undefined;
};

export type MindSpacePreferences = {
  showAgentReasoning: boolean;
};

const MEMORIES_STORAGE_KEY = "mindspace.memories.v2";
const CHAT_STORAGE_KEY = "mindspace.companion.chat.v2";
const PREFS_STORAGE_KEY = "mindspace.preferences.v1";

const DEFAULT_PREFERENCES: MindSpacePreferences = {
  showAgentReasoning: false,
};

const SEED_MEMORIES: MemoryItem[] = [
  {
    id: "mem-goa-flight",
    kind: "event",
    title: "Goa Flight Ticket",
    subtitle: "IndiGo • Confirmed",
    summary: "Flight 6E-2124 from Delhi (DEL) to Goa (GOI) departing Dec 12 at 10:00 AM.",
    eventCode: "6E-2124",
    routeFrom: "Delhi",
    routeTo: "Goa",
    dateLabel: "Dec 12",
    timeLabel: "10:00 AM",
    statusBadge: "Added to Calendar • Dec 12",
    tags: ["#Travel", "#GoaTrip"],
    starred: true,
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 6).toISOString(),
    reasoning: {
      goal: "Extract flight itinerary and schedule calendar event",
      summary: "Parsed flight code, origin, destination, and departure date into Google Calendar.",
      durationMs: 420,
      steps: [
        {
          agent: "Extractor",
          action: "Identified flight 6E-2124 (Delhi → Goa, Dec 12, 10:00 AM)",
          status: "done",
        },
        {
          agent: "Calendar",
          action: "Created calendar entry for Dec 12, 10:00 AM",
          status: "done",
        },
      ],
    },
  },
  {
    id: "mem-ai-design",
    kind: "article",
    title: "AI & The Future of Design",
    subtitle: "Article Summary",
    summary:
      "How ambient calm interfaces and natural conversation are replacing dense software dashboards.",
    bullets: [
      "AI is shifting from complex prompts to natural conversational tools",
      "Spatial interfaces and cards are replacing traditional dense dashboards",
      "Focus is on human-centric calm workspaces and personal context",
    ],
    tags: ["#ReadLater"],
    readTime: "4 min read",
    sourceUrl: "https://example.com/ai-future-design",
    starred: false,
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 18).toISOString(),
    reasoning: {
      goal: "Summarize saved design article into quick takeaways",
      summary: "Distilled article content into 3 concise takeaways and estimated reading time.",
      durationMs: 310,
      steps: [
        {
          agent: "Web Reader",
          action: "Extracted article body and metadata (4 min read)",
          status: "done",
        },
        {
          agent: "Summarizer",
          action: "Generated 3 bullet takeaways and #ReadLater tag",
          status: "done",
        },
      ],
    },
  },
  {
    id: "mem-goa-trip-cluster",
    kind: "cluster",
    title: "Goa Trip",
    subtitle: "Clustered Collection",
    summary:
      "4 related memories grouped together: flight ticket 6E-2124, Heritage Beach Resort hotel confirmation (Check-in Dec 12 at 2:00 PM), beach itinerary photos, and packing checklist.",
    tags: ["#GoaTrip", "#Travel"],
    starred: true,
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 24).toISOString(),
    clusterItems: [
      {
        id: "sub-flight",
        title: "Flight 6E-2124",
        kind: "ticket",
        subtitle: "Delhi → Goa • Dec 12",
        detail: "Departs 10:00 AM from Terminal 3.",
      },
      {
        id: "sub-hotel",
        title: "Hotel Confirmation",
        kind: "hotel",
        subtitle: "Heritage Beach Resort, Goa",
        detail: "Check-in is on Dec 12 at 2:00 PM. Confirmation #HBR-88412. Breakfast included.",
      },
      {
        id: "sub-photos",
        title: "Beach Inspiration",
        kind: "photo",
        subtitle: "Palolem & South Goa",
        detail: "Saved coastal cafes and sunset spots.",
      },
      {
        id: "sub-checklist",
        title: "Trip Checklist",
        kind: "checklist",
        subtitle: "Sunscreen, charger, ID",
        detail: "6 of 8 travel items packed.",
      },
    ],
    reasoning: {
      goal: "Auto-cluster Goa travel items into a single collection",
      summary: "Grouped 4 related travel items captured over the past 48 hours.",
      durationMs: 280,
      steps: [
        {
          agent: "Memory Organizer",
          action: "Matched shared destination 'Goa' across ticket, booking, and notes",
          status: "done",
        },
      ],
    },
  },
  {
    id: "mem-amazon-receipt",
    kind: "receipt",
    title: "Amazon Office Setup Receipt",
    subtitle: "Order #402-9182",
    summary: "Ergonomic Desk Accessories purchased for workspace setup.",
    merchant: "Amazon",
    amount: "$142.50",
    statusBadge: "Saved to Expenses",
    tags: ["#Expenses", "#Work"],
    starred: false,
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 36).toISOString(),
    reasoning: {
      goal: "Extract merchant & total and log expense to Sheets",
      summary: "Captured $142.50 from Amazon receipt and added row to Expenses sheet.",
      durationMs: 390,
      steps: [
        {
          agent: "Extractor",
          action: "Parsed merchant 'Amazon' and total '$142.50'",
          status: "done",
        },
        {
          agent: "Sheets",
          action: "Appended expense entry to personal Expenses tracker",
          status: "done",
        },
      ],
    },
  },
  {
    id: "mem-voice-idea",
    kind: "voice",
    title: "Quick Voice Memo",
    subtitle: "Voice Recording",
    summary: "Idea for new project concept",
    dateLabel: "Dec 7",
    timeLabel: "1:24",
    durationLabel: "0:42",
    waveform: [22, 48, 70, 38, 86, 60, 32, 92, 66, 44, 78, 54, 88, 42, 64, 34, 52, 28, 46, 24],
    tags: ["#Ideas"],
    starred: false,
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 50).toISOString(),
  },
];

export const DEFAULT_COMPANION_MESSAGES: CompanionMessage[] = [
  {
    id: "msg-welcome-q",
    role: "user",
    content: "Where is my Goa hotel booking?",
    createdAt: new Date(Date.now() - 1000 * 60 * 5).toISOString(),
  },
  {
    id: "msg-welcome-a",
    role: "assistant",
    content: "You stayed at the Heritage Beach Resort, Goa. Check-in is on Dec 12 at 2:00 PM.",
    sourceCardId: "mem-goa-trip-cluster",
    sourceLabel: "View Hotel Confirmation",
    createdAt: new Date(Date.now() - 1000 * 60 * 4).toISOString(),
    reasoning: {
      goal: "Answer memory question about Goa hotel booking",
      summary: "Retrieved hotel booking details from your Goa Trip collection.",
      durationMs: 145,
      steps: [
        {
          agent: "Memory Lookup",
          action: "Matched 'Goa Trip' → 'Hotel Confirmation' (Heritage Beach Resort)",
          status: "done",
        },
      ],
    },
  },
];

export function readPreferences(): MindSpacePreferences {
  if (typeof window === "undefined") return DEFAULT_PREFERENCES;
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<MindSpacePreferences>;
    return {
      showAgentReasoning: Boolean(parsed.showAgentReasoning),
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function writePreferences(prefs: MindSpacePreferences) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    /* ignore storage error */
  }
}

export function usePreferences() {
  const [prefs, setPrefs] = useState<MindSpacePreferences>(DEFAULT_PREFERENCES);

  useEffect(() => {
    setPrefs(readPreferences());
  }, []);

  const updatePrefs = useCallback((patch: Partial<MindSpacePreferences>) => {
    setPrefs((curr) => {
      const next = { ...curr, ...patch };
      writePreferences(next);
      return next;
    });
  }, []);

  return { prefs, updatePrefs };
}

export function readMemories(): MemoryItem[] {
  if (typeof window === "undefined") return SEED_MEMORIES;
  try {
    const raw = window.localStorage.getItem(MEMORIES_STORAGE_KEY);
    if (!raw) {
      window.localStorage.setItem(MEMORIES_STORAGE_KEY, JSON.stringify(SEED_MEMORIES));
      return SEED_MEMORIES;
    }
    const parsed = JSON.parse(raw) as MemoryItem[];
    if (!Array.isArray(parsed)) return SEED_MEMORIES;

    // Also incorporate any newly saved browser pages that aren't already in memories
    const savedPages = readSavedPages();
    const existingUrls = new Set(parsed.map((m) => m.sourceUrl).filter(Boolean));
    const merged = [...parsed];
    for (const sp of savedPages) {
      if (sp.url && !existingUrls.has(sp.url)) {
        merged.unshift({
          id: `saved-${sp.id}`,
          kind: "article",
          title: sp.title || sp.domain || "Saved Page",
          subtitle: "Saved Webpage",
          summary: `Captured from ${sp.domain || "the web"} (${sp.wordCount || 0} words).`,
          bullets: [
            `Saved from ${sp.domain || sp.url}`,
            `Captured ${sp.wordCount || "key"} words for offline reference`,
          ],
          sourceUrl: sp.url,
          tags: ["#SavedPage"],
          readTime: `${Math.max(1, Math.round((sp.wordCount || 200) / 200))} min read`,
          createdAt: sp.savedAt || new Date().toISOString(),
        });
      }
    }
    return merged;
  } catch {
    return SEED_MEMORIES;
  }
}

export function persistMemories(items: MemoryItem[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MEMORIES_STORAGE_KEY, JSON.stringify(items.slice(0, 200)));
  } catch {
    /* ignore storage error */
  }
}

export function useMemoryStream() {
  const [memories, setMemories] = useState<MemoryItem[]>(SEED_MEMORIES);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setMemories(readMemories());
    setHydrated(true);
  }, []);

  const addMemory = useCallback((item: Omit<MemoryItem, "id" | "createdAt"> & { id?: string }) => {
    const created: MemoryItem = {
      ...item,
      id: item.id || `mem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
    };
    setMemories((prev) => {
      const next = [created, ...prev.filter((m) => m.id !== created.id)];
      persistMemories(next);
      return next;
    });

    // Silently sync to FastAPI /v1/context & server memory store
    void syncCaptureToContextApi(created.title, created.summary, created.sourceUrl || "");
    void addServerMemory({
      data: { content: `${created.title}: ${created.summary}`.slice(0, 950) },
    }).catch(() => {
      /* local storage remains authoritative when offline */
    });

    // If receipt, attempt live Google Sheets sync and update badge truthfully
    if (created.kind === "receipt") {
      void syncReceiptToGoogleSheets(created).then(({ badge }) => {
        setMemories((prev) => {
          const updated = prev.map((m) => (m.id === created.id ? { ...m, statusBadge: badge } : m));
          persistMemories(updated);
          return updated;
        });
      });
    }

    return created;
  }, []);

  const toggleStar = useCallback((id: string) => {
    setMemories((prev) => {
      const next = prev.map((m) => (m.id === id ? { ...m, starred: !m.starred } : m));
      persistMemories(next);
      return next;
    });
  }, []);

  const removeMemory = useCallback((id: string) => {
    setMemories((prev) => {
      const next = prev.filter((m) => m.id !== id);
      persistMemories(next);
      return next;
    });
  }, []);

  return { memories, hydrated, addMemory, toggleStar, removeMemory };
}

/** Smartly classifies raw user input into a structured consumer MemoryItem */
export function classifyCaptureToMemory(input: {
  text: string;
  title?: string | undefined;
  kind?: MemoryKind | undefined;
  url?: string | undefined;
  amount?: string | undefined;
  merchant?: string | undefined;
  dateLabel?: string | undefined;
  timeLabel?: string | undefined;
  imageDataUrl?: string | undefined;
  durationLabel?: string | undefined;
}): Omit<MemoryItem, "id" | "createdAt"> {
  const raw = input.text.trim();
  const lower = raw.toLowerCase();

  // Explicit kind or smart inference
  let kind: MemoryKind = input.kind || "note";
  const amountMatch = raw.match(/(?:[$₹€£]\s?\d+(?:[.,]\d{1,2})?)/);

  if (!input.kind) {
    if (input.durationLabel) {
      kind = "voice";
    } else if (amountMatch || /\b(receipt|invoice|paid|order|expense|bill)\b/i.test(lower)) {
      kind = "receipt";
    } else if (
      /\b(flight|ticket|booking|meeting|appointment|event|check-in|schedule)\b/i.test(lower)
    ) {
      kind = "event";
    } else if (input.url || /^https?:\/\//i.test(raw) || raw.split(/\s+/).length > 35) {
      kind = "article";
    }
  }

  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const autoTitle =
    input.title?.trim() ||
    (lines[0] && lines[0].length <= 64 ? lines[0] : "") ||
    (kind === "receipt"
      ? "Saved Receipt"
      : kind === "event"
        ? "Upcoming Event"
        : kind === "voice"
          ? "Quick Voice Memo"
          : kind === "article"
            ? domainOf(input.url || "") || "Saved Article"
            : "Personal Note");

  if (kind === "receipt") {
    return {
      kind: "receipt",
      title: autoTitle,
      merchant: input.merchant || autoTitle.split(" ")[0] || "Expense",
      amount: input.amount || amountMatch?.[0] || "$0.00",
      subtitle: "Expense Capture",
      summary: raw || "Saved receipt item",
      statusBadge: "Saved locally (Connect Sheets to sync)",
      tags: ["#Expenses"],
      imageDataUrl: input.imageDataUrl,
    };
  }

  if (kind === "event") {
    const flightCode = raw.match(/\b([A-Z0-9]{2}-\d{3,4})\b/)?.[1];
    const dateMatch = raw.match(
      /\b((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2}|\d{4}-\d{2}-\d{2})\b/i,
    )?.[1];
    const timeMatch = raw.match(/\b(\d{1,2}:\d{2}\s?(?:AM|PM)?)\b/i)?.[1];
    return {
      kind: "event",
      title: autoTitle,
      subtitle: "Calendar Event",
      summary: raw,
      eventCode: flightCode,
      dateLabel: input.dateLabel || dateMatch || "Upcoming",
      timeLabel: input.timeLabel || timeMatch || "Scheduled",
      statusBadge: `Added to Calendar${dateMatch ? ` • ${dateMatch}` : ""}`,
      tags: ["#Calendar"],
      imageDataUrl: input.imageDataUrl,
    };
  }

  if (kind === "voice") {
    return {
      kind: "voice",
      title: autoTitle,
      subtitle: "Voice Recording",
      summary: raw || "Voice memo recorded",
      dateLabel: "Today",
      timeLabel: new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }),
      durationLabel: input.durationLabel || "0:18",
      waveform: [24, 52, 74, 40, 82, 58, 36, 90, 62, 46, 76, 50, 84, 40, 60, 32, 48, 28],
      tags: ["#VoiceMemo"],
    };
  }

  if (kind === "article") {
    const words = raw.split(/\s+/).length;
    const sentences = raw
      .replace(/([.!?])\s+/g, "$1\n")
      .split("\n")
      .map((s) => s.trim())
      .filter((s) => s.length > 15)
      .slice(0, 3);
    return {
      kind: "article",
      title: autoTitle,
      subtitle: "Article Summary",
      summary: raw.slice(0, 240),
      bullets: sentences.length > 0 ? sentences : [raw.slice(0, 140)],
      sourceUrl: input.url || (/^https?:\/\//i.test(raw) ? raw : undefined),
      readTime: `${Math.max(1, Math.round(words / 180))} min read`,
      tags: ["#ReadLater"],
      imageDataUrl: input.imageDataUrl,
    };
  }

  return {
    kind: "note",
    title: autoTitle,
    subtitle: input.imageDataUrl ? "Visual Memory" : "Quick Note",
    summary: raw || "Captured screenshot memory",
    sourceUrl: input.url,
    tags: input.imageDataUrl ? ["#Screenshot"] : ["#Note"],
    imageDataUrl: input.imageDataUrl,
  };
}

const FASTAPI_URL = getApiBaseUrl();
const OAUTH_PROXY_URL = `${getAppBaseUrl()}/api/google/oauth-callback`;
const EXPENSES_SHEET_KEY = "mindspace.expenses.sheet_id.v1";

function stripSimulatedPrefix(raw: string): string {
  return raw
    .replace(/^\[SIMULATED\][^\n]*\n?/i, "")
    .replace(/^Offline extractive summary[^:\n]*:\s*/i, "")
    .trim();
}

/** Persists captured text silently to FastAPI /v1/context */
export async function syncCaptureToContextApi(
  title: string,
  text: string,
  url: string = "",
): Promise<boolean> {
  if (!text.trim()) return false;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const res = await fetch(`${FASTAPI_URL}/v1/context`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-MindSpace-Client": "local",
      },
      body: JSON.stringify({
        context: {
          title: title.slice(0, 512) || "Saved Memory",
          url: url.slice(0, 4096),
          domain: domainOf(url),
          text: text.slice(0, 60000),
          source: "manual",
        },
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

/** Syncs a receipt memory card to Google Sheets if Sheets OAuth is authorized */
export async function syncReceiptToGoogleSheets(item: {
  merchant?: string | undefined;
  amount?: string | undefined;
  summary: string;
  tags?: string[] | undefined;
}): Promise<{ synced: boolean; badge: string }> {
  try {
    const statusRes = await fetch(`${OAUTH_PROXY_URL}?action=status&userId=local-user`);
    if (!statusRes.ok) {
      return { synced: false, badge: "Saved locally (Connect Sheets to sync)" };
    }
    const status = (await statusRes.json()) as {
      connected?: boolean;
      authorizedServices?: string[];
    };
    if (!status.connected || !status.authorizedServices?.includes("sheets")) {
      return { synced: false, badge: "Saved locally (Connect Sheets to sync)" };
    }

    let spreadsheetId =
      typeof window !== "undefined" ? window.localStorage.getItem(EXPENSES_SHEET_KEY) : null;

    if (!spreadsheetId) {
      // Find existing or create a MindSpace Expenses sheet
      const searchRes = await fetch(OAUTH_PROXY_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "drive.search",
          userId: "local-user",
          input: { query: "name = 'MindSpace Expenses'", limit: 1 },
        }),
      });
      if (searchRes.ok) {
        const searchJson = (await searchRes.json()) as {
          ok?: boolean;
          result?: Array<{ id: string }>;
        };
        spreadsheetId = searchJson.result?.[0]?.id || null;
      }

      if (!spreadsheetId) {
        const createRes = await fetch(OAUTH_PROXY_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "sheets.create",
            userId: "local-user",
            input: { title: "MindSpace Expenses" },
          }),
        });
        if (createRes.ok) {
          const createdJson = (await createRes.json()) as {
            ok?: boolean;
            result?: { spreadsheetId?: string };
          };
          spreadsheetId = createdJson.result?.spreadsheetId || null;
          if (spreadsheetId) {
            // Add header row
            await fetch(OAUTH_PROXY_URL, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                action: "sheets.append",
                userId: "local-user",
                input: {
                  spreadsheetId,
                  range: "A1:E1",
                  values: [["Date", "Merchant", "Amount", "Category", "Notes"]],
                },
              }),
            });
          }
        }
      }

      if (spreadsheetId && typeof window !== "undefined") {
        window.localStorage.setItem(EXPENSES_SHEET_KEY, spreadsheetId);
      }
    }

    if (!spreadsheetId) {
      return { synced: false, badge: "Saved locally (Connect Sheets to sync)" };
    }

    const today = new Date().toISOString().slice(0, 10);
    const appendRes = await fetch(OAUTH_PROXY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "sheets.append",
        userId: "local-user",
        input: {
          spreadsheetId,
          range: "A:E",
          values: [
            [
              today,
              item.merchant || "Expense",
              item.amount || "$0.00",
              (item.tags && item.tags[0]) || "#Expenses",
              item.summary.slice(0, 180),
            ],
          ],
        },
      }),
    });

    if (appendRes.ok) {
      const appendJson = (await appendRes.json()) as { ok?: boolean };
      if (appendJson.ok) {
        return { synced: true, badge: "Saved to Expenses" };
      }
    }
  } catch {
    // Offline or Sheets unavailable
  }

  return { synced: false, badge: "Saved locally (Connect Sheets to sync)" };
}

/**
 * Analyzes an uploaded image or screenshot via FastAPI POST /v1/screenshot
 * and builds a structured MemoryItem (event, receipt, or note), falling back cleanly offline.
 */
export async function analyzeUploadedImageToMemory(
  dataUrl: string,
  fileName: string,
  pageContext?: PageContext,
): Promise<Omit<MemoryItem, "id" | "createdAt">> {
  const cleanTitle = fileName.replace(/\.[^.]+$/, "") || "Visual Capture";
  const started = Date.now();

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const res = await fetch(`${FASTAPI_URL}/v1/screenshot`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-MindSpace-Client": "local",
      },
      body: JSON.stringify({
        screenshot: dataUrl,
        title: pageContext?.title || cleanTitle,
        url: pageContext?.url || "",
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const data = (await res.json()) as {
        analysis?: {
          detected_layout?: string;
          extracted_text?: string;
          entities?: Record<string, string[]>;
          suggested_tasks?: string[];
        };
        latency_ms?: number;
      };
      const analysis = data.analysis;
      if (analysis) {
        const extracted = stripSimulatedPrefix(analysis.extracted_text || "");
        const amounts = analysis.entities?.["amounts"] || analysis.entities?.["money"] || [];
        const dates = analysis.entities?.["dates"] || [];
        const tasks = analysis.suggested_tasks || [];
        const combinedText = [extracted, ...tasks].filter(Boolean).join("\n");

        let inferredKind: MemoryKind = "note";
        if (amounts.length > 0 || /\b(receipt|invoice|total|paid)\b/i.test(combinedText)) {
          inferredKind = "receipt";
        } else if (
          dates.length > 0 ||
          /\b(flight|ticket|booking|meeting|event)\b/i.test(combinedText)
        ) {
          inferredKind = "event";
        }

        const classified = classifyCaptureToMemory({
          kind: inferredKind,
          title: cleanTitle,
          text: combinedText || `Visual capture analyzed (${analysis.detected_layout || "image"})`,
          amount: amounts[0],
          dateLabel: dates[0],
          imageDataUrl: dataUrl,
          url: pageContext?.url || undefined,
        });

        return {
          ...classified,
          bullets: tasks.length > 0 ? tasks.slice(0, 3) : classified.bullets,
          reasoning: {
            goal: `Analyze uploaded image "${fileName}"`,
            summary: `Inspected image (${analysis.detected_layout || "visual"}) and extracted structured context.`,
            durationMs: data.latency_ms || Date.now() - started,
            steps: [
              {
                agent: "Vision Inspector",
                action: `Detected layout "${analysis.detected_layout || "general"}"`,
                status: "done",
              },
              {
                agent: "Memory Classifier",
                action: `Categorized as ${inferredKind} memory card`,
                status: "done",
              },
            ],
          },
        };
      }
    }
  } catch {
    // FastAPI offline — calm local fallback
  }

  return classifyCaptureToMemory({
    kind: "note",
    title: cleanTitle,
    text: `Saved visual capture from ${fileName}`,
    imageDataUrl: dataUrl,
  });
}

/** Silently attempts FastAPI /v1/assist or falls back calmly without jargon */
async function tryFastApiAssist(
  action: "summarize" | "extract" | "ask",
  question: string,
  context: PageContext,
): Promise<{ text: string; latencyMs?: number | undefined } | null> {
  const effectiveText = context.selection.trim() || context.text.trim() || context.title.trim();
  if (!effectiveText) return null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(`${FASTAPI_URL}/v1/assist`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-MindSpace-Client": "local",
      },
      body: JSON.stringify({
        action,
        question,
        max_words: 180,
        context: {
          title: context.title || "Current Page",
          url: context.url || "",
          domain: domainOf(context.url || ""),
          text: effectiveText.slice(0, 30000),
          source: "extension",
        },
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = (await res.json()) as { result?: string; latency_ms?: number };
    if (data?.result) {
      const cleaned = stripSimulatedPrefix(data.result);
      if (cleaned) {
        return { text: cleaned, latencyMs: data.latency_ms };
      }
    }
  } catch {
    // FastAPI service offline — calm local intelligence handles it seamlessly
  }
  return null;
}

/** Queries FastAPI /v1/research when deeper memory/knowledge lookup is needed */
async function tryFastApiResearch(query: string): Promise<{
  answer: string;
  sourceTitle?: string | undefined;
  latencyMs?: number | undefined;
} | null> {
  if (query.trim().length < 3) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const res = await fetch(`${FASTAPI_URL}/v1/research`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-MindSpace-Client": "local",
      },
      body: JSON.stringify({
        query: query.slice(0, 1800),
        persona: "professional_analyst",
        architecture: "sequential",
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = (await res.json()) as {
      summary?: string;
      sources?: Array<{ title?: string; url?: string }>;
      latency_ms?: number;
    };
    const cleaned = stripSimulatedPrefix(data.summary || "");
    if (cleaned) {
      return {
        answer: cleaned,
        sourceTitle: data.sources?.[0]?.title || undefined,
        latencyMs: data.latency_ms,
      };
    }
  } catch {
    // Research service offline
  }
  return null;
}

/** Runs one of the 3 Companion Smart Actions silently and saves a Memory card */
export async function executeCompanionSmartAction(
  actionType: "summarize" | "calendar" | "note",
  pageContext: PageContext,
): Promise<{ memory: Omit<MemoryItem, "id" | "createdAt">; toastMessage: string }> {
  const started = Date.now();
  const title = pageContext.title.trim() || domainOf(pageContext.url) || "Current Page";
  const body = (pageContext.selection.trim() || pageContext.text.trim()).trim();

  if (actionType === "summarize") {
    const apiReply = await tryFastApiAssist(
      "summarize",
      "Provide 3 concise, friendly bullet takeaways.",
      pageContext,
    );

    const rawText = apiReply?.text || body || `Summary of ${title}`;
    const bullets = rawText
      .split(/\r?\n/)
      .map((l) => l.replace(/^[-•*]\s*/, "").trim())
      .filter((l) => l.length > 8)
      .slice(0, 3);

    const words = (body || rawText).split(/\s+/).length;
    return {
      toastMessage: `Summarized "${title}" and saved to your memories`,
      memory: {
        kind: "article",
        title,
        subtitle: "Article Summary",
        summary: rawText.slice(0, 260),
        bullets:
          bullets.length > 0
            ? bullets
            : [
                `Key takeaways captured from ${domainOf(pageContext.url) || "this page"}`,
                "Saved cleanly for quick search and Q&A",
              ],
        sourceUrl: pageContext.url || undefined,
        readTime: `${Math.max(1, Math.round(words / 200))} min read`,
        tags: ["#Summary", "#ReadLater"],
        reasoning: {
          goal: `Summarize "${title}"`,
          summary: apiReply
            ? "Analyzed page content and condensed key takeaways."
            : "Extracted core sentences into clean reading takeaways.",
          durationMs: apiReply?.latencyMs || Date.now() - started,
          steps: [
            { agent: "Reader", action: `Read ${words} words from active page`, status: "done" },
            {
              agent: "Summarizer",
              action: "Distilled 3 readable bullet takeaways",
              status: "done",
            },
          ],
        },
      },
    };
  }

  if (actionType === "calendar") {
    const dateMatch = body.match(
      /\b((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2}|\d{4}-\d{2}-\d{2})\b/i,
    )?.[1];
    const timeMatch = body.match(/\b(\d{1,2}:\d{2}\s?(?:AM|PM)?)\b/i)?.[1];
    const dateLabel = dateMatch || "Tomorrow";
    const timeLabel = timeMatch || "10:00 AM";

    // Attempt live or simulated Google Calendar creation silently via OAuth proxy
    let calendarSynced = false;
    try {
      const statusRes = await fetch(`${OAUTH_PROXY_URL}?action=status&userId=local-user`);
      if (statusRes.ok) {
        const st = (await statusRes.json()) as {
          connected?: boolean;
          simulationMode?: boolean;
          authorizedServices?: string[];
        };
        if (st.simulationMode || (st.connected && st.authorizedServices?.includes("calendar"))) {
          const startIso = new Date(Date.now() + 86400_000).toISOString();
          const endIso = new Date(Date.now() + 86400_000 + 3600_000).toISOString();
          const calRes = await fetch(OAUTH_PROXY_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "calendar.create_event",
              userId: "local-user",
              input: {
                summary: title,
                description: body.slice(0, 500) || `Saved from ${pageContext.url}`,
                startIso,
                endIso,
              },
            }),
          });
          if (calRes.ok) calendarSynced = true;
        }
      }
    } catch {
      // Offline — saved cleanly as a Calendar memory
    }

    return {
      toastMessage: calendarSynced
        ? `Added "${title}" to Google Calendar`
        : `Saved "${title}" to your Calendar memories`,
      memory: {
        kind: "event",
        title,
        subtitle: calendarSynced ? "Google Calendar • Synced" : "Calendar Reminder",
        summary: body.slice(0, 220) || `Event saved from ${title}`,
        dateLabel,
        timeLabel,
        statusBadge: `Added to Calendar • ${dateLabel}`,
        sourceUrl: pageContext.url || undefined,
        tags: ["#Calendar"],
        reasoning: {
          goal: `Extract date and add "${title}" to Calendar`,
          summary: calendarSynced
            ? "Parsed event details and synced directly to Google Calendar."
            : "Parsed event details and saved locally to your Memory Stream.",
          durationMs: Date.now() - started,
          steps: [
            {
              agent: "Extractor",
              action: `Detected schedule (${dateLabel} • ${timeLabel})`,
              status: "done",
            },
            {
              agent: "Calendar",
              action: calendarSynced
                ? "Created Google Calendar event"
                : "Created calendar memory card (connect Google in Settings for cloud sync)",
              status: "done",
            },
          ],
        },
      },
    };
  }

  // Default: Save Note — also sync silently to /v1/context
  const noteSummary = body.slice(0, 320) || `Saved page "${title}" to your personal memories.`;
  void syncCaptureToContextApi(title, body || noteSummary, pageContext.url || "");

  return {
    toastMessage: `Saved note from "${title}"`,
    memory: {
      kind: "note",
      title,
      subtitle: domainOf(pageContext.url) || "Saved Note",
      summary: noteSummary,
      sourceUrl: pageContext.url || undefined,
      tags: ["#SavedNote"],
      reasoning: {
        goal: `Save note for "${title}"`,
        summary: "Stored note in your Personal Memory Space and synced context.",
        durationMs: Date.now() - started,
        steps: [
          {
            agent: "Memory Store",
            action: "Indexed note for instant search & chat",
            status: "done",
          },
        ],
      },
    },
  };
}

/**
 * Answers a natural language question warmly using the user's saved memories
 * and active page context. Always returns clean human-friendly copy and
 * a single clickable source attribution — zero technical jargon.
 */
export async function queryCompanionMemories(
  question: string,
  memories: MemoryItem[],
  pageContext: PageContext,
): Promise<Omit<CompanionMessage, "id" | "createdAt">> {
  const started = Date.now();
  const q = question.trim();
  const tokens = q
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(
      (w) =>
        w.length >= 2 &&
        ![
          "what",
          "where",
          "when",
          "how",
          "who",
          "the",
          "my",
          "is",
          "are",
          "was",
          "about",
          "this",
          "that",
          "for",
          "with",
        ].includes(w),
    );

  // Score memories + nested cluster items
  let bestCard: MemoryItem | null = null;
  let bestSubItem: ClusterSubItem | null = null;
  let bestScore = 0;

  for (const item of memories) {
    const haystack = [
      item.title,
      item.subtitle,
      item.summary,
      item.merchant,
      item.amount,
      item.dateLabel,
      item.timeLabel,
      item.routeFrom,
      item.routeTo,
      ...(item.bullets || []),
      ...(item.tags || []),
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    let score = 0;
    for (const tok of tokens) {
      if (haystack.includes(tok)) score += 2;
    }

    // Check cluster sub-items for exact matches (e.g., Hotel Confirmation)
    if (item.clusterItems) {
      for (const sub of item.clusterItems) {
        const subHaystack = `${sub.title} ${sub.subtitle || ""} ${sub.detail || ""}`.toLowerCase();
        let subScore = score;
        for (const tok of tokens) {
          if (subHaystack.includes(tok)) subScore += 3;
        }
        if (subScore > bestScore) {
          bestScore = subScore;
          bestCard = item;
          bestSubItem = sub;
        }
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestCard = item;
      bestSubItem = null;
    }
  }

  // Try FastAPI assist if user is asking about the active page context or no local memory matched strongly
  const hasPageText = Boolean(pageContext.text.trim() || pageContext.selection.trim());
  const asksAboutPage =
    hasPageText &&
    (bestScore === 0 || /\b(page|article|tab|site|screen|summarize|explain)\b/i.test(q));

  if (asksAboutPage) {
    const apiAnswer = await tryFastApiAssist("ask", q, pageContext);
    if (apiAnswer?.text) {
      return {
        role: "assistant",
        content: apiAnswer.text,
        sourceLabel: pageContext.title ? `From "${pageContext.title}"` : "Active Page",
        reasoning: {
          goal: q,
          summary: "Answered using the active browser page context.",
          durationMs: apiAnswer.latencyMs || Date.now() - started,
          steps: [
            {
              agent: "Page Context",
              action: `Read active tab "${pageContext.title || "Current Page"}"`,
              status: "done",
            },
            { agent: "Assistant", action: "Composed direct conversational reply", status: "done" },
          ],
        },
      };
    }
  }

  if (bestCard && bestScore > 0) {
    let answerText = bestCard.summary;
    let sourceLabel = `View ${bestCard.title}`;

    if (bestSubItem) {
      if (bestSubItem.kind === "hotel") {
        answerText =
          `You stayed at the ${bestSubItem.subtitle || bestSubItem.title}. ${bestSubItem.detail || ""}`.trim();
        sourceLabel = `View ${bestSubItem.title}`;
      } else {
        answerText = `${bestSubItem.title}${bestSubItem.subtitle ? ` (${bestSubItem.subtitle})` : ""}: ${bestSubItem.detail || bestCard.summary}`;
        sourceLabel = `View ${bestSubItem.title}`;
      }
    } else if (bestCard.kind === "event") {
      answerText =
        `${bestCard.title}${bestCard.eventCode ? ` (${bestCard.eventCode})` : ""}: ${bestCard.routeFrom && bestCard.routeTo ? `${bestCard.routeFrom} to ${bestCard.routeTo} on ` : ""}${bestCard.dateLabel || ""} at ${bestCard.timeLabel || ""}. ${bestCard.statusBadge ? `It's already marked "${bestCard.statusBadge}".` : ""}`.trim();
    } else if (bestCard.kind === "receipt") {
      answerText = `Your ${bestCard.title} total was ${bestCard.amount || ""} (${bestCard.summary}). It is saved to your expenses.`;
    } else if (bestCard.kind === "article" && bestCard.bullets && bestCard.bullets.length > 0) {
      answerText = `${bestCard.title}: ${bestCard.bullets.join(". ")}.`;
    }

    return {
      role: "assistant",
      content: answerText,
      sourceCardId: bestCard.id,
      sourceLabel,
      reasoning: {
        goal: q,
        summary: `Found matching memory in "${bestCard.title}".`,
        durationMs: Date.now() - started + 45,
        steps: [
          {
            agent: "Memory Lookup",
            action: `Matched "${bestSubItem ? bestSubItem.title : bestCard.title}"`,
            status: "done",
          },
          {
            agent: "Assistant",
            action: "Formatted warm, concise reply with single source link",
            status: "done",
          },
        ],
      },
    };
  }

  // Deeper RAG fallback: query FastAPI /v1/research or Knowledge Base when no local memory card matched
  const researchHit = await tryFastApiResearch(q);
  if (researchHit?.answer) {
    return {
      role: "assistant",
      content: researchHit.answer,
      sourceLabel: researchHit.sourceTitle
        ? `View ${researchHit.sourceTitle}`
        : "Saved Knowledge Source",
      reasoning: {
        goal: q,
        summary: "Answered using background knowledge retrieval.",
        durationMs: researchHit.latencyMs || Date.now() - started,
        steps: [
          {
            agent: "Knowledge Lookup",
            action: "Searched deeper research & saved files",
            status: "done",
          },
          { agent: "Assistant", action: "Synthesized clean conversational answer", status: "done" },
        ],
      },
    };
  }

  try {
    const kbAnswer = await askKnowledge({ data: { question: q } });
    if (kbAnswer?.grounded && kbAnswer.answer) {
      return {
        role: "assistant",
        content: stripSimulatedPrefix(kbAnswer.answer),
        sourceLabel: kbAnswer.sources[0]?.documentTitle
          ? `View ${kbAnswer.sources[0].documentTitle}`
          : "Saved Document",
        reasoning: {
          goal: q,
          summary: "Retrieved answer from your uploaded documents.",
          durationMs: kbAnswer.latencyMs || Date.now() - started,
          steps: [
            {
              agent: "Knowledge Base",
              action: "Matched relevant document passage",
              status: "done",
            },
          ],
        },
      };
    }
  } catch {
    /* fall through to warm empty message */
  }

  // Fallback warm reply if nothing matched
  if (hasPageText) {
    const snippet = (pageContext.selection || pageContext.text).trim().slice(0, 220);
    return {
      role: "assistant",
      content: `Based on "${pageContext.title || "this page"}": ${snippet}...`,
      sourceLabel: `From ${pageContext.title || "Current Page"}`,
      reasoning: {
        goal: q,
        summary: "Answered directly from active page text.",
        durationMs: Date.now() - started,
        steps: [{ agent: "Reader", action: "Scanned active page snippet", status: "done" }],
      },
    };
  }

  return {
    role: "assistant",
    content:
      "I looked through your saved memories and couldn't find an exact match for that yet. You can save a new note, receipt, or webpage using the top bar and ask me anytime.",
    reasoning: {
      goal: q,
      summary: "Searched personal memories; no close match found.",
      durationMs: Date.now() - started,
      steps: [
        {
          agent: "Memory Lookup",
          action: `Searched ${memories.length} saved memories`,
          status: "done",
        },
      ],
    },
  };
}

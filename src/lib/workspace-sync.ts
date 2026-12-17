/**
 * Shared Entity Extraction, Google Workspace 1-Click Action Execution,
 * and Real-Time Web <-> Chrome Extension Synchronization Bridge.
 */
import { useCallback, useEffect, useState } from "react";

import { domainOf, type PageContext } from "@/components/mindspace/page-context";
import { getApiBaseUrl, getAppBaseUrl, resolveRuntimeUrls } from "@/lib/env";

export type DetectedEntities = {
  emails: string[];
  dates: string[];
  times: string[];
  amounts: string[];
  merchant: string;
  actionItems: string[];
  suggestedServices: Array<"gmail" | "calendar" | "sheets" | "docs">;
};

export type SyncedCaptureItem = {
  id: string;
  url: string;
  title: string;
  domain: string;
  text: string;
  emails?: string[] | undefined;
  screenshot?: string | null | undefined;
  capturedAt: string;
  capturedVia: string;
  analysis?: Record<string, unknown> | null | undefined;
};

export type SyncedActionItem = {
  id: string;
  service: string;
  action: string;
  title: string;
  summary: string;
  status: "completed" | "simulated";
  webUrl?: string | null | undefined;
  payload?: Record<string, unknown> | undefined;
  createdAt: string;
};

export type ContextualChipAction = {
  id: "gmail" | "calendar" | "sheets" | "docs" | "summarize";
  label: string;
  icon: "mail" | "calendar" | "sheets" | "docs" | "sparkle";
};

export type PageCategory = "flight_event" | "invoice_receipt" | "article_doc";

export function classifyPageCategory(
  context: PageContext,
  entities: DetectedEntities,
): PageCategory {
  const hay =
    `${context.title}\n${context.url}\n${context.selection}\n${context.text}`.toLowerCase();
  if (
    /\b(invoice|receipt|bill|expense|payment|total\s+paid|gst|subtotal)\b/i.test(hay) &&
    !/\b(flight|boarding|airline|indigo|air\s*india|hotel|check-?in|meeting|itinerary)\b/i.test(hay)
  ) {
    return "invoice_receipt";
  }
  if (
    /\b(flight|booking|boarding|indigo|airline|airport|hotel|itinerary|meeting|appointment|event|webinar|calendar)\b/i.test(
      hay,
    ) ||
    entities.dates.length > 0 ||
    entities.times.length > 0
  ) {
    return "flight_event";
  }
  if (entities.amounts.length > 0) {
    return "invoice_receipt";
  }
  return "article_doc";
}

/** Returns ONLY 2 to 3 smart contextual chips for the captured page. */
export function getContextualActionChips(
  context: PageContext,
  entities: DetectedEntities,
): ContextualChipAction[] {
  const category = classifyPageCategory(context, entities);
  if (category === "flight_event") {
    return [
      { id: "gmail", label: "Draft Email", icon: "mail" },
      { id: "calendar", label: "Add to Calendar", icon: "calendar" },
      { id: "sheets", label: "Log to Sheets", icon: "sheets" },
    ];
  }
  if (category === "invoice_receipt") {
    return [
      { id: "sheets", label: "Log Expense", icon: "sheets" },
      { id: "gmail", label: "Send Receipt", icon: "mail" },
    ];
  }
  return [
    { id: "summarize", label: "Summarize", icon: "sparkle" },
    { id: "docs", label: "Save to Docs", icon: "docs" },
  ];
}

export type GoogleActionDrafts = {
  gmail: {
    to: string;
    subject: string;
    body: string;
  };
  calendar: {
    summary: string;
    date: string;
    time: string;
    description: string;
  };
  sheets: {
    merchant: string;
    amount: string;
    category: string;
    date: string;
  };
  docs: {
    title: string;
    body: string;
  };
};

const LOCAL_SYNC_KEY = "mindspace.workspace_sync.v1";

/** Extracts clean entities (emails, dates, times, amounts, tasks) from captured screen text. */
export function detectScreenEntities(context: PageContext): DetectedEntities {
  const combined = `${context.title}\n${context.selection}\n${context.text}`.trim();
  const domain = domainOf(context.url);

  const emailSet = new Set<string>(
    (context.emails || []).map((e) => e.trim().toLowerCase()).filter(Boolean),
  );
  const emailMatches = combined.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
  for (const m of emailMatches) {
    emailSet.add(m.toLowerCase());
    if (emailSet.size >= 6) break;
  }

  const dates = Array.from(
    new Set(
      combined.match(
        /\b(?:\d{4}-\d{2}-\d{2}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?|\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{4}|tomorrow|next week)\b/gi,
      ) || [],
    ),
  ).slice(0, 4);

  const times = Array.from(new Set(combined.match(/\b\d{1,2}:\d{2}\s?(?:AM|PM)?\b/gi) || [])).slice(
    0,
    4,
  );

  const amounts = Array.from(
    new Set(
      combined.match(
        /(?:[$₹€£]\s?\d+(?:,\d{3})*(?:\.\d{1,2})?|\b\d+(?:,\d{3})*(?:\.\d{2})?\s?(?:USD|EUR|GBP|INR)\b)/gi,
      ) || [],
    ),
  ).slice(0, 4);

  const actionItems = combined
    .split(/\r?\n|[.!?]\s+/)
    .map((line) => line.trim())
    .filter(
      (line) =>
        line.length >= 16 &&
        line.length <= 160 &&
        /\b(?:todo|follow[- ]?up|schedule|send|email|review|submit|pay|book|meeting|deadline|confirm|prepare)\b/i.test(
          line,
        ),
    )
    .slice(0, 4);

  const merchant =
    domain.split(".")[0]?.replace(/^./, (c) => c.toUpperCase()) ||
    context.title.split(/[|\-–]/)[0]?.trim() ||
    "Captured Page";

  const suggested: Array<"gmail" | "calendar" | "sheets" | "docs"> = ["gmail"];
  if (
    dates.length > 0 ||
    times.length > 0 ||
    /\b(meeting|call|event|flight|sync|demo)\b/i.test(combined)
  ) {
    suggested.push("calendar");
  }
  if (
    amounts.length > 0 ||
    /\b(invoice|receipt|total|price|expense|order|bill)\b/i.test(combined)
  ) {
    suggested.push("sheets");
  }
  suggested.push("docs");

  // Always keep all 4 cleanly ordered with highest-relevance services first
  for (const s of ["calendar", "sheets", "docs"] as const) {
    if (!suggested.includes(s)) suggested.push(s);
  }

  return {
    emails: Array.from(emailSet),
    dates,
    times,
    amounts,
    merchant,
    actionItems,
    suggestedServices: suggested,
  };
}

/** Auto-populates editable 1-click Google Workspace payloads from captured screen context. */
export function buildActionDrafts(
  context: PageContext,
  entities: DetectedEntities,
): GoogleActionDrafts {
  const title = context.title.trim() || domainOf(context.url) || "Captured Page";
  const domain = domainOf(context.url);
  const snippet = (context.selection || context.text || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 380);
  const recipient = entities.emails[0] || "aditya.yadav1.23cse@bmu.edu.in";

  const defaultDate =
    entities.dates[0] || new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const defaultTime = entities.times[0] || "10:00 AM";

  return {
    gmail: {
      to: recipient,
      subject: `Follow-up: ${title.slice(0, 72)}`,
      body: [
        `Hi,`,
        ``,
        `Sharing a quick follow-up from "${title}"${context.url ? ` (${context.url})` : ""}:`,
        ``,
        snippet || "Please review the captured details and confirm next steps.",
        ``,
        `Best regards,`,
      ].join("\n"),
    },
    calendar: {
      summary: title.slice(0, 90),
      date: defaultDate,
      time: defaultTime,
      description: `${snippet || "Scheduled from MindSpace capture"}${context.url ? `\n\nSource: ${context.url}` : ""}`,
    },
    sheets: {
      merchant: entities.merchant,
      amount: entities.amounts[0] || "$0.00",
      category: entities.amounts.length > 0 ? "Expenses & Invoices" : "Research Log",
      date: new Date().toISOString().slice(0, 10),
    },
    docs: {
      title: `Notes — ${title.slice(0, 80)}`,
      body: [
        `# ${title}`,
        context.url ? `Source: ${context.url}` : "",
        `Captured via MindSpace Alt+B`,
        "",
        snippet || "No page text captured.",
        ...(entities.actionItems.length > 0
          ? ["", "## Action Items", ...entities.actionItems.map((a) => `- ${a}`)]
          : []),
      ]
        .filter((l) => l !== undefined)
        .join("\n"),
    },
  };
}

function broadcastSyncUpdate() {
  try {
    if (typeof BroadcastChannel !== "undefined") {
      const ch = new BroadcastChannel("mindspace-sync");
      ch.postMessage({ type: "sync-updated", at: Date.now() });
      ch.close();
    }
  } catch {
    /* ignore */
  }
}

export async function pushSyncedCapture(capture: SyncedCaptureItem): Promise<void> {
  const { appUrl } = await resolveRuntimeUrls();
  try {
    await fetch(`${appUrl}/api/workspace-sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "capture", userId: "local-user", capture }),
    });
  } catch {
    /* local cache still updated */
  }
  broadcastSyncUpdate();
}

export async function pushSyncedAction(action: SyncedActionItem): Promise<void> {
  const { appUrl } = await resolveRuntimeUrls();
  try {
    await fetch(`${appUrl}/api/workspace-sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "action", userId: "local-user", action }),
    });
  } catch {
    /* local cache still updated */
  }
  broadcastSyncUpdate();
}

export async function executeWorkspaceGoogleAction(params: {
  service: "gmail" | "calendar" | "sheets" | "docs";
  drafts: GoogleActionDrafts;
  userId?: string;
}): Promise<{
  ok: boolean;
  simulated: boolean;
  title: string;
  summary: string;
  webUrl?: string | null;
  actionRecord: SyncedActionItem;
}> {
  const { appUrl } = await resolveRuntimeUrls();
  const userId = params.userId || "local-user";

  let rpcAction = "gmail.create_draft";
  let input: Record<string, unknown> = {};
  let title = "";
  let summary = "";

  if (params.service === "gmail") {
    rpcAction = "gmail.create_draft";
    input = {
      to: params.drafts.gmail.to,
      subject: params.drafts.gmail.subject,
      body: params.drafts.gmail.body,
    };
    title = `Gmail Draft: ${params.drafts.gmail.subject}`;
    summary = `To ${params.drafts.gmail.to}`;
  } else if (params.service === "calendar") {
    rpcAction = "calendar.create_event";
    const parsedDate = Date.parse(params.drafts.calendar.date);
    const baseMs = Number.isFinite(parsedDate) ? parsedDate : Date.now() + 86_400_000;
    const startIso = new Date(baseMs).toISOString();
    const endIso = new Date(baseMs + 3_600_000).toISOString();
    input = {
      summary: params.drafts.calendar.summary,
      description: params.drafts.calendar.description,
      start: startIso,
      end: endIso,
    };
    title = `Calendar Event: ${params.drafts.calendar.summary}`;
    summary = `${params.drafts.calendar.date} • ${params.drafts.calendar.time}`;
  } else if (params.service === "sheets") {
    rpcAction = "sheets.append";
    input = {
      spreadsheetId: "mindspace-expenses-sheet",
      range: "Expenses!A:E",
      values: [
        [
          params.drafts.sheets.date,
          params.drafts.sheets.merchant,
          params.drafts.sheets.amount,
          params.drafts.sheets.category,
          "MindSpace Capture",
        ],
      ],
    };
    title = `Sheets Row: ${params.drafts.sheets.merchant}`;
    summary = `${params.drafts.sheets.amount} • ${params.drafts.sheets.category}`;
  } else {
    rpcAction = "docs.create";
    input = {
      title: params.drafts.docs.title,
      body: params.drafts.docs.body,
    };
    title = `Google Doc: ${params.drafts.docs.title}`;
    summary = "Structured notes saved";
  }

  let simulated = false;
  let webUrl: string | null = null;

  try {
    const res = await fetch(`${appUrl}/api/google/oauth-callback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: rpcAction, input, userId }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      simulated?: boolean;
      result?: { webUrl?: string; htmlLink?: string };
      error?: string;
    };
    if (res.ok && data.ok) {
      simulated = Boolean(data.simulated);
      webUrl = data.result?.webUrl || data.result?.htmlLink || null;
    } else {
      simulated = true;
    }
  } catch {
    simulated = true;
  }

  const actionRecord: SyncedActionItem = {
    id: `act-${params.service}-${Date.now()}`,
    service: params.service,
    action: rpcAction,
    title,
    summary,
    status: simulated ? "simulated" : "completed",
    webUrl,
    payload: input,
    createdAt: new Date().toISOString(),
  };

  await pushSyncedAction(actionRecord);

  return {
    ok: true,
    simulated,
    title,
    summary,
    webUrl,
    actionRecord,
  };
}

/** Sends a previously prepared Gmail draft upon explicit user confirmation ([Send Draft]). */
export async function sendPreparedGmailDraft(params: {
  draftId?: string | undefined;
  to: string;
  subject: string;
  userId?: string;
}): Promise<{ ok: boolean; simulated: boolean; webUrl?: string | null }> {
  const { appUrl } = await resolveRuntimeUrls();
  const userId = params.userId || "local-user";
  let simulated = true;
  let webUrl: string | null = "https://mail.google.com/mail/u/0/#sent";

  try {
    const res = await fetch(`${appUrl}/api/google/oauth-callback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "gmail.send_draft",
        userId,
        input: { draftId: params.draftId, to: params.to, subject: params.subject },
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        ok?: boolean;
        simulated?: boolean;
        result?: { webUrl?: string };
      };
      simulated = Boolean(data.simulated ?? true);
      webUrl = data.result?.webUrl || webUrl;
    }
  } catch {
    /* fallback simulated */
  }

  await pushSyncedAction({
    id: `act-gmail-sent-${Date.now()}`,
    service: "gmail",
    action: "gmail.send_draft",
    title: `Sent Mail: ${params.subject}`,
    summary: `Delivered to ${params.to}`,
    status: simulated ? "simulated" : "completed",
    webUrl,
    createdAt: new Date().toISOString(),
  });

  return { ok: true, simulated, webUrl };
}

/** Executes any of the remaining 10 Google Workspace tools from the Apps Hub micro-drawer. */
export async function executeExtraGoogleApp(params: {
  serviceId:
    | "drive"
    | "meet"
    | "tasks"
    | "maps"
    | "chat"
    | "contacts"
    | "classroom"
    | "forms"
    | "youtube"
    | "slides";
  context: PageContext;
  userId?: string;
}): Promise<{
  ok: boolean;
  simulated: boolean;
  pillText: string;
  ctaLabel: string;
  webUrl: string;
  actionRecord: SyncedActionItem;
}> {
  const { appUrl } = await resolveRuntimeUrls();
  const title = params.context.title.trim() || domainOf(params.context.url) || "Captured Page";
  const snippet = (params.context.selection || params.context.text || "").slice(0, 300);

  const actionSpec: Record<
    typeof params.serviceId,
    { rpc: string; pill: string; cta: string; fallbackUrl: string; input: Record<string, unknown> }
  > = {
    drive: {
      rpc: "drive.save_file",
      pill: `Saved "${title.slice(0, 32)}" to Google Drive`,
      cta: "Open Drive",
      fallbackUrl: "https://drive.google.com/",
      input: {
        name: `${title.slice(0, 40)}.txt`,
        content: snippet || title,
        mimeType: "text/plain",
      },
    },
    meet: {
      rpc: "meet.create_space",
      pill: `Created instant Google Meet room for "${title.slice(0, 28)}"`,
      cta: "Join Meet",
      fallbackUrl: "https://meet.google.com/",
      input: { topic: title },
    },
    tasks: {
      rpc: "tasks.create",
      pill: `Added task: Follow up on "${title.slice(0, 30)}"`,
      cta: "View Tasks",
      fallbackUrl: "https://tasks.google.com/",
      input: { title: `Follow up: ${title}`, notes: snippet },
    },
    maps: {
      rpc: "maps.places",
      pill: `Looked up route & location for "${title.slice(0, 28)}"`,
      cta: "Open Maps",
      fallbackUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(title)}`,
      input: { query: title },
    },
    chat: {
      rpc: "chat.send",
      pill: `Prepared update for Google Chat spaces`,
      cta: "Open Chat",
      fallbackUrl: "https://chat.google.com/",
      input: { text: `Summary of ${title}: ${snippet.slice(0, 120)}` },
    },
    contacts: {
      rpc: "contacts.search",
      pill: `Synced recipient contacts from Google Contacts`,
      cta: "Open Contacts",
      fallbackUrl: "https://contacts.google.com/",
      input: { query: domainOf(params.context.url) || "Aditya" },
    },
    classroom: {
      rpc: "classroom.courses",
      pill: `Checked active courses in Google Classroom`,
      cta: "Open Classroom",
      fallbackUrl: "https://classroom.google.com/",
      input: {},
    },
    forms: {
      rpc: "forms.create",
      pill: `Created survey form for "${title.slice(0, 28)}"`,
      cta: "Open Forms",
      fallbackUrl: "https://docs.google.com/forms/",
      input: { title: `Feedback — ${title}` },
    },
    youtube: {
      rpc: "youtube.search",
      pill: `Found related explainers on YouTube`,
      cta: "Watch on YouTube",
      fallbackUrl: `https://www.youtube.com/results?search_query=${encodeURIComponent(title)}`,
      input: { query: title },
    },
    slides: {
      rpc: "slides.create",
      pill: `Drafted presentation deck "${title.slice(0, 28)}"`,
      cta: "Open Slides",
      fallbackUrl: "https://docs.google.com/presentation/",
      input: { title: `${title} — Deck` },
    },
  };

  const spec = actionSpec[params.serviceId];
  let simulated = true;
  let webUrl = spec.fallbackUrl;

  try {
    const res = await fetch(`${appUrl}/api/google/oauth-callback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: spec.rpc,
        userId: params.userId || "local-user",
        input: spec.input,
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        ok?: boolean;
        simulated?: boolean;
        result?: { webUrl?: string; webViewLink?: string; meetingUri?: string };
      };
      simulated = Boolean(data.simulated ?? true);
      webUrl = data.result?.webUrl || data.result?.meetingUri || data.result?.webViewLink || webUrl;
    }
  } catch {
    /* fallback simulated */
  }

  const actionRecord: SyncedActionItem = {
    id: `act-${params.serviceId}-${Date.now()}`,
    service: params.serviceId,
    action: spec.rpc,
    title: spec.pill,
    summary: spec.cta,
    status: simulated ? "simulated" : "completed",
    webUrl,
    createdAt: new Date().toISOString(),
  };

  await pushSyncedAction(actionRecord);

  return {
    ok: true,
    simulated,
    pillText: spec.pill,
    ctaLabel: spec.cta,
    webUrl,
    actionRecord,
  };
}

/** Real-time hook subscribing to synced Chrome Extension captures & Google Workspace actions. */
export function useWorkspaceSync(userId = "local-user") {
  const [captures, setCaptures] = useState<SyncedCaptureItem[]>([]);
  const [actions, setActions] = useState<SyncedActionItem[]>([]);
  const [syncing, setSyncing] = useState(false);

  const refresh = useCallback(async () => {
    setSyncing(true);
    try {
      const { appUrl, apiUrl } = await resolveRuntimeUrls();
      const res = await fetch(`${appUrl}/api/workspace-sync?userId=${encodeURIComponent(userId)}`);
      if (res.ok) {
        const data = (await res.json()) as {
          ok?: boolean;
          captures?: SyncedCaptureItem[];
          actions?: SyncedActionItem[];
        };
        const nextCaptures = Array.isArray(data.captures) ? data.captures : [];
        const nextActions = Array.isArray(data.actions) ? data.actions : [];

        // Also check FastAPI latest context in case an external capture arrived directly
        try {
          const ctxRes = await fetch(`${apiUrl}/v1/context/latest`, {
            headers: { "X-MindSpace-Client": "local" },
          });
          if (ctxRes.ok) {
            const ctxData = (await ctxRes.json()) as {
              context?: {
                title?: string;
                url?: string;
                domain?: string;
                text?: string;
                captured_at?: string;
              };
            };
            if (ctxData.context?.text) {
              const dup = nextCaptures.some(
                (c) =>
                  c.url && c.url === ctxData.context?.url && c.title === ctxData.context?.title,
              );
              if (!dup) {
                nextCaptures.unshift({
                  id: `api-ctx-${ctxData.context.url || "latest"}`,
                  url: ctxData.context.url || "",
                  title: ctxData.context.title || "Captured Tab",
                  domain: ctxData.context.domain || domainOf(ctxData.context.url || ""),
                  text: ctxData.context.text,
                  capturedAt: ctxData.context.captured_at || new Date().toISOString(),
                  capturedVia: "alt+b",
                });
              }
            }
          }
        } catch {
          /* FastAPI optional */
        }

        setCaptures(nextCaptures);
        setActions(nextActions);

        try {
          window.localStorage.setItem(
            LOCAL_SYNC_KEY,
            JSON.stringify({
              captures: nextCaptures.slice(0, 20),
              actions: nextActions.slice(0, 30),
            }),
          );
        } catch {
          /* ignore */
        }
      }
    } catch {
      try {
        const cached = window.localStorage.getItem(LOCAL_SYNC_KEY);
        if (cached) {
          const parsed = JSON.parse(cached) as {
            captures?: SyncedCaptureItem[];
            actions?: SyncedActionItem[];
          };
          if (parsed.captures) setCaptures(parsed.captures);
          if (parsed.actions) setActions(parsed.actions);
        }
      } catch {
        /* ignore */
      }
    } finally {
      setSyncing(false);
    }
  }, [userId]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 2500);
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);

    let ch: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        ch = new BroadcastChannel("mindspace-sync");
        ch.onmessage = () => void refresh();
      }
    } catch {
      /* ignore */
    }

    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      ch?.close();
    };
  }, [refresh]);

  return {
    captures,
    actions,
    syncing,
    refresh,
    apiUrl: getApiBaseUrl(),
    appUrl: getAppBaseUrl(),
  };
}

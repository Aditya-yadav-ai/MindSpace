import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Calendar,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  FileText,
  Globe,
  LoaderCircle,
  Mail,
  Mic,
  Paperclip,
  Send,
  Sparkles,
} from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";

import {
  AppsHubDrawer,
  GeminiConfirmationPill,
  GeminiSettingsModal,
  MemorySearchDrawer,
  type ExtraAppId,
  type GeminiActionCardData,
} from "@/components/mindspace/GeminiDrawers";
import { GeminiRail } from "@/components/mindspace/GeminiRail";
import { domainOf, usePageContext } from "@/components/mindspace/page-context";
import {
  analyzeUploadedImageToMemory,
  executeCompanionSmartAction,
  queryCompanionMemories,
  useMemoryStream,
  type CompanionMessage,
} from "@/lib/memory-items";
import { extractPdfTextInBrowser } from "@/lib/pdf-browser";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import {
  buildActionDrafts,
  detectScreenEntities,
  executeExtraGoogleApp,
  executeWorkspaceGoogleAction,
  getContextualActionChips,
  pushSyncedCapture,
  sendPreparedGmailDraft,
  useWorkspaceSync,
} from "@/lib/workspace-sync";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 60_000, retry: 1 },
  },
});

type SidePanelFeedItem = CompanionMessage & {
  actionCard?: GeminiActionCardData | undefined;
};

export function MindSpaceSidePanelApp() {
  return (
    <QueryClientProvider client={queryClient}>
      <SidePanelShell />
    </QueryClientProvider>
  );
}

function SidePanelShell() {
  useTheme();
  const page = usePageContext();
  const { memories, addMemory } = useMemoryStream();
  const { captures, refresh } = useWorkspaceSync("local-user");

  const [bannerCollapsed, setBannerCollapsed] = useState(false);
  const [aiActive, setAiActive] = useState(false);
  const [lastActionSummary, setLastActionSummary] = useState<string | undefined>(undefined);
  const [activePopover, setActivePopover] = useState<
    "activity" | "apps" | "search" | "settings" | "profile" | null
  >(null);
  const [busyApp, setBusyApp] = useState<ExtraAppId | null>(null);
  const [listening, setListening] = useState(false);

  const [feed, setFeed] = useState<SidePanelFeedItem[]>([]);
  const [input, setInput] = useState("");
  const chatEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [feed]);

  const domain = domainOf(page.context.url) || "active tab";
  const pageTitle = page.context.title.trim() || "Ready to capture";
  const hasCaptured = Boolean(
    page.screenshot || page.context.title || page.context.text || page.context.url,
  );

  const entities = detectScreenEntities(page.context);
  const drafts = buildActionDrafts(page.context, entities);
  const contextualChips = getContextualActionChips(page.context, entities);

  async function handleCaptureTab() {
    if (aiActive) return;
    setAiActive(true);
    setLastActionSummary("Capturing screen & page context...");
    try {
      if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
        await new Promise<void>((resolve) => {
          chrome.runtime.sendMessage(
            { type: "MINDSPACE_CAPTURE_SCREENSHOT" },
            (res?: {
              ok?: boolean;
              data?: {
                title?: string;
                url?: string;
                captured_at?: string;
                textContext?: { text?: string; selection?: string; emails?: string[] };
              };
            }) => {
              if (res?.ok && res.data) {
                page.update({
                  title: res.data.title || page.context.title,
                  url: res.data.url || page.context.url,
                  text: res.data.textContext?.text || page.context.text,
                  selection: res.data.textContext?.selection || page.context.selection,
                  emails: res.data.textContext?.emails || page.context.emails,
                  capturedVia: "alt+b",
                  capturedAt: res.data.captured_at || new Date().toISOString(),
                });
              }
              resolve();
            },
          );
        });
      } else {
        const previewCapture = {
          id: `cap-${Date.now()}`,
          title: page.context.title || "Goa Flight Booking",
          url: page.context.url || "https://indigo.in/booking",
          domain: domainOf(page.context.url || "https://indigo.in/booking") || "indigo.in",
          text:
            page.context.text ||
            "IndiGo Flight 6E-2124 · Delhi to Goa · 14 Dec, 12:30 PM · Total ₹24,500 INR · Receipt to aditya.yadav1.23cse@bmu.edu.in. Check-in baggage allowance 15 kg.",
          emails: ["aditya.yadav1.23cse@bmu.edu.in"],
          capturedAt: new Date().toISOString(),
          capturedVia: "alt+b",
        };
        page.update({
          title: previewCapture.title,
          url: previewCapture.url,
          text: previewCapture.text,
          emails: previewCapture.emails,
          capturedVia: "alt+b",
          capturedAt: previewCapture.capturedAt,
        });
        void pushSyncedCapture(previewCapture);
      }
      setBannerCollapsed(false);
      setLastActionSummary(`Captured "${page.context.title || "active screen"}"`);
      void refresh();
    } finally {
      setAiActive(false);
    }
  }

  async function handleRunGoogleService(service: "gmail" | "calendar" | "sheets" | "docs") {
    if (aiActive) return;
    setAiActive(true);
    setActivePopover(null);
    setLastActionSummary(`Running ${service.toUpperCase()} agent...`);

    try {
      const res = await executeWorkspaceGoogleAction({
        service,
        drafts,
        userId: "local-user",
      });

      const payload = res.actionRecord.payload || {};
      const draftId = typeof payload["draftId"] === "string" ? payload["draftId"] : undefined;

      let card: GeminiActionCardData;
      if (service === "gmail") {
        card = {
          service: "gmail",
          headline: `Draft ready for ${drafts.gmail.to}`,
          subline: drafts.gmail.subject,
          ctaLabel: "Send Draft",
          secondaryAction: "send_draft",
          webUrl: res.webUrl,
          simulated: res.simulated,
          draftPayload: {
            draftId,
            to: drafts.gmail.to,
            subject: drafts.gmail.subject,
          },
        };
      } else if (service === "calendar") {
        card = {
          service: "calendar",
          headline: `Event scheduled: ${drafts.calendar.summary} • ${drafts.calendar.date}, ${drafts.calendar.time}`,
          ctaLabel: "View in Calendar",
          webUrl: res.webUrl || "https://calendar.google.com/",
          simulated: res.simulated,
        };
      } else if (service === "sheets") {
        card = {
          service: "sheets",
          headline: `Logged ${drafts.sheets.amount} to Expenses`,
          subline: `${drafts.sheets.merchant} · ${drafts.sheets.category}`,
          ctaLabel: "View Sheet",
          webUrl: res.webUrl || "https://docs.google.com/spreadsheets/",
          simulated: res.simulated,
        };
      } else {
        card = {
          service: "docs",
          headline: `Saved "${drafts.docs.title}" to Docs`,
          ctaLabel: "Open in Docs",
          webUrl: res.webUrl || "https://docs.google.com/document/",
          simulated: res.simulated,
        };
      }

      setFeed((prev) => [
        ...prev,
        {
          id: `act-${Date.now()}`,
          role: "assistant",
          content: "",
          createdAt: new Date().toISOString(),
          actionCard: card,
        },
      ]);
      setLastActionSummary(card.headline);
      void refresh();
    } finally {
      setAiActive(false);
    }
  }

  async function handleRunExtraApp(appId: ExtraAppId) {
    if (aiActive) return;
    setBusyApp(appId);
    setAiActive(true);
    setLastActionSummary(`Connecting ${appId}...`);
    try {
      const res = await executeExtraGoogleApp({
        serviceId: appId,
        context: page.context,
        userId: "local-user",
      });
      setActivePopover(null);
      setFeed((prev) => [
        ...prev,
        {
          id: `ext-${Date.now()}`,
          role: "assistant",
          content: "",
          createdAt: new Date().toISOString(),
          actionCard: {
            service: appId,
            headline: res.pillText,
            ctaLabel: res.ctaLabel,
            webUrl: res.webUrl,
            simulated: res.simulated,
          },
        },
      ]);
      setLastActionSummary(res.pillText);
      void refresh();
    } finally {
      setBusyApp(null);
      setAiActive(false);
    }
  }

  async function handleSummarizeChip() {
    if (aiActive) return;
    setAiActive(true);
    setLastActionSummary("Summarizing captured page...");
    setFeed((prev) => [
      ...prev,
      {
        id: `u-${Date.now()}`,
        role: "user",
        content: "Summarize this page",
        createdAt: new Date().toISOString(),
      },
    ]);
    try {
      const res = await executeCompanionSmartAction("summarize", page.context);
      const saved = addMemory(res.memory);
      const reply =
        saved.bullets && saved.bullets.length > 0
          ? `• ${saved.bullets.join("\n• ")}`
          : saved.summary;
      setFeed((prev) => [
        ...prev,
        {
          id: `a-${Date.now() + 1}`,
          role: "assistant",
          content: reply,
          createdAt: new Date().toISOString(),
        },
      ]);
      setLastActionSummary(`Summarized "${pageTitle}"`);
    } finally {
      setAiActive(false);
    }
  }

  async function handleSendChat(e: FormEvent) {
    e.preventDefault();
    const q = input.trim();
    if (!q || aiActive) return;
    setInput("");
    setAiActive(true);
    setLastActionSummary(`Answering "${q.slice(0, 36)}"...`);

    setFeed((prev) => [
      ...prev,
      {
        id: `u-${Date.now()}`,
        role: "user",
        content: q,
        createdAt: new Date().toISOString(),
      },
    ]);

    try {
      const reply = await queryCompanionMemories(q, memories, page.context);
      setFeed((prev) => [
        ...prev,
        {
          ...reply,
          id: `a-${Date.now() + 1}`,
          createdAt: new Date().toISOString(),
        },
      ]);
      setLastActionSummary("Answered from captured context");
    } finally {
      setAiActive(false);
    }
  }

  async function handleClipUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setAiActive(true);
    setLastActionSummary(`Processing "${file.name}"...`);

    try {
      if (file.type.startsWith("image/")) {
        const reader = new FileReader();
        reader.onload = async () => {
          if (typeof reader.result !== "string") return;
          const mem = await analyzeUploadedImageToMemory(reader.result, file.name, page.context);
          addMemory(mem);
          page.update({
            title: mem.title,
            text: mem.summary,
            capturedVia: "upload",
            capturedAt: new Date().toISOString(),
          });
          setFeed((prev) => [
            ...prev,
            {
              id: `img-${Date.now()}`,
              role: "assistant",
              content: `Analyzed "${mem.title}": ${mem.summary}`,
              createdAt: new Date().toISOString(),
            },
          ]);
          setLastActionSummary(`Analyzed "${mem.title}"`);
          setAiActive(false);
        };
        reader.readAsDataURL(file);
        return;
      }

      const text =
        file.name.toLowerCase().endsWith(".pdf") || file.type === "application/pdf"
          ? await extractPdfTextInBrowser(file)
          : await file.text();
      if (text.trim()) {
        page.update({
          title: file.name,
          url: `file://${file.name}`,
          text: text.slice(0, 60_000),
          capturedVia: "file",
          capturedAt: new Date().toISOString(),
        });
        setFeed((prev) => [
          ...prev,
          {
            id: `doc-${Date.now()}`,
            role: "assistant",
            content: `Added "${file.name}" to active context. Ask anything about it below.`,
            createdAt: new Date().toISOString(),
          },
        ]);
        setLastActionSummary(`Indexed "${file.name}"`);
      }
    } finally {
      setAiActive(false);
      e.target.value = "";
    }
  }

  function handleVoiceInput() {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onend: () => void;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onend: () => void;
        start: () => void;
      };
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setInput((prev) => prev || "Summarize this page");
      return;
    }
    const rec = new SpeechRec();
    rec.lang = "en-US";
    setListening(true);
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || "";
      if (transcript) setInput(transcript);
    };
    rec.onend = () => setListening(false);
    rec.start();
  }

  return (
    <div className="flex h-dvh min-h-0 overflow-hidden bg-background font-body text-foreground">
      {/* Slim 56px Gemini Vertical Icon Rail */}
      <GeminiRail
        aiActive={aiActive}
        hasCapture={hasCaptured}
        activePopover={activePopover}
        lastActionSummary={lastActionSummary}
        userInitial="A"
        onToggleActivityTooltip={() =>
          setActivePopover((curr) => (curr === "activity" ? null : "activity"))
        }
        onTriggerCapture={() => void handleCaptureTab()}
        onTriggerService={(svc) => void handleRunGoogleService(svc)}
        onTogglePopover={(id) => setActivePopover((curr) => (curr === id ? null : id))}
      />

      {/* Right Main Open Gemini Canvas */}
      <div className="relative flex min-w-0 flex-1 min-h-0 flex-col">
        {/* Thin Collapsible Screen Context Banner */}
        <header className="shrink-0 border-b border-border/80 bg-card/50 px-3 py-2 backdrop-blur-sm">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              {page.screenshot ? (
                <div className="relative size-6 shrink-0 overflow-hidden rounded-md border border-border">
                  <img
                    src={page.screenshot}
                    alt={pageTitle}
                    className="h-full w-full scale-105 object-cover blur-[0.6px]"
                  />
                </div>
              ) : (
                <div className="grid size-6 shrink-0 place-items-center rounded-md border border-border bg-secondary">
                  <Globe className="size-3.5 text-indigo-400" />
                </div>
              )}

              <p className="min-w-0 flex-1 truncate text-[12px] font-medium text-foreground">
                {pageTitle} <span className="text-muted-foreground">• {domain}</span>
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleCaptureTab()}
                className={cn(
                  "rounded-full px-2 py-0.5 text-[10px] font-medium transition-colors",
                  hasCaptured
                    ? "bg-emerald-500/15 text-emerald-400"
                    : "bg-indigo-500/15 text-indigo-400 hover:bg-indigo-500/25",
                )}
              >
                {hasCaptured ? "✓ Captured" : "Alt + B"}
              </button>

              <button
                type="button"
                onClick={() => setBannerCollapsed((v) => !v)}
                aria-label="Toggle screen context details"
                className="rounded-md p-0.5 text-muted-foreground hover:text-foreground"
              >
                {bannerCollapsed ? (
                  <ChevronDown className="size-3.5" />
                ) : (
                  <ChevronUp className="size-3.5" />
                )}
              </button>
            </div>
          </div>

          {!bannerCollapsed && page.context.text && (
            <p className="mt-1.5 line-clamp-1 pl-8 text-[11px] text-muted-foreground">
              {page.context.selection || page.context.text}
            </p>
          )}
        </header>

        {/* Breathing Conversational Feed */}
        <div className="scrollbar-slim flex-1 min-h-0 space-y-3 overflow-y-auto px-3.5 py-4">
          {feed.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center px-3 text-center">
              <div className="grid size-10 place-items-center rounded-2xl border border-indigo-400/25 bg-indigo-500/10 text-indigo-400">
                <Sparkles className="size-5" />
              </div>
              <p className="mt-3 text-[13.5px] font-medium text-foreground">
                MindSpace is ready on {domain}
              </p>
              <p className="mt-1 max-w-[240px] text-[11.5px] leading-relaxed text-muted-foreground">
                Pick a suggestion below or ask anything about this page.
              </p>
            </div>
          ) : (
            feed.map((item) => (
              <div key={item.id} className="space-y-1.5">
                {item.content && (
                  <div
                    className={
                      item.role === "user"
                        ? "ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-primary px-3.5 py-2 text-[12.5px] text-primary-foreground"
                        : "mr-auto max-w-[92%] whitespace-pre-wrap rounded-2xl rounded-bl-sm border border-border bg-card/80 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-foreground"
                    }
                  >
                    {item.content}
                  </div>
                )}

                {item.actionCard && (
                  <GeminiConfirmationPill
                    card={item.actionCard}
                    onSendDraft={async (draft) => {
                      await sendPreparedGmailDraft({ ...draft, userId: "local-user" });
                      setLastActionSummary(`Sent Gmail draft to ${draft.to}`);
                      void refresh();
                    }}
                  />
                )}
              </div>
            ))
          )}
          <div ref={chatEndRef} />
        </div>

        {/* Bottom Dock: 2-3 Contextual Floating Action Chips + Rounded Gemini Input Bar */}
        <div className="shrink-0 space-y-2 border-t border-border/60 bg-background/95 px-3 pb-3 pt-2.5">
          {/* Contextual Floating Action Pills (2 to 3 max) */}
          <div className="flex flex-wrap items-center gap-1.5">
            {contextualChips.map((chip) => {
              const Icon =
                chip.icon === "mail"
                  ? Mail
                  : chip.icon === "calendar"
                    ? Calendar
                    : chip.icon === "sheets"
                      ? FileSpreadsheet
                      : chip.icon === "docs"
                        ? FileText
                        : Sparkles;
              const tint =
                chip.icon === "mail"
                  ? "text-[#EA4335]"
                  : chip.icon === "calendar"
                    ? "text-[#6366F1]"
                    : chip.icon === "sheets"
                      ? "text-[#10B981]"
                      : chip.icon === "docs"
                        ? "text-sky-400"
                        : "text-indigo-400";

              return (
                <button
                  key={chip.id}
                  type="button"
                  disabled={aiActive}
                  onClick={() => {
                    if (chip.id === "summarize") {
                      void handleSummarizeChip();
                    } else {
                      void handleRunGoogleService(chip.id);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-foreground transition-colors hover:border-primary/40 hover:bg-accent disabled:opacity-50"
                >
                  <Icon className={cn("size-3", tint)} />
                  <span>{chip.label}</span>
                </button>
              );
            })}
          </div>

          {/* Rounded Input Bar */}
          <form
            onSubmit={(e) => void handleSendChat(e)}
            className="flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 shadow-sm focus-within:border-primary/60"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.txt,.md,.csv,image/*"
              onChange={(e) => void handleClipUpload(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Attach PDF, note, or image"
              className="grid size-6 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <Paperclip className="size-3.5" />
            </button>

            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask MindSpace about this page... (e.g. luggage policy)"
              className="min-w-0 flex-1 bg-transparent text-[12px] text-foreground placeholder:text-muted-foreground outline-none"
            />

            <button
              type="button"
              onClick={handleVoiceInput}
              title="Voice prompt"
              className={cn(
                "grid size-6 shrink-0 place-items-center rounded-full transition-colors",
                listening
                  ? "bg-rose-500/20 text-rose-400"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <Mic className="size-3.5" />
            </button>

            <button
              type="submit"
              disabled={!input.trim() || aiActive}
              aria-label="Send message"
              className="grid size-6 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-40"
            >
              {aiActive ? (
                <LoaderCircle className="size-3 animate-spin" />
              ) : (
                <Send className="size-3" />
              )}
            </button>
          </form>
        </div>
      </div>

      {/* Micro-Drawers Triggered Only From Rail Icons */}
      <AppsHubDrawer
        open={activePopover === "apps"}
        busyApp={busyApp}
        onSelectApp={(appId) => void handleRunExtraApp(appId)}
        onClose={() => setActivePopover(null)}
      />

      <MemorySearchDrawer
        open={activePopover === "search"}
        captures={captures}
        onSelectCapture={(cap) => {
          page.update({
            title: cap.title,
            url: cap.url,
            text: cap.text,
            emails: cap.emails,
            capturedVia: cap.capturedVia,
            capturedAt: cap.capturedAt,
          });
        }}
        onDocumentIndexed={(docTitle, text) => {
          page.update({ title: docTitle, text: text.slice(0, 60_000), capturedVia: "file" });
          setFeed((prev) => [
            ...prev,
            {
              id: `kb-${Date.now()}`,
              role: "assistant",
              content: `Indexed "${docTitle}" cleanly in browser memory.`,
              createdAt: new Date().toISOString(),
            },
          ]);
        }}
        onClose={() => setActivePopover(null)}
      />

      <GeminiSettingsModal
        open={activePopover === "settings"}
        userEmail="aditya.yadav1.23cse@bmu.edu.in"
        userName="Aditya Yadav"
        onClose={() => setActivePopover(null)}
      />

      {activePopover === "profile" && (
        <div className="fixed inset-0 z-40" onClick={() => setActivePopover(null)}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute bottom-4 left-16 z-50 w-60 rounded-2xl border border-border bg-card p-3.5 shadow-2xl"
          >
            <p className="text-[13px] font-semibold text-foreground">Aditya Yadav</p>
            <p className="truncate text-[11px] text-muted-foreground">
              aditya.yadav1.23cse@bmu.edu.in
            </p>
            <p className="mt-2 inline-flex rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10px] font-medium text-indigo-400">
              MindSpace Personal
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

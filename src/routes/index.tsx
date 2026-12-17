import { createFileRoute } from "@tanstack/react-router";
import type { Session } from "@supabase/supabase-js";
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  Globe,
  KeyRound,
  LoaderCircle,
  Lock,
  Mail,
  Mic,
  Paperclip,
  Send,
  Sparkles,
  User,
  X,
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
import { domainOf, type PageContext } from "@/components/mindspace/page-context";
import { MindSpaceLogo } from "@/components/mindspace/TopCommandBar";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { loadClientSession } from "@/lib/auth-client";
import { authForgotPassword, authResetPassword } from "@/lib/auth.functions";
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
  type SyncedCaptureItem,
} from "@/lib/workspace-sync";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "MindSpace — AI Workspace" },
      {
        name: "description",
        content: "Ultra-minimal AI browser assistant and personal Google Workspace companion.",
      },
    ],
  }),
  component: MindSpaceApp,
});

type AuthMode = "signin" | "signup" | "forgot" | "reset";

type CanvasFeedItem = CompanionMessage & {
  actionCard?: GeminiActionCardData | undefined;
};

const SEED_PREVIEW_CAPTURES: SyncedCaptureItem[] = [
  {
    id: "seed-indigo-goa",
    title: "Goa Flight Booking",
    url: "https://indigo.in/booking",
    domain: "indigo.in",
    text: "IndiGo Flight 6E-2124 · Delhi to Goa · 14 Dec, 12:30 PM · Total ₹24,500 INR · Receipt to aditya.yadav1.23cse@bmu.edu.in · Baggage 15 kg check-in.",
    emails: ["aditya.yadav1.23cse@bmu.edu.in"],
    capturedAt: new Date().toISOString(),
    capturedVia: "alt+b",
  },
];

function getGreetingPeriod(): string {
  const hr = new Date().getHours();
  if (hr < 12) return "morning";
  if (hr < 17) return "afternoon";
  return "evening";
}

export function MindSpaceApp() {
  const [session, setSession] = useState<Session | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  useEffect(() => {
    void (async () => {
      await loadClientSession().catch(() => null);
      const { data } = await supabase.auth.getSession();
      if (data.session) setSession(data.session);
    })();

    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  return (
    <>
      <GeminiWebWorkspace session={session} onOpenAuthModal={() => setAuthModalOpen(true)} />

      {authModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          onClick={() => setAuthModalOpen(false)}
        >
          <div className="relative w-full max-w-md" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setAuthModalOpen(false)}
              aria-label="Close sign in"
              className="absolute right-4 top-4 z-10 rounded-lg p-1.5 text-muted-foreground hover:text-foreground"
            >
              <X className="size-4" />
            </button>
            <AuthScreen
              compact
              onAuthenticated={(next) => {
                setSession(next);
                setAuthModalOpen(false);
              }}
              onEnterDemo={() => setAuthModalOpen(false)}
            />
          </div>
        </div>
      )}
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* Gemini-Style Open Canvas Web Workspace                                     */
/* -------------------------------------------------------------------------- */

function GeminiWebWorkspace({
  session,
  onOpenAuthModal,
}: {
  session: Session | null;
  onOpenAuthModal: () => void;
}) {
  useTheme();
  const { captures, actions, refresh } = useWorkspaceSync("local-user");
  const { memories, addMemory } = useMemoryStream();

  const [selectedCaptureId, setSelectedCaptureId] = useState<string | null>(null);
  const [aiActive, setAiActive] = useState(false);
  const [lastActionSummary, setLastActionSummary] = useState<string | undefined>(undefined);
  const [activePopover, setActivePopover] = useState<
    "activity" | "apps" | "search" | "settings" | "profile" | null
  >(null);
  const [busyApp, setBusyApp] = useState<ExtraAppId | null>(null);
  const [listening, setListening] = useState(false);
  const [quickCaptureOpen, setQuickCaptureOpen] = useState(false);
  const [quickTitle, setQuickTitle] = useState("");
  const [quickText, setQuickText] = useState("");

  const [feed, setFeed] = useState<CanvasFeedItem[]>([]);
  const [input, setInput] = useState("");
  const chatEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const userEmail = session?.user?.email || "aditya.yadav1.23cse@bmu.edu.in";
  const userName = String(
    session?.user?.user_metadata?.["full_name"] ||
      session?.user?.email?.split("@")[0] ||
      "Aditya Yadav",
  );
  const firstName = userName.split(" ")[0] || "Aditya";
  const userInitial = firstName[0]?.toUpperCase() || "A";

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("view") === "accounts" || params.get("google")) {
      setActivePopover("settings");
    }
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [feed]);

  const visibleCaptures = captures.length > 0 ? captures : SEED_PREVIEW_CAPTURES;
  const activeCapture =
    visibleCaptures.find((c) => c.id === selectedCaptureId) || visibleCaptures[0];

  const activeContext: PageContext = {
    title: activeCapture.title,
    url: activeCapture.url,
    selection: "",
    text: activeCapture.text,
    emails: activeCapture.emails,
    capturedVia: activeCapture.capturedVia,
    capturedAt: activeCapture.capturedAt,
  };

  const entities = detectScreenEntities(activeContext);
  const drafts = buildActionDrafts(activeContext, entities);
  const contextualChips = getContextualActionChips(activeContext, entities);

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
          draftPayload: { draftId, to: drafts.gmail.to, subject: drafts.gmail.subject },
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
    setLastActionSummary(`Running ${appId}...`);
    try {
      const res = await executeExtraGoogleApp({
        serviceId: appId,
        context: activeContext,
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
    setLastActionSummary(`Summarizing "${activeCapture.title}"...`);
    setFeed((prev) => [
      ...prev,
      {
        id: `u-${Date.now()}`,
        role: "user",
        content: `Summarize "${activeCapture.title}"`,
        createdAt: new Date().toISOString(),
      },
    ]);
    try {
      const res = await executeCompanionSmartAction("summarize", activeContext);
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
      setLastActionSummary(`Summarized "${activeCapture.title}"`);
    } finally {
      setAiActive(false);
    }
  }

  async function handleCommandSubmit(e: FormEvent) {
    e.preventDefault();
    const q = input.trim();
    if (!q || aiActive) return;
    setInput("");
    setAiActive(true);
    setLastActionSummary(`Thinking on "${q.slice(0, 32)}"...`);

    setFeed((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: "user", content: q, createdAt: new Date().toISOString() },
    ]);

    try {
      const reply = await queryCompanionMemories(q, memories, activeContext);
      setFeed((prev) => [
        ...prev,
        { ...reply, id: `a-${Date.now() + 1}`, createdAt: new Date().toISOString() },
      ]);
      setLastActionSummary("Response ready");
    } finally {
      setAiActive(false);
    }
  }

  async function handleQuickCaptureSubmit(e: FormEvent) {
    e.preventDefault();
    const text = quickText.trim();
    if (!text) return;
    const item: SyncedCaptureItem = {
      id: `cap-${Date.now()}`,
      title: quickTitle.trim() || "New Screen Capture",
      url: "https://workspace.mindspace.app/capture",
      domain: "mindspace.app",
      text,
      capturedAt: new Date().toISOString(),
      capturedVia: "manual",
    };
    await pushSyncedCapture(item);
    setSelectedCaptureId(item.id);
    setQuickTitle("");
    setQuickText("");
    setQuickCaptureOpen(false);
    setLastActionSummary(`Captured "${item.title}"`);
    void refresh();
  }

  async function handleClipUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setAiActive(true);
    setLastActionSummary(`Reading "${file.name}"...`);
    try {
      if (file.type.startsWith("image/")) {
        const reader = new FileReader();
        reader.onload = async () => {
          if (typeof reader.result !== "string") return;
          const mem = await analyzeUploadedImageToMemory(reader.result, file.name, activeContext);
          addMemory(mem);
          const cap: SyncedCaptureItem = {
            id: `cap-img-${Date.now()}`,
            title: mem.title,
            url: mem.sourceUrl || "https://workspace.mindspace.app/upload",
            domain: domainOf(mem.sourceUrl || "") || "screenshot",
            text: mem.summary,
            screenshot: reader.result,
            capturedAt: new Date().toISOString(),
            capturedVia: "upload",
          };
          await pushSyncedCapture(cap);
          setSelectedCaptureId(cap.id);
          setFeed((prev) => [
            ...prev,
            {
              id: `img-${Date.now()}`,
              role: "assistant",
              content: `Captured "${mem.title}": ${mem.summary}`,
              createdAt: new Date().toISOString(),
            },
          ]);
          setAiActive(false);
          void refresh();
        };
        reader.readAsDataURL(file);
        return;
      }

      const text =
        file.name.toLowerCase().endsWith(".pdf") || file.type === "application/pdf"
          ? await extractPdfTextInBrowser(file)
          : await file.text();
      if (text.trim()) {
        const cap: SyncedCaptureItem = {
          id: `cap-doc-${Date.now()}`,
          title: file.name,
          url: `file://${file.name}`,
          domain: "document",
          text: text.slice(0, 60_000),
          capturedAt: new Date().toISOString(),
          capturedVia: "file",
        };
        await pushSyncedCapture(cap);
        setSelectedCaptureId(cap.id);
        setFeed((prev) => [
          ...prev,
          {
            id: `doc-${Date.now()}`,
            role: "assistant",
            content: `Indexed "${file.name}" silently in browser memory. Ask anything about it below.`,
            createdAt: new Date().toISOString(),
          },
        ]);
        setLastActionSummary(`Indexed "${file.name}"`);
        void refresh();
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
      setInput((prev) => prev || "Summarize my recent capture");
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

  // Derive concise badges for each capture from executed synced actions
  const badgesByService = {
    gmail: actions.some((a) => a.service === "gmail"),
    calendar: actions.some((a) => a.service === "calendar"),
    sheets: actions.some((a) => a.service === "sheets"),
    docs: actions.some((a) => a.service === "docs"),
  };

  return (
    <div className="flex h-dvh min-h-0 overflow-hidden bg-background font-body text-foreground">
      {/* Slim 56px Gemini Vertical Icon Rail */}
      <GeminiRail
        aiActive={aiActive}
        hasCapture={captures.length > 0}
        activePopover={activePopover}
        lastActionSummary={lastActionSummary}
        userInitial={userInitial}
        onToggleActivityTooltip={() =>
          setActivePopover((curr) => (curr === "activity" ? null : "activity"))
        }
        onTriggerCapture={() => setQuickCaptureOpen(true)}
        onTriggerService={(svc) => void handleRunGoogleService(svc)}
        onTogglePopover={(id) => setActivePopover((curr) => (curr === id ? null : id))}
      />

      {/* Massive Uncluttered Open Canvas */}
      <main className="relative flex min-w-0 flex-1 min-h-0 flex-col">
        {/* Top Thin Active Context Pill */}
        <div className="flex shrink-0 items-center justify-between px-6 pt-4">
          <div className="flex items-center gap-2">
            <MindSpaceLogo className="size-5" />
            <span className="text-[13px] font-semibold tracking-tight text-foreground">
              MindSpace
            </span>
          </div>

          <div className="inline-flex max-w-xs items-center gap-2 rounded-full border border-border bg-card/80 px-3 py-1 text-[11px] text-muted-foreground">
            <span className="size-1.5 shrink-0 rounded-full bg-emerald-400" />
            <span className="truncate">
              {activeCapture.title} • {activeCapture.domain}
            </span>
          </div>
        </div>

        {/* Center Open Gemini Area (Welcome OR Conversation Stream) */}
        <div className="scrollbar-slim flex-1 min-h-0 overflow-y-auto px-4 py-6 sm:px-8">
          <div className="mx-auto flex min-h-full max-w-3xl flex-col justify-center">
            {feed.length === 0 ? (
              <div className="space-y-6 py-8 text-center">
                <div className="space-y-2">
                  <h1 className="bg-gradient-to-r from-indigo-400 via-violet-400 to-sky-400 bg-clip-text text-[34px] font-semibold tracking-tight text-transparent sm:text-[40px]">
                    Good {getGreetingPeriod()}, {firstName}
                  </h1>
                  <p className="text-[14px] text-muted-foreground">
                    Everything captured via Alt + B syncs silently here.
                  </p>
                </div>

                {/* Centered Spotlight Command Bar */}
                <form
                  onSubmit={(e) => void handleCommandSubmit(e)}
                  className="mx-auto flex max-w-2xl items-center gap-2 rounded-full border border-border bg-card px-4 py-2.5 shadow-xl focus-within:border-primary/60"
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
                    title="Attach PDF or Screenshot"
                    className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <Paperclip className="size-4" />
                  </button>

                  <input
                    type="text"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder="Ask MindSpace or press Alt + B on any tab..."
                    className="min-w-0 flex-1 bg-transparent text-[14px] text-foreground placeholder:text-muted-foreground outline-none"
                  />

                  <button
                    type="button"
                    onClick={handleVoiceInput}
                    title="Voice input"
                    className={cn(
                      "grid size-8 shrink-0 place-items-center rounded-full transition-colors",
                      listening
                        ? "bg-rose-500/20 text-rose-400"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <Mic className="size-4" />
                  </button>

                  <button
                    type="submit"
                    disabled={!input.trim() || aiActive}
                    aria-label="Ask MindSpace"
                    className="grid size-8 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-40"
                  >
                    {aiActive ? (
                      <LoaderCircle className="size-4 animate-spin" />
                    ) : (
                      <Send className="size-4" />
                    )}
                  </button>
                </form>

                {/* Contextual Smart Recommendation Pills */}
                <div className="flex flex-wrap items-center justify-center gap-2">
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
                        className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card/90 px-3.5 py-1.5 text-[12px] font-medium text-foreground transition-colors hover:border-primary/40 hover:bg-accent"
                      >
                        <Icon className={cn("size-3.5", tint)} />
                        <span>{chip.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="flex flex-1 flex-col justify-between gap-4">
                <div className="space-y-3">
                  {feed.map((item) => (
                    <div key={item.id} className="space-y-2">
                      {item.content && (
                        <div
                          className={
                            item.role === "user"
                              ? "ml-auto w-fit max-w-[78%] rounded-2xl rounded-br-sm bg-primary px-4 py-2.5 text-[13.5px] text-primary-foreground"
                              : "mr-auto max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-bl-sm border border-border bg-card px-4 py-3 text-[13.5px] leading-relaxed text-foreground"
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
                  ))}
                  <div ref={chatEndRef} />
                </div>

                {/* Persistent Bottom Spotlight Command Input when chatting */}
                <div className="sticky bottom-0 space-y-2 bg-background/90 pb-2 pt-3 backdrop-blur-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    {contextualChips.map((chip) => (
                      <button
                        key={chip.id}
                        type="button"
                        disabled={aiActive}
                        onClick={() => {
                          if (chip.id === "summarize") void handleSummarizeChip();
                          else void handleRunGoogleService(chip.id);
                        }}
                        className="rounded-full border border-border bg-card px-3 py-1 text-[11.5px] font-medium text-foreground hover:border-primary/40"
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>

                  <form
                    onSubmit={(e) => void handleCommandSubmit(e)}
                    className="flex items-center gap-2 rounded-full border border-border bg-card px-4 py-2 shadow-lg focus-within:border-primary/60"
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
                      title="Attach PDF or Screenshot"
                      className="grid size-7 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <Paperclip className="size-3.5" />
                    </button>
                    <input
                      type="text"
                      value={input}
                      onChange={(e) => setInput(e.target.value)}
                      placeholder="Ask MindSpace or press Alt + B on any tab..."
                      className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground placeholder:text-muted-foreground outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleVoiceInput}
                      title="Voice input"
                      className={cn(
                        "grid size-7 shrink-0 place-items-center rounded-full transition-colors",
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
                      aria-label="Send"
                      className="grid size-7 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground disabled:opacity-40"
                    >
                      {aiActive ? (
                        <LoaderCircle className="size-3.5 animate-spin" />
                      ) : (
                        <Send className="size-3.5" />
                      )}
                    </button>
                  </form>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Bottom Minimalist Horizontal Feed: Recent Captures */}
        <footer className="shrink-0 border-t border-border/70 bg-card/30 px-6 py-3">
          <div className="mx-auto max-w-5xl">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Recent Captures
              </span>
              <span className="text-[11px] text-muted-foreground">
                {captures.length > 0 ? `${captures.length} synced` : "Alt + B ready"}
              </span>
            </div>

            <div className="scrollbar-slim flex gap-2.5 overflow-x-auto pb-1">
              {visibleCaptures.slice(0, 8).map((cap, idx) => {
                const isSelected = cap.id === activeCapture.id;
                const capHay = `${cap.title} ${cap.text}`.toLowerCase();
                const hasEmailed =
                  idx === 0 ? badgesByService.gmail : /@|receipt|email/.test(capHay);
                const hasCalendar =
                  idx === 0
                    ? badgesByService.calendar
                    : /\b(flight|dec|meeting|schedule)\b/.test(capHay);
                const hasSheets = idx === 0 ? badgesByService.sheets : /[₹$€£]\s?\d/.test(capHay);

                return (
                  <button
                    key={cap.id}
                    type="button"
                    onClick={() => setSelectedCaptureId(cap.id)}
                    className={cn(
                      "flex w-64 shrink-0 items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors",
                      isSelected
                        ? "border-primary/45 bg-card shadow-sm"
                        : "border-border/80 bg-card/60 hover:border-primary/25",
                    )}
                  >
                    {cap.screenshot ? (
                      <div className="size-9 shrink-0 overflow-hidden rounded-lg border border-border">
                        <img
                          src={cap.screenshot}
                          alt={cap.title}
                          className="h-full w-full object-cover blur-[0.4px]"
                        />
                      </div>
                    ) : (
                      <div className="grid size-9 shrink-0 place-items-center rounded-lg border border-border bg-background">
                        <Globe className="size-4 text-indigo-400" />
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12px] font-medium text-foreground">
                        {cap.title}
                      </p>
                      <p className="truncate text-[10.5px] text-muted-foreground">{cap.domain}</p>

                      {(hasEmailed || hasCalendar || hasSheets) && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {hasEmailed && (
                            <span className="rounded-full bg-[#EA4335]/15 px-1.5 py-0.5 text-[9.5px] font-medium text-[#EA4335]">
                              ✓ Emailed
                            </span>
                          )}
                          {hasCalendar && (
                            <span className="rounded-full bg-[#6366F1]/15 px-1.5 py-0.5 text-[9.5px] font-medium text-indigo-400">
                              ✓ Calendar
                            </span>
                          )}
                          {hasSheets && (
                            <span className="rounded-full bg-[#10B981]/15 px-1.5 py-0.5 text-[9.5px] font-medium text-[#10B981]">
                              ✓ Sheets
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </footer>
      </main>

      {/* Rail Micro-Drawers */}
      <AppsHubDrawer
        open={activePopover === "apps"}
        busyApp={busyApp}
        onSelectApp={(appId) => void handleRunExtraApp(appId)}
        onClose={() => setActivePopover(null)}
      />

      <MemorySearchDrawer
        open={activePopover === "search"}
        captures={visibleCaptures}
        onSelectCapture={(cap) => setSelectedCaptureId(cap.id)}
        onDocumentIndexed={(docTitle, text) => {
          const item: SyncedCaptureItem = {
            id: `cap-kb-${Date.now()}`,
            title: docTitle,
            url: `file://${docTitle}`,
            domain: "document",
            text: text.slice(0, 60_000),
            capturedAt: new Date().toISOString(),
            capturedVia: "file",
          };
          void pushSyncedCapture(item);
          setSelectedCaptureId(item.id);
          void refresh();
        }}
        onClose={() => setActivePopover(null)}
      />

      <GeminiSettingsModal
        open={activePopover === "settings"}
        userEmail={userEmail}
        userName={userName}
        onClose={() => setActivePopover(null)}
      />

      {activePopover === "profile" && (
        <div className="fixed inset-0 z-40" onClick={() => setActivePopover(null)}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute bottom-4 left-16 z-50 w-64 rounded-2xl border border-border bg-card p-4 shadow-2xl"
          >
            <p className="text-[13.5px] font-semibold text-foreground">{userName}</p>
            <p className="truncate text-[11.5px] text-muted-foreground">{userEmail}</p>
            <button
              type="button"
              onClick={() => {
                setActivePopover(null);
                onOpenAuthModal();
              }}
              className="mt-3 w-full rounded-xl border border-border bg-background py-1.5 text-[11.5px] font-medium text-foreground hover:border-primary/40"
            >
              Switch / Sync Account
            </button>
          </div>
        </div>
      )}

      {/* Manual New Capture Modal */}
      {quickCaptureOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          onClick={() => setQuickCaptureOpen(false)}
        >
          <form
            onSubmit={(e) => void handleQuickCaptureSubmit(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-border bg-card p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="text-[14.5px] font-semibold text-foreground">New Screen Capture</h3>
              <button
                type="button"
                onClick={() => setQuickCaptureOpen(false)}
                className="rounded-lg p-1 text-muted-foreground hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3">
              <input
                type="text"
                value={quickTitle}
                onChange={(e) => setQuickTitle(e.target.value)}
                placeholder="Page or note title"
                className="h-9 w-full rounded-xl border border-border bg-background px-3 text-[13px] text-foreground outline-none focus:border-primary"
              />
              <textarea
                rows={4}
                required
                value={quickText}
                onChange={(e) => setQuickText(e.target.value)}
                placeholder="Paste booking, invoice, or page text..."
                className="w-full resize-none rounded-xl border border-border bg-background p-3 text-[13px] text-foreground outline-none focus:border-primary"
              />
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setQuickCaptureOpen(false)}
                className="rounded-xl border border-border px-3 py-1.5 text-[12px] text-muted-foreground hover:text-foreground"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-primary px-4 py-1.5 text-[12px] font-semibold text-primary-foreground"
              >
                Capture
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Optional Auth Screen (Never Blocks Initial Workspace Entry)                */
/* -------------------------------------------------------------------------- */

export function AuthScreen({
  onAuthenticated,
  onEnterDemo,
  compact = false,
}: {
  onAuthenticated: (session: Session) => void;
  onEnterDemo: () => void;
  compact?: boolean;
}) {
  const [mode, setMode] = useState<AuthMode>("signin");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      if (mode === "signin") {
        const result = await supabase.auth.signInWithPassword({ email, password });
        if (result.error) {
          setErrorMsg(result.error.message);
          return;
        }
        if (result.data.session) onAuthenticated(result.data.session);
      } else if (mode === "signup") {
        if (password !== confirmPassword) {
          setErrorMsg("Passwords do not match.");
          return;
        }
        const result = await supabase.auth.signUp({
          email,
          password,
          options: { data: { full_name: fullName.trim() || email.split("@")[0] } },
        });
        if (result.error) {
          setErrorMsg(result.error.message);
          return;
        }
        if (result.data.session) {
          onAuthenticated(result.data.session);
        } else {
          setSuccessMsg("Account created! Please sign in.");
          setMode("signin");
        }
      } else if (mode === "forgot") {
        const res = await authForgotPassword({ data: { email } });
        setSuccessMsg(res.message);
      } else if (mode === "reset") {
        const res = await authResetPassword({ data: { token: resetToken, newPassword: password } });
        setSuccessMsg(res.message);
        setMode("signin");
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not sign in right now.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className={cn(
        "rounded-2xl border border-border bg-card p-6 shadow-2xl",
        compact ? "w-full" : "mx-auto max-w-md",
      )}
    >
      <div className="flex items-center gap-2.5">
        <MindSpaceLogo className="size-7" />
        <div>
          <h2 className="text-[16px] font-semibold text-foreground">MindSpace Account</h2>
          <p className="text-[11.5px] text-muted-foreground">Optional cloud account sync</p>
        </div>
      </div>

      {errorMsg && (
        <div className="mt-3 flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-[12px] text-destructive">
          <AlertCircle className="size-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
      {successMsg && (
        <div className="mt-3 flex items-center gap-2 rounded-xl border border-positive/30 bg-positive/10 px-3 py-2 text-[12px] text-positive">
          <CheckCircle2 className="size-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      <form onSubmit={(e) => void submit(e)} className="mt-4 space-y-3">
        {mode === "signup" && (
          <div className="relative">
            <User className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Full Name"
              className="h-9.5 w-full rounded-xl border border-border bg-background pl-9 pr-3 text-[13px] outline-none focus:border-primary"
            />
          </div>
        )}
        <div className="relative">
          <Mail className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
          <input
            required
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email address"
            className="h-9.5 w-full rounded-xl border border-border bg-background pl-9 pr-3 text-[13px] outline-none focus:border-primary"
          />
        </div>
        {mode === "reset" && (
          <div className="relative">
            <KeyRound className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
            <input
              required
              type="text"
              value={resetToken}
              onChange={(e) => setResetToken(e.target.value)}
              placeholder="Reset token"
              className="h-9.5 w-full rounded-xl border border-border bg-background pl-9 pr-3 text-[13px] outline-none focus:border-primary"
            />
          </div>
        )}
        {mode !== "forgot" && (
          <div className="relative">
            <Lock className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
            <input
              required
              minLength={6}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              className="h-9.5 w-full rounded-xl border border-border bg-background pl-9 pr-3 text-[13px] outline-none focus:border-primary"
            />
          </div>
        )}
        {(mode === "signup" || mode === "reset") && (
          <div className="relative">
            <Lock className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
            <input
              required
              minLength={6}
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Confirm password"
              className="h-9.5 w-full rounded-xl border border-border bg-background pl-9 pr-3 text-[13px] outline-none focus:border-primary"
            />
          </div>
        )}

        <Button className="w-full rounded-xl" disabled={busy}>
          {busy && <LoaderCircle className="mr-1.5 size-4 animate-spin" />}
          {mode === "signin" && "Sign In"}
          {mode === "signup" && "Create Account"}
          {mode === "forgot" && "Send Reset Link"}
          {mode === "reset" && "Update Password"}
        </Button>
      </form>

      <div className="mt-4 flex items-center justify-between text-[12px] text-muted-foreground">
        <button
          type="button"
          onClick={() => setMode(mode === "signin" ? "signup" : "signin")}
          className="hover:text-foreground"
        >
          {mode === "signin" ? "Create an account" : "Back to sign in"}
        </button>
        <button type="button" onClick={onEnterDemo} className="text-primary hover:underline">
          Continue Offline
        </button>
      </div>
    </section>
  );
}

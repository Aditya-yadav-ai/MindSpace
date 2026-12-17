import {
  Calendar,
  CheckCircle2,
  Globe,
  LoaderCircle,
  Mic,
  Paperclip,
  Pin,
  Send,
  Sparkles,
} from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";

import { domainOf, type PageContext } from "@/components/mindspace/page-context";
import {
  DEFAULT_COMPANION_MESSAGES,
  executeCompanionSmartAction,
  queryCompanionMemories,
  type CompanionMessage,
  type MemoryItem,
  type ReasoningTrace,
} from "@/lib/memory-items";
import { cn } from "@/lib/utils";

const CHAT_STORAGE_KEY = "mindspace.companion.chat.v2";

export function CompanionPanel({
  pageContext,
  memories,
  onSaveMemory,
  onOpenMemoryById,
  showAgentReasoning,
  onInspectReasoning,
  onOpenVoiceModal,
  onUploadAttachment,
  externalQuestion,
  onExternalQuestionHandled,
  compact = false,
}: {
  pageContext: PageContext;
  memories: MemoryItem[];
  onSaveMemory: (item: Omit<MemoryItem, "id" | "createdAt">) => MemoryItem;
  onOpenMemoryById: (id: string) => void;
  showAgentReasoning: boolean;
  onInspectReasoning: (trace: ReasoningTrace) => void;
  onOpenVoiceModal?: (() => void) | undefined;
  onUploadAttachment?: ((dataUrl: string, fileName: string) => void) | undefined;
  externalQuestion?: string | null | undefined;
  onExternalQuestionHandled?: (() => void) | undefined;
  compact?: boolean | undefined;
}) {
  const [messages, setMessages] = useState<CompanionMessage[]>(DEFAULT_COMPANION_MESSAGES);
  const [input, setInput] = useState("");
  const [busyAction, setBusyAction] = useState<"summarize" | "calendar" | "note" | null>(null);
  const [asking, setAsking] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(CHAT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as CompanionMessage[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          setMessages(parsed);
        }
      }
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(messages.slice(-40)));
    } catch {
      /* ignore */
    }
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 3500);
  };

  async function handleSmartAction(action: "summarize" | "calendar" | "note") {
    if (busyAction) return;
    setBusyAction(action);
    try {
      const { memory, toastMessage } = await executeCompanionSmartAction(action, pageContext);
      const saved = onSaveMemory(memory);
      showToast(toastMessage);

      const actionLabel =
        action === "summarize"
          ? "Summarize this page"
          : action === "calendar"
            ? "Add this page to my calendar"
            : "Save this page as a note";

      const replyText =
        action === "summarize" && saved.bullets?.length
          ? `Here's a quick summary of "${saved.title}":\n• ${saved.bullets.join("\n• ")}`
          : toastMessage;

      setMessages((prev) => [
        ...prev,
        {
          id: `u-${Date.now()}`,
          role: "user",
          content: actionLabel,
          createdAt: new Date().toISOString(),
        },
        {
          id: `a-${Date.now() + 1}`,
          role: "assistant",
          content: replyText,
          sourceCardId: saved.id,
          sourceLabel: `View ${saved.title}`,
          createdAt: new Date().toISOString(),
          reasoning: saved.reasoning,
        },
      ]);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAsk(questionText: string) {
    const q = questionText.trim();
    if (!q || asking) return;
    setAsking(true);
    setInput("");

    const userMsg: CompanionMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: q,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);

    try {
      const reply = await queryCompanionMemories(q, memories, pageContext);
      setMessages((prev) => [
        ...prev,
        {
          ...reply,
          id: `a-${Date.now() + 1}`,
          createdAt: new Date().toISOString(),
        },
      ]);
    } finally {
      setAsking(false);
    }
  }

  useEffect(() => {
    if (externalQuestion && externalQuestion.trim()) {
      void handleAsk(externalQuestion);
      onExternalQuestionHandled?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalQuestion]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void handleAsk(input);
  }

  function handleAttachment(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        onUploadAttachment?.(reader.result, file.name);
        showToast(`Saved "${file.name}" to your memories`);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  }

  const activeTitle = pageContext.title.trim();
  const activeDomain = domainOf(pageContext.url);

  return (
    <aside
      className={cn(
        "flex h-full flex-col bg-card",
        !compact &&
          "rounded-[22px] border border-border shadow-[0_2px_12px_-2px_rgba(28,25,23,0.04)]",
      )}
    >
      {/* Top Section: Header & 3 One-Tap Smart Actions */}
      <div className="border-b border-border/80 p-5 pb-4">
        <h2 className="text-[19px] font-bold tracking-tight text-foreground">
          MindSpace Companion
        </h2>
        <p className="mt-0.5 text-[13px] text-muted-foreground">
          What would you like to do with this page?
        </p>

        {/* Clean active browser tab pill (especially helpful in Chrome Alt+B side-panel) */}
        {(activeTitle || activeDomain) && (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-border/80 bg-background px-3 py-1.5 text-[12px] text-muted-foreground">
            <Globe className="size-3.5 shrink-0 text-primary" />
            <span className="truncate font-medium text-foreground/90">
              {activeTitle || activeDomain}
            </span>
          </div>
        )}

        {/* 3 Pastel One-Tap Smart Action Buttons */}
        <div className="mt-4 space-y-2.5">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleSmartAction("summarize")}
            className={cn(
              "flex w-full items-center gap-2.5 rounded-2xl border px-4 py-3 text-left text-[14px] font-semibold transition-all active:scale-[0.99]",
              "border-[#E2D6FA] bg-[#F3EDFF] text-[#452F6E] hover:bg-[#EAE0FF]",
              "dark:border-purple-900/50 dark:bg-purple-950/40 dark:text-purple-200 dark:hover:bg-purple-950/60",
              busyAction === "summarize" && "opacity-75",
            )}
          >
            {busyAction === "summarize" ? (
              <LoaderCircle className="size-4 shrink-0 animate-spin text-purple-600 dark:text-purple-300" />
            ) : (
              <Sparkles className="size-4 shrink-0 text-purple-600 dark:text-purple-300" />
            )}
            <span>Summarize Page</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleSmartAction("calendar")}
            className={cn(
              "flex w-full items-center gap-2.5 rounded-2xl border px-4 py-3 text-left text-[14px] font-semibold transition-all active:scale-[0.99]",
              "border-[#D3E4FA] bg-[#EBF4FF] text-[#1D4775] hover:bg-[#DFECFF]",
              "dark:border-sky-900/50 dark:bg-sky-950/40 dark:text-sky-200 dark:hover:bg-sky-950/60",
              busyAction === "calendar" && "opacity-75",
            )}
          >
            {busyAction === "calendar" ? (
              <LoaderCircle className="size-4 shrink-0 animate-spin text-sky-600 dark:text-sky-300" />
            ) : (
              <Calendar className="size-4 shrink-0 text-sky-600 dark:text-sky-300" />
            )}
            <span>Add to Calendar</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleSmartAction("note")}
            className={cn(
              "flex w-full items-center gap-2.5 rounded-2xl border px-4 py-3 text-left text-[14px] font-semibold transition-all active:scale-[0.99]",
              "border-[#F6E4B8] bg-[#FFF6E0] text-[#755110] hover:bg-[#FFEFCA]",
              "dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200 dark:hover:bg-amber-950/60",
              busyAction === "note" && "opacity-75",
            )}
          >
            {busyAction === "note" ? (
              <LoaderCircle className="size-4 shrink-0 animate-spin text-amber-600 dark:text-amber-300" />
            ) : (
              <Pin className="size-4 shrink-0 text-amber-600 dark:text-amber-300" />
            )}
            <span>Save Note</span>
          </button>
        </div>

        {/* Smooth Action Confirmation Toast */}
        {toast && (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-200 bg-[#E5F4EC] px-3 py-2 text-[12px] font-medium text-[#1A7348] animate-rise dark:border-emerald-900/50 dark:bg-emerald-950/60 dark:text-emerald-300">
            <CheckCircle2 className="size-3.5 shrink-0" />
            <span className="truncate">{toast}</span>
          </div>
        )}
      </div>

      {/* Bottom Half: Conversational Memory Chat */}
      <div className="flex min-h-0 flex-1 flex-col justify-between p-5 pt-4">
        <p className="mb-3 text-[12.5px] font-medium text-muted-foreground">
          Ask me anything about your saved memories...
        </p>

        <div className="scrollbar-slim flex-1 space-y-3 overflow-y-auto pr-1">
          {messages.map((msg) => {
            if (msg.role === "user") {
              return (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-br-md bg-secondary px-3.5 py-2.5 text-[13.5px] leading-relaxed text-foreground">
                    {msg.content}
                  </div>
                </div>
              );
            }

            return (
              <div key={msg.id} className="flex justify-start">
                <div className="max-w-[92%] space-y-2 rounded-2xl rounded-bl-md border border-border bg-card px-4 py-3 text-[13.5px] leading-relaxed text-foreground shadow-[0_1px_4px_rgba(28,25,23,0.03)]">
                  <p className="whitespace-pre-line">{msg.content}</p>

                  {(msg.sourceLabel || (showAgentReasoning && msg.reasoning)) && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2">
                      {msg.sourceLabel && (
                        <button
                          type="button"
                          onClick={() => msg.sourceCardId && onOpenMemoryById(msg.sourceCardId)}
                          className={cn(
                            "text-[12px] font-medium text-muted-foreground transition-colors",
                            msg.sourceCardId
                              ? "hover:text-primary hover:underline cursor-pointer"
                              : "cursor-default",
                          )}
                        >
                          {msg.sourceLabel}
                        </button>
                      )}

                      {showAgentReasoning && msg.reasoning && (
                        <button
                          type="button"
                          onClick={() => msg.reasoning && onInspectReasoning(msg.reasoning)}
                          className="inline-flex items-center gap-1 text-[11.5px] font-medium text-primary hover:underline"
                        >
                          <Sparkles className="size-3" />
                          <span>View how MindSpace did this</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {asking && (
            <div className="flex justify-start">
              <div className="inline-flex items-center gap-2 rounded-2xl border border-border bg-card px-3.5 py-2.5 text-[13px] text-muted-foreground">
                <LoaderCircle className="size-3.5 animate-spin text-primary" />
                <span>Looking through your memories...</span>
              </div>
            </div>
          )}
          <div ref={scrollEndRef} />
        </div>

        {/* Bottom Input Bar */}
        <form
          onSubmit={handleSubmit}
          className="mt-4 flex items-center gap-1.5 rounded-2xl border border-border bg-background px-3 py-1.5 shadow-2xs transition-all focus-within:border-primary/40 focus-within:bg-card focus-within:ring-2 focus-within:ring-primary/15"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Message MindSpace..."
            aria-label="Message MindSpace"
            className="min-w-0 flex-1 bg-transparent py-1.5 text-[13.5px] text-foreground placeholder:text-muted-foreground focus:outline-none"
          />

          {onOpenVoiceModal && (
            <button
              type="button"
              onClick={onOpenVoiceModal}
              title="Voice memo"
              aria-label="Record voice memo"
              className="rounded-full p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Mic className="size-4" />
            </button>
          )}

          {onUploadAttachment && (
            <>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="Attach screenshot or image"
                aria-label="Attach image"
                className="rounded-full p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <Paperclip className="size-4" />
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleAttachment}
                className="hidden"
              />
            </>
          )}

          {input.trim() && (
            <button
              type="submit"
              disabled={asking}
              aria-label="Send message"
              className="grid size-7 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground transition-transform hover:scale-105"
            >
              <Send className="size-3.5" />
            </button>
          )}
        </form>
      </div>
    </aside>
  );
}

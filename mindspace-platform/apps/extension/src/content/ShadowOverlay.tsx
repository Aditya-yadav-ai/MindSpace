import {
  Activity,
  Bot,
  Camera,
  Crop,
  ExternalLink,
  GripHorizontal,
  LoaderCircle,
  LocateFixed,
  Mail,
  MessageSquare,
  Plus,
  Quote,
  Send,
  Sparkles,
  WifiOff,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import type {
  AdditionalTabContext,
  AgentActionStep,
  DetectedTaskProposal,
  GmailDraftResponse,
  SmartChipIntent,
} from "@mindspace/shared";

import {
  askChatStreamViaApi,
  checkApiHealthViaExtension,
  planAgentTaskViaApi,
  streamCaptureToApi,
  syncPendingQueue,
} from "../lib/api-client.js";
import { compressScreenshotDataUrl } from "../lib/image-compress.js";
import { cropDataUrlRegion, type DomRegionRect } from "../lib/region-crop.js";
import { clearAgentHighlights, executeAgentStepLocally } from "./agent-executor.js";
import { AgentActivityFeed } from "./components/AgentActivityFeed.js";
import { AssistantMessageCard } from "./components/AssistantMessageCard.js";
import { AuditActivityDrawer } from "./components/AuditActivityDrawer.js";
import { ContextPill } from "./components/ContextPill.js";
import { GmailActionCard } from "./components/GmailActionCard.js";
import { GoogleServicesDrawer } from "./components/GoogleServicesDrawer.js";
import { SlashCommandMenu } from "./components/SlashCommandMenu.js";
import { SmartChips } from "./components/SmartChips.js";
import { TabCompareDrawer } from "./components/TabCompareDrawer.js";
import { handleOverlayKeyEvent } from "./keyboard-guard.js";
import { extractSanitizedPageCapture } from "./readability-extract.js";
import { RegionSnipSelector } from "./RegionSnipSelector.js";
import { filterSlashCommands, type SlashCommandItem } from "./slash-commands.js";
import { getSmartActionChips, type SmartActionChip } from "./smart-chips.js";
import { capMessageHistory, createRafStreamBatcher } from "./stream-batcher.js";
import { TaskApprovalCard } from "./TaskApprovalCard.js";

const OVERLAY_POSITION_STORAGE_KEY = "mindspace_overlay_position";

export type OverlayOpenRequest =
  | { kind: "closed" }
  | { kind: "snip"; rawScreenshot?: string | undefined }
  | {
      kind: "overlay";
      mode: "page" | "region_snip";
      screenshotDataUrl?: string | undefined;
      regionClipMeta?: DomRegionRect | undefined;
      selectedText?: string | undefined;
    };

interface OverlayMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  topics?: string[] | undefined;
  saved?: boolean | undefined;
  gmailDraft?: GmailDraftResponse | undefined;
  googleAction?: GmailDraftResponse | undefined;
}

interface OverlayPosition {
  top: number;
  left: number;
}

function clampPositionToViewport(
  top: number,
  left: number,
  cardWidth: number,
): OverlayPosition {
  const margin = 12;
  const maxLeft = Math.max(margin, window.innerWidth - cardWidth - margin);
  const maxTop = Math.max(margin, window.innerHeight - 160);
  return {
    top: Math.round(Math.min(maxTop, Math.max(margin, top))),
    left: Math.round(Math.min(maxLeft, Math.max(margin, left))),
  };
}

export function ShadowOverlay({
  request,
  onRequestChange,
  onRestoreHostFocus,
}: {
  request: OverlayOpenRequest;
  onRequestChange: (next: OverlayOpenRequest) => void;
  onRestoreHostFocus: () => void;
}) {
  const [title, setTitle] = useState("");
  const [domain, setDomain] = useState("");
  const [pageUrl, setPageUrl] = useState("");
  const [capturedText, setCapturedText] = useState("");
  const [redactionCount, setRedactionCount] = useState(0);
  const [screenshot, setScreenshot] = useState<string | undefined>(undefined);
  const [savedToMemory, setSavedToMemory] = useState(false);

  const [messages, setMessages] = useState<OverlayMessage[]>([]);
  const [streamingContent, setStreamingContent] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [thinkingLabel, setThinkingLabel] = useState<string | null>(null);
  const [cacheHit, setCacheHit] = useState(false);
  const [topics, setTopics] = useState<string[]>([]);
  const [proposals, setProposals] = useState<DetectedTaskProposal[]>([]);
  const [offlineMode, setOfflineMode] = useState(false);
  const [errorNote, setErrorNote] = useState<string | null>(null);
  const [chatInput, setChatInput] = useState("");
  const [overlayMode, setOverlayMode] = useState<"chat" | "agent">("chat");
  const [activeDrawer, setActiveDrawer] = useState<"none" | "google" | "audit">("none");
  const [selectedQuote, setSelectedQuote] = useState<string | undefined>(undefined);
  const [agentWorkflow, setAgentWorkflow] = useState<{
    goal: string;
    steps: AgentActionStep[];
    finalReport?: string | undefined;
  } | null>(null);
  const [highlightsActive, setHighlightsActive] = useState(false);
  const [slashIndex, setSlashIndex] = useState(0);
  const [attachedTabs, setAttachedTabs] = useState<
    Array<AdditionalTabContext & { tabId?: number | undefined }>
  >([]);
  const [position, setPosition] = useState<OverlayPosition | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const feedEndRef = useRef<HTMLDivElement | null>(null);
  const dialogRef = useRef<HTMLElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const slashCommands = useMemo(() => filterSlashCommands(chatInput), [chatInput]);

  const smartChips = useMemo(
    () => getSmartActionChips(pageUrl || (typeof window !== "undefined" ? window.location.href : ""), title),
    [pageUrl, title],
  );

  // Restore saved draggable overlay position from chrome.storage.local
  useEffect(() => {
    if (typeof chrome !== "undefined" && chrome.storage?.local?.get) {
      chrome.storage.local
        .get(OVERLAY_POSITION_STORAGE_KEY)
        .then((res) => {
          const saved = res?.[OVERLAY_POSITION_STORAGE_KEY] as OverlayPosition | undefined;
          if (saved && typeof saved.top === "number" && typeof saved.left === "number") {
            const width = Math.min(560, window.innerWidth * 0.92);
            setPosition(clampPositionToViewport(saved.top, saved.left, width));
          }
        })
        .catch(() => {});
    }
  }, []);

  function resetOverlayPosition() {
    setPosition(null);
    if (typeof chrome !== "undefined" && chrome.storage?.local?.remove) {
      chrome.storage.local.remove(OVERLAY_POSITION_STORAGE_KEY).catch(() => {});
    }
  }

  function startDraggingOverlay(e: React.PointerEvent<HTMLElement>) {
    if ((e.target as HTMLElement)?.closest("button, a, input, textarea")) {
      return;
    }
    const cardEl = dialogRef.current;
    if (!cardEl) return;

    const rect = cardEl.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const originLeft = rect.left;
    const originTop = rect.top;
    const cardWidth = rect.width || 560;
    let latestPos = clampPositionToViewport(originTop, originLeft, cardWidth);

    const onPointerMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      latestPos = clampPositionToViewport(originTop + dy, originLeft + dx, cardWidth);
      setPosition(latestPos);
    };

    const onPointerUp = () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      if (typeof chrome !== "undefined" && chrome.storage?.local?.set) {
        chrome.storage.local.set({ [OVERLAY_POSITION_STORAGE_KEY]: latestPos }).catch(() => {});
      }
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
  }

  function handleSeekVideo(seconds: number) {
    const video = document.querySelector("video");
    if (!video) return;
    try {
      video.currentTime = seconds;
      void video.play?.().catch(() => {});
      video.scrollIntoView?.({ behavior: "smooth", block: "center" });
    } catch {
      /* host video seek fallback ignored */
    }
  }

  function closeCleanly() {
    abortRef.current?.abort();
    abortRef.current = null;
    onRequestChange({ kind: "closed" });
    onRestoreHostFocus();
  }

  function handleNewChat() {
    setMessages([]);
    setStreamingContent("");
    setAgentWorkflow(null);
    setErrorNote(null);
  }

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, streamingContent, thinkingLabel, agentWorkflow]);

  // Auto-focus composer whenever overlay opens
  useEffect(() => {
    if (request.kind !== "overlay") return;
    const id = requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
    return () => cancelAnimationFrame(id);
  }, [request.kind]);

  // Auto-resize textarea up to 140px
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(140, Math.max(36, el.scrollHeight))}px`;
  }, [chatInput]);

  // Handle Escape cleanly across Shadow Root without trapping host page focus
  useEffect(() => {
    if (request.kind === "closed") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeCleanly();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  });

  // Trigger SSE capture through SW API proxy whenever overlay opens
  useEffect(() => {
    if (request.kind !== "overlay") return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const payload = extractSanitizedPageCapture({
      captureType: request.mode,
      screenshotDataUrl: request.screenshotDataUrl,
      regionClipMeta: request.regionClipMeta,
    });

    setTitle(payload.title);
    setDomain(payload.domain);
    setPageUrl(payload.url);
    setCapturedText(payload.scrubbedText);
    setRedactionCount(payload.redactionCount);
    setScreenshot(undefined);
    setSelectedQuote(request.selectedText?.trim() ? request.selectedText.trim() : undefined);
    setAgentWorkflow(null);
    setSavedToMemory(false);
    setMessages([]);
    setStreamingContent("");
    setStreaming(true);
    setThinkingLabel(payload.screenshotDataUrl ? "Analyzing screenshot..." : "Reading page context...");
    setCacheHit(false);
    setTopics([]);
    setProposals([]);
    setOfflineMode(false);
    setErrorNote(null);

    const streamBatcher = createRafStreamBatcher((accumulated) => {
      if (!controller.signal.aborted) {
        setStreamingContent(accumulated);
      }
    });

    void checkApiHealthViaExtension().then((healthy) => {
      if (!controller.signal.aborted && !healthy) {
        setOfflineMode(true);
      }
    });

    void (async () => {
      const compressedShot = payload.screenshotDataUrl
        ? await compressScreenshotDataUrl(payload.screenshotDataUrl, { maxWidth: 1280, quality: 0.72 })
        : undefined;
      if (controller.signal.aborted) return;

      const dispatchPayload = { ...payload, screenshotDataUrl: compressedShot };

      await streamCaptureToApi({
        payload: dispatchPayload,
        signal: controller.signal,
        onMeta: (info) => {
          setCacheHit(info.cacheHit);
          setOfflineMode(false);
        },
        onToken: (delta) => {
          streamBatcher.push(delta);
        },
        onProposal: (proposal) => {
          setProposals((prev) =>
            prev.some((p) => p.id === proposal.id) ? prev : [...prev, proposal],
          );
        },
        onDone: (info) => {
          const finalStreamText = streamBatcher.getValue();
          streamBatcher.dispose();
          setTopics(info.topics);
          setCacheHit(info.cached);
          setSavedToMemory(true);
          setOfflineMode(false);
          setScreenshot(undefined);
          if (finalStreamText.trim().length > 0) {
            setMessages((prev) =>
              capMessageHistory(
                [
                  ...prev,
                  {
                    id: `capture-${Date.now()}`,
                    role: "assistant",
                    content: finalStreamText,
                    topics: info.topics,
                    saved: true,
                  },
                ],
                30,
              ),
            );
          }
          setStreamingContent("");
          setThinkingLabel(null);
          setStreaming(false);
        },
        onQueuedOffline: () => {
          streamBatcher.dispose();
          setScreenshot(undefined);
          void checkApiHealthViaExtension().then((healthy) => {
            if (!controller.signal.aborted) {
              setOfflineMode(!healthy);
            }
          });
          setThinkingLabel(null);
          setStreaming(false);
        },
      });
    })().catch((err) => {
      streamBatcher.dispose();
      if (!controller.signal.aborted) {
        setErrorNote(err instanceof Error ? err.message : "Failed to stream capture");
        setThinkingLabel(null);
        setStreaming(false);
      }
    });

    return () => {
      streamBatcher.dispose();
      controller.abort();
    };
  }, [request]);

  // Auto-sync Dexie offline queue whenever connectivity returns
  useEffect(() => {
    const onOnline = () => {
      void syncPendingQueue();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, []);

  async function saveTextToMemory(noteContent: string, messageId?: string) {
    const payload = extractSanitizedPageCapture({
      captureType: "page",
      screenshotDataUrl: screenshot,
    });
    const savePayload = {
      ...payload,
      scrubbedText: noteContent || payload.scrubbedText,
      idempotencyKey: `note-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    };
    const controller = new AbortController();
    await streamCaptureToApi({
      payload: savePayload,
      signal: controller.signal,
      onToken: () => {},
      onDone: () => {
        setSavedToMemory(true);
        if (messageId) {
          setMessages((prev) =>
            prev.map((m) => (m.id === messageId ? { ...m, saved: true } : m)),
          );
        }
      },
    }).catch(() => {
      setSavedToMemory(true);
    });
  }

  function mapPromptModeToIntent(mode?: string): SmartChipIntent {
    if (mode === "summarize" || mode === "takeaways" || mode === "quiz") return mode;
    return "chat";
  }

  async function runAssistantPrompt(params: {
    userLabel: string;
    intent?: SmartChipIntent | undefined;
    query: string;
  }) {
    if (streaming) return;
    setErrorNote(null);
    const userMsg: OverlayMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      content: params.userLabel,
    };
    setMessages((prev) => capMessageHistory([...prev, userMsg], 30));
    setStreaming(true);
    setStreamingContent("");
    setThinkingLabel(
      screenshot
        ? "Analyzing screenshot..."
        : attachedTabs.length > 0
          ? `Synthesizing across ${attachedTabs.length + 1} tabs...`
          : "Reading page context...",
    );

    const controller = new AbortController();
    abortRef.current = controller;

    const cleanTabs: AdditionalTabContext[] = attachedTabs.map((t) => ({
      title: t.title,
      url: t.url,
      excerpt: t.excerpt,
    }));

    const batcher = createRafStreamBatcher((acc) => {
      if (!controller.signal.aborted) {
        setStreamingContent(acc);
      }
    });

    const activeScreenshot = screenshot;
    if (activeScreenshot) {
      setScreenshot(undefined);
    }

    try {
      const effectiveQuery = selectedQuote
        ? `${params.query}\n\nFocus specifically on this selected text:\n"${selectedQuote}"`
        : params.query;

      const reply = await askChatStreamViaApi({
        query: effectiveQuery,
        intent: params.intent ?? "chat",
        ...(cleanTabs.length > 0 ? { additionalTabs: cleanTabs } : {}),
        activePage: {
          title,
          text: capturedText || title,
          url: pageUrl || window.location.href,
          screenshotDataUrl: activeScreenshot,
        },
        signal: controller.signal,
        onToken: (delta) => {
          batcher.push(delta);
        },
      });
      batcher.dispose();
      setMessages((prev) =>
        capMessageHistory(
          [
            ...prev,
            {
              id: `asst-${Date.now()}`,
              role: "assistant",
              content: reply.answer,
              topics,
              gmailDraft: reply.gmailDraft,
              googleAction: reply.googleAction,
            },
          ],
          30,
        ),
      );
      setStreamingContent("");
    } catch (err) {
      batcher.dispose();
      if (!controller.signal.aborted) {
        setErrorNote(err instanceof Error ? err.message : "Could not reach assistant");
      }
    } finally {
      batcher.dispose();
      setThinkingLabel(null);
      setStreaming(false);
    }
  }

  async function executeAgentSequence(
    goal: string,
    initialSteps: AgentActionStep[],
    reportText?: string,
  ) {
    let workingSteps = [...initialSteps];
    setAgentWorkflow({ goal, steps: workingSteps, finalReport: undefined });

    for (let i = 0; i < workingSteps.length; i++) {
      const step = workingSteps[i];
      if (!step) continue;

      if (step.requiresApproval || step.status === "blocked") {
        workingSteps = workingSteps.map((s, idx) =>
          idx === i ? { ...s, status: "blocked" } : s,
        );
        setAgentWorkflow({ goal, steps: workingSteps });
        return;
      }

      workingSteps = workingSteps.map((s, idx) =>
        idx === i ? { ...s, status: "running" } : s,
      );
      setAgentWorkflow({ goal, steps: workingSteps });

      const outcome = await executeAgentStepLocally(step, {
        pageText: capturedText || title,
        pageTitle: title || "Current Page",
        saveNoteFn: async (txt) => {
          await saveTextToMemory(txt);
        },
      });
      if (outcome.highlightsAdded && outcome.highlightsAdded > 0) {
        setHighlightsActive(true);
      }

      workingSteps = workingSteps.map((s, idx) =>
        idx === i
          ? { ...s, status: "completed", resultSummary: outcome.resultSummary }
          : s,
      );
      setAgentWorkflow({ goal, steps: workingSteps });
    }

    setAgentWorkflow({ goal, steps: workingSteps, finalReport: reportText });
  }

  async function runAgentWorkflow(goalText: string) {
    if (streaming) return;
    setErrorNote(null);
    setOverlayMode("agent");
    setMessages((prev) =>
      capMessageHistory(
        [...prev, { id: `agent-u-${Date.now()}`, role: "user", content: `[Agent] ${goalText}` }],
        30,
      ),
    );
    setStreaming(true);
    setThinkingLabel("Planning autonomous steps...");

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const plan = await planAgentTaskViaApi(
        {
          goal: goalText,
          activeCapture: {
            title: title || "Current Page",
            url: pageUrl || window.location.href,
            text: capturedText || title,
          },
          ...(selectedQuote ? { selectedText: selectedQuote } : {}),
        },
        { signal: controller.signal },
      );

      setThinkingLabel("Executing browser steps...");
      await executeAgentSequence(plan.goal, plan.steps, plan.finalReport);
    } catch (err) {
      if (!controller.signal.aborted) {
        setErrorNote(err instanceof Error ? err.message : "Agent workflow failed");
      }
    } finally {
      setThinkingLabel(null);
      setStreaming(false);
    }
  }

  async function handleApproveAgentStep(stepId: string) {
    if (!agentWorkflow) return;
    const idx = agentWorkflow.steps.findIndex((s) => s.id === stepId);
    if (idx < 0) return;

    const target = agentWorkflow.steps[idx];
    if (!target) return;
    const outcome = await executeAgentStepLocally(
      { ...target, requiresApproval: false, status: "running" },
      {
        pageText: capturedText || title,
        pageTitle: title || "Current Page",
        saveNoteFn: async (txt) => {
          await saveTextToMemory(txt);
        },
      },
    );
    const updated = agentWorkflow.steps.map((s) =>
      s.id === stepId
        ? { ...s, requiresApproval: false, status: "completed" as const, resultSummary: outcome.resultSummary }
        : s,
    );
    const remaining = updated.slice(idx + 1);
    const completedPrefix = updated.slice(0, idx + 1);
    setAgentWorkflow({ ...agentWorkflow, steps: updated });

    // Resume any subsequent pending steps
    let cursor = [...completedPrefix, ...remaining];
    for (let j = idx + 1; j < cursor.length; j++) {
      const nextStep = cursor[j];
      if (!nextStep) continue;
      if (nextStep.requiresApproval || nextStep.status === "blocked") break;
      const res = await executeAgentStepLocally(nextStep, {
        pageText: capturedText || title,
        pageTitle: title || "Current Page",
        saveNoteFn: async (txt) => {
          await saveTextToMemory(txt);
        },
      });
      cursor = cursor.map((s, k) =>
        k === j ? { ...s, status: "completed", resultSummary: res.resultSummary } : s,
      );
    }
    setAgentWorkflow({
      ...agentWorkflow,
      steps: cursor,
      finalReport: "Approved steps completed.",
    });
  }

  function handleSkipAgentStep(stepId: string) {
    if (!agentWorkflow) return;
    const updated = agentWorkflow.steps.map((s) =>
      s.id === stepId
        ? { ...s, requiresApproval: false, status: "completed" as const, resultSummary: "Skipped by user" }
        : s,
    );
    setAgentWorkflow({ ...agentWorkflow, steps: updated });
  }

  function handleClearHighlights() {
    clearAgentHighlights();
    setHighlightsActive(false);
  }

  function handleSlashCommandSelect(cmd: SlashCommandItem) {
    setChatInput("");
    setSlashIndex(0);
    if (cmd.mode === "panel") {
      setActiveDrawer(cmd.panel === "google" ? "google" : "audit");
      return;
    }
    if (cmd.mode === "agent") {
      void runAgentWorkflow(cmd.goalTemplate || cmd.label);
      return;
    }
    setOverlayMode("chat");
    void runAssistantPrompt({
      userLabel: cmd.label,
      intent: cmd.intent,
      query: cmd.goalTemplate || cmd.label,
    });
  }

  function submitComposer() {
    if (slashCommands.length > 0 && chatInput.trim().startsWith("/")) {
      const picked = slashCommands[slashIndex] ?? slashCommands[0];
      if (picked) {
        handleSlashCommandSelect(picked);
        return;
      }
    }
    const q = chatInput.trim();
    if (q.length < 2 || streaming) return;
    setChatInput("");
    if (overlayMode === "agent") {
      void runAgentWorkflow(q);
    } else {
      void runAssistantPrompt({ userLabel: q, query: q });
    }
  }

  async function handleSmartChip(chip: SmartActionChip) {
    if (chip.action === "save_note") {
      const latestAssistant = [...messages].reverse().find((m) => m.role === "assistant");
      await saveTextToMemory(
        latestAssistant?.content || capturedText || title,
        latestAssistant?.id,
      );
      setMessages((prev) => [
        ...prev,
        {
          id: `saved-${Date.now()}`,
          role: "assistant",
          content: `**Saved to Memory**\n- Captured **${title || "Active Page"}** to your MindSpace workspace.`,
          saved: true,
        },
      ]);
      return;
    }

    await runAssistantPrompt({
      userLabel: chip.label,
      intent: mapPromptModeToIntent(chip.promptMode),
      query: chip.prompt,
    });
  }

  function handleAttachScreenshot() {
    if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
      chrome.runtime.sendMessage(
        { type: "MINDSPACE_CAPTURE_VISIBLE_TAB" },
        async (res?: { screenshotDataUrl?: string }) => {
          if (res?.screenshotDataUrl) {
            const compressed = await compressScreenshotDataUrl(res.screenshotDataUrl, {
              maxWidth: 1280,
              quality: 0.72,
            });
            setScreenshot(compressed);
          }
        },
      );
    }
  }

  if (request.kind === "closed") {
    return null;
  }

  if (request.kind === "snip") {
    return (
      <RegionSnipSelector
        onCancel={closeCleanly}
        onSelectRect={async (rect) => {
          let cropped: string | undefined = request.rawScreenshot;
          if (request.rawScreenshot) {
            try {
              cropped = await cropDataUrlRegion(
                request.rawScreenshot,
                rect,
                window.devicePixelRatio || 1,
              );
            } catch {
              cropped = request.rawScreenshot;
            }
          }
          onRequestChange({
            kind: "overlay",
            mode: "region_snip",
            screenshotDataUrl: cropped,
            regionClipMeta: rect,
          });
        }}
      />
    );
  }

  return (
    <div data-testid="mindspace-backdrop" className="mindspace-backdrop">
      <section
        ref={dialogRef}
        role="dialog"
        aria-label="MindSpace AI Command Bar"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => handleOverlayKeyEvent(e.nativeEvent, { insideOverlay: true })}
        onKeyUp={(e) => handleOverlayKeyEvent(e.nativeEvent, { insideOverlay: true })}
        onKeyPress={(e) => handleOverlayKeyEvent(e.nativeEvent, { insideOverlay: true })}
        style={
          position
            ? {
                position: "fixed",
                top: `${position.top}px`,
                left: `${position.left}px`,
              }
            : undefined
        }
        className="mindspace-dialog mindspace-bubble-wrap flex flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#090d16] text-slate-100 shadow-2xl"
      >
        {/* Draggable Top Header Bar */}
        <header
          data-testid="overlay-drag-handle"
          onPointerDown={startDraggingOverlay}
          className="flex cursor-grab items-center justify-between gap-2 border-b border-white/10 bg-[#111625] px-4 py-3 select-none active:cursor-grabbing"
        >
          <div className="flex items-center gap-2.5">
            <GripHorizontal className="size-3.5 text-slate-500" />
            <div className="grid size-7 shrink-0 place-items-center rounded-lg bg-indigo-500/20 text-indigo-400">
              <Sparkles className={streaming ? "size-4 animate-pulse" : "size-4"} />
            </div>
            <span className="text-[14.5px] font-semibold tracking-tight text-white">MindSpace</span>
            <button
              type="button"
              data-testid="agent-mode-toggle"
              onClick={() => setOverlayMode((m) => (m === "chat" ? "agent" : "chat"))}
              aria-label={`Switch mode (current: ${overlayMode})`}
              title="Toggle Chat vs Autonomous Agent Mode"
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                overlayMode === "agent"
                  ? "border-indigo-400/50 bg-indigo-500/20 text-indigo-200"
                  : "border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
              }`}
            >
              {overlayMode === "agent" ? (
                <>
                  <Bot className="size-3" />
                  <span>Agent</span>
                </>
              ) : (
                <>
                  <MessageSquare className="size-3" />
                  <span>Chat</span>
                </>
              )}
            </button>
            {offlineMode && (
              <span
                data-testid="offline-mode-pill"
                className="inline-flex items-center gap-1 rounded-full border border-amber-400/30 bg-amber-500/15 px-2.5 py-0.5 text-[10.5px] font-medium text-amber-300"
              >
                <WifiOff className="size-3" />
                <span>Offline · Will auto-sync</span>
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              data-testid="google-services-toggle"
              aria-expanded={activeDrawer === "google"}
              onClick={() => setActiveDrawer((d) => (d === "google" ? "none" : "google"))}
              aria-label="Google Services and Gmail"
              title="Google Services (Gmail Drafts & OAuth)"
              className={`grid size-7 place-items-center rounded-lg border transition-colors ${
                activeDrawer === "google"
                  ? "border-rose-400/50 bg-rose-500/20 text-rose-200"
                  : "border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white"
              }`}
            >
              <Mail className="size-3.5" />
            </button>

            <button
              type="button"
              data-testid="agent-audit-toggle"
              aria-expanded={activeDrawer === "audit"}
              onClick={() => setActiveDrawer((d) => (d === "audit" ? "none" : "audit"))}
              aria-label="Agent Activity and Audit Logs"
              title="Agent Activity & Audit Trail"
              className={`grid size-7 place-items-center rounded-lg border transition-colors ${
                activeDrawer === "audit"
                  ? "border-indigo-400/50 bg-indigo-500/20 text-indigo-200"
                  : "border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white"
              }`}
            >
              <Activity className="size-3.5" />
            </button>

            <button
              type="button"
              onClick={handleNewChat}
              aria-label="New Chat"
              title="New Chat"
              className="grid size-7 place-items-center rounded-lg border border-white/10 bg-white/5 text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
            >
              <Plus className="size-3.5" />
            </button>

            <a
              href="http://localhost:3000"
              target="_blank"
              rel="noreferrer noopener"
              aria-label="Open Web Workspace"
              title="Open Web Workspace"
              className="grid size-7 place-items-center rounded-lg border border-white/10 bg-white/5 text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
            >
              <ExternalLink className="size-3.5" />
            </a>

            <button
              type="button"
              onClick={() => {
                if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
                  chrome.runtime.sendMessage(
                    { type: "MINDSPACE_CAPTURE_VISIBLE_TAB" },
                    (res?: { screenshotDataUrl?: string }) => {
                      onRequestChange({ kind: "snip", rawScreenshot: res?.screenshotDataUrl });
                    },
                  );
                } else {
                  onRequestChange({ kind: "snip", rawScreenshot: screenshot });
                }
              }}
              aria-label="Region Snip"
              title="Region Snip (Alt+Shift+B)"
              className="grid size-7 place-items-center rounded-lg border border-white/10 bg-white/5 text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
            >
              <Crop className="size-3.5" />
            </button>

            <button
              type="button"
              data-testid="overlay-snap-reset"
              onClick={resetOverlayPosition}
              aria-label="Reset position"
              title="Snap / Reset Position"
              className="grid size-7 place-items-center rounded-lg border border-white/10 bg-white/5 text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
            >
              <LocateFixed className="size-3.5" />
            </button>

            <button
              type="button"
              onClick={closeCleanly}
              aria-label="Close MindSpace overlay"
              title="Close (Esc)"
              className="grid size-7 place-items-center rounded-lg border border-white/10 bg-white/5 text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
            >
              <X className="size-3.5" />
            </button>
          </div>
        </header>

        {/* Sleek Context Pill + Multi-Tab Trigger + Scrollable Chat Workspace */}
        <div className="mindspace-bubble-wrap flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto overflow-x-hidden p-4">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <ContextPill
                title={title}
                domain={domain}
                saved={savedToMemory}
                redactionCount={redactionCount}
                cacheHit={cacheHit}
              />
            </div>
            <TabCompareDrawer
              attachedTabs={attachedTabs}
              onChangeAttachedTabs={setAttachedTabs}
            />
          </div>

          {errorNote && (
            <div className="mindspace-bubble-wrap rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[13px] text-rose-300">
              {errorNote}
            </div>
          )}

          {activeDrawer === "google" && (
            <GoogleServicesDrawer
              pageTitle={title}
              pageText={capturedText}
              pageUrl={pageUrl}
              onClose={() => setActiveDrawer("none")}
            />
          )}

          {activeDrawer === "audit" && (
            <AuditActivityDrawer onClose={() => setActiveDrawer("none")} />
          )}

          {/* Conversation Messages */}
          <div className="space-y-3">
            {messages.length === 0 && !streamingContent && !thinkingLabel && (
              <div className="rounded-xl border border-dashed border-white/10 bg-[#111625]/60 px-4 py-5 text-center text-[14.5px] text-slate-400">
                Choose a smart action below or ask anything about{" "}
                <span className="font-medium text-slate-200">{title || "this page"}</span>.
              </div>
            )}

            {messages.map((msg) =>
              msg.role === "user" ? (
                <div key={msg.id} className="flex justify-end">
                  <div className="mindspace-bubble-wrap max-w-[85%] rounded-xl rounded-br-sm bg-indigo-500/20 px-3.5 py-2 text-[14.5px] font-medium text-indigo-100">
                    {msg.content}
                  </div>
                </div>
              ) : (
                <div key={msg.id} className="space-y-2">
                  <AssistantMessageCard
                    content={msg.content}
                    topics={msg.topics}
                    saved={msg.saved}
                    onSeekVideo={handleSeekVideo}
                    onSaveNote={(text) => saveTextToMemory(text, msg.id)}
                  />
                  {(msg.gmailDraft || msg.googleAction) && (
                    <GmailActionCard
                      result={(msg.gmailDraft ?? msg.googleAction)!}
                      onOpenGooglePanel={() => setActiveDrawer("google")}
                    />
                  )}
                </div>
              ),
            )}

            {streamingContent && (
              <AssistantMessageCard
                content={streamingContent}
                topics={topics}
                saved={false}
                onSeekVideo={handleSeekVideo}
                onSaveNote={(text) => saveTextToMemory(text)}
              />
            )}

            {thinkingLabel && !streamingContent && (
              <div
                data-testid="thinking-pill"
                className="inline-flex items-center gap-2 rounded-full border border-indigo-400/25 bg-indigo-500/10 px-3.5 py-1.5 text-[12.5px] font-medium text-indigo-200"
              >
                <LoaderCircle className="size-3.5 animate-spin text-indigo-400" />
                <span>{thinkingLabel}</span>
              </div>
            )}
          </div>

          {agentWorkflow && (
            <AgentActivityFeed
              goal={agentWorkflow.goal}
              steps={agentWorkflow.steps}
              finalReport={agentWorkflow.finalReport}
              highlightsActive={highlightsActive}
              onApproveStep={(stepId) => void handleApproveAgentStep(stepId)}
              onSkipStep={handleSkipAgentStep}
              onClearHighlights={handleClearHighlights}
            />
          )}

          {proposals.map((prop) => (
            <TaskApprovalCard
              key={prop.id}
              proposal={prop}
              onResolved={(id, status) => {
                if (status === "dismissed") {
                  setProposals((prev) => prev.filter((p) => p.id !== id));
                }
              }}
            />
          ))}

          <div ref={feedEndRef} />
        </div>

        {/* Sticky Smart Chips + Modern Composer */}
        <div className="space-y-2.5 border-t border-white/10 bg-[#0d1220] px-4 py-3">
          <SmartChips chips={smartChips} disabled={streaming} onSelect={(c) => void handleSmartChip(c)} />

          {slashCommands.length > 0 && chatInput.trimStart().startsWith("/") && (
            <SlashCommandMenu
              commands={slashCommands}
              activeIndex={slashIndex}
              onSelect={handleSlashCommandSelect}
            />
          )}

          <div className="rounded-xl border border-white/10 bg-[#111625] p-2.5">
            {selectedQuote && (
              <div
                data-testid="selected-quote-chip"
                className="mb-2 flex items-center justify-between gap-2 rounded-lg border border-indigo-400/25 bg-indigo-500/10 px-2.5 py-1.5"
              >
                <div className="flex min-w-0 items-center gap-2 text-[12px] text-indigo-200">
                  <Quote className="size-3.5 shrink-0 text-indigo-400" />
                  <span className="truncate">
                    Selected text ({selectedQuote.length} chars)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedQuote(undefined)}
                  aria-label="Remove selected text"
                  title="Remove selected text"
                  className="grid size-5 shrink-0 place-items-center rounded text-indigo-300 hover:bg-white/10 hover:text-white"
                >
                  <X className="size-3" />
                </button>
              </div>
            )}

            {screenshot && (
              <div className="mb-2 flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#090d16] px-2.5 py-1.5">
                <div className="flex min-w-0 items-center gap-2">
                  <img
                    src={screenshot}
                    alt="Screenshot attachment preview"
                    className="h-8 w-12 shrink-0 rounded object-cover"
                  />
                  <span className="truncate text-[12px] font-medium text-slate-300">
                    Screenshot attached
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setScreenshot(undefined)}
                  aria-label="Remove screenshot"
                  title="Remove screenshot"
                  className="grid size-5 shrink-0 place-items-center rounded text-slate-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="size-3" />
                </button>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitComposer();
              }}
              className="flex items-end gap-2"
            >
              {!screenshot && (
                <button
                  type="button"
                  onClick={handleAttachScreenshot}
                  aria-label="Attach screenshot"
                  title="Capture visible tab screenshot"
                  className="grid size-8 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white"
                >
                  <Camera className="size-4" />
                </button>
              )}

              <textarea
                ref={textareaRef}
                rows={1}
                value={chatInput}
                onChange={(e) => {
                  setChatInput(e.target.value);
                  setSlashIndex(0);
                }}
                onKeyDown={(e) => {
                  handleOverlayKeyEvent(e.nativeEvent, { insideOverlay: true });
                  if (slashCommands.length > 0 && chatInput.trimStart().startsWith("/")) {
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setSlashIndex((i) => (i + 1) % slashCommands.length);
                      return;
                    }
                    if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setSlashIndex((i) => (i - 1 + slashCommands.length) % slashCommands.length);
                      return;
                    }
                  }
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    submitComposer();
                  }
                }}
                placeholder={
                  overlayMode === "agent"
                    ? "Describe an automated browser task or type /..."
                    : "Ask about this page or type / for commands..."
                }
                aria-label="Ask MindSpace about this page"
                className="max-h-[140px] min-h-[36px] min-w-0 flex-1 resize-none bg-transparent px-1.5 py-1.5 text-[14.5px] leading-snug text-white placeholder:text-slate-500 focus:outline-none"
              />

              <button
                type="submit"
                disabled={streaming || chatInput.trim().length < 2}
                aria-label="Send message"
                className="grid size-8 shrink-0 place-items-center rounded-lg bg-indigo-500 text-white hover:bg-indigo-400 disabled:opacity-40"
              >
                {streaming ? (
                  <LoaderCircle className="size-4 animate-spin" />
                ) : (
                  <Send className="size-4" />
                )}
              </button>
            </form>
          </div>
        </div>

        <footer className="flex items-center justify-between border-t border-white/10 bg-[#090d16] px-4 py-2 text-[11.5px] text-slate-400">
          <span>MindSpace AI</span>
          <span>Alt + B · Esc to close</span>
        </footer>
      </section>
    </div>
  );
}

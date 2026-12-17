import {
  CheckCircle2,
  Laptop,
  Link2,
  LogOut,
  Moon,
  SlidersHorizontal,
  Sparkles,
  Sun,
  User,
  X,
} from "lucide-react";
import { useState } from "react";

import { ConnectedServices } from "@/components/mindspace/connected-services";
import type { ReasoningTrace } from "@/lib/memory-items";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

type SettingsTab = "general" | "connections" | "preferences";

export function SettingsModal({
  open,
  initialTab = "general",
  onClose,
  userName,
  userEmail,
  signedIn,
  isDemo,
  onSignOut,
  showAgentReasoning,
  onToggleAgentReasoning,
}: {
  open: boolean;
  initialTab?: SettingsTab;
  onClose: () => void;
  userName: string;
  userEmail: string;
  signedIn: boolean;
  isDemo: boolean;
  onSignOut: () => void;
  showAgentReasoning: boolean;
  onToggleAgentReasoning: (next: boolean) => void;
}) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const { theme, setTheme } = useTheme();

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-[24px] border border-border bg-card shadow-2xl animate-rise"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div>
            <h2 className="text-[18px] font-bold text-foreground">Account & Preferences</h2>
            <p className="text-[12.5px] text-muted-foreground">
              Manage your appearance, connected Google apps, and workspace preferences.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="rounded-full p-2 text-muted-foreground hover:bg-muted"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Clean Consumer Tabs */}
        <div className="flex gap-1.5 border-b border-border bg-muted/35 px-6 py-2.5">
          {[
            { id: "general" as const, label: "Profile & Theme", icon: User },
            { id: "connections" as const, label: "Connected Apps", icon: Link2 },
            { id: "preferences" as const, label: "Preferences", icon: SlidersHorizontal },
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12.5px] font-medium transition-all",
                tab === id
                  ? "bg-card text-foreground shadow-2xs border border-border font-semibold"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="scrollbar-slim flex-1 overflow-y-auto p-6">
          {tab === "general" && (
            <div className="space-y-6">
              {/* Profile Card */}
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-background p-4">
                <div>
                  <p className="text-[15px] font-bold text-foreground">{userName}</p>
                  <p className="text-[12.5px] text-muted-foreground">{userEmail}</p>
                  {isDemo && (
                    <span className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                      Local Demo Mode
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onSignOut();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-[12.5px] font-semibold text-foreground hover:bg-muted"
                >
                  <LogOut className="size-3.5" />
                  <span>{isDemo ? "Sign In with Account" : "Sign Out"}</span>
                </button>
              </div>

              {/* Theme Switcher */}
              <div className="space-y-3">
                <div>
                  <h3 className="text-[14.5px] font-semibold text-foreground">Appearance</h3>
                  <p className="text-[12.5px] text-muted-foreground">
                    Warm Off-White is the default calm look, with a dark mode anytime you want it.
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  {[
                    { id: "light" as const, label: "Warm Light", icon: Sun },
                    { id: "dark" as const, label: "Calm Dark", icon: Moon },
                    { id: "system" as const, label: "System", icon: Laptop },
                  ].map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setTheme(id)}
                      className={cn(
                        "flex items-center justify-center gap-2 rounded-2xl border px-3 py-2.5 text-[13px] font-medium transition-all",
                        theme === id
                          ? "border-primary bg-primary/10 text-primary font-semibold"
                          : "border-border bg-background text-foreground hover:bg-muted",
                      )}
                    >
                      <Icon className="size-4" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === "connections" && (
            <div className="space-y-2">
              <div className="mb-2">
                <h3 className="text-[15px] font-semibold text-foreground">
                  Google Workspace Connections
                </h3>
                <p className="text-[12.5px] text-muted-foreground">
                  Connect your Google account so MindSpace can save calendar events, track expenses
                  in Sheets, and draft emails seamlessly.
                </p>
              </div>
              <ConnectedServices signedIn={signedIn} userEmail={userEmail} />
            </div>
          )}

          {tab === "preferences" && (
            <div className="space-y-5">
              <div className="rounded-2xl border border-border bg-background p-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <Sparkles className="size-4 text-primary" />
                      <h3 className="text-[14.5px] font-semibold text-foreground">
                        Show Agent Reasoning (Advanced)
                      </h3>
                    </div>
                    <p className="text-[12.5px] leading-relaxed text-muted-foreground">
                      When enabled, adds a subtle{" "}
                      <span className="font-medium text-foreground">
                        “View how MindSpace did this”
                      </span>{" "}
                      link on memory cards and answers so you can inspect step-by-step execution.
                    </p>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={showAgentReasoning}
                    onClick={() => onToggleAgentReasoning(!showAgentReasoning)}
                    className={cn(
                      "relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors",
                      showAgentReasoning ? "bg-primary" : "bg-stone-300 dark:bg-stone-700",
                    )}
                  >
                    <span
                      className={cn(
                        "pointer-events-none inline-block size-5 rounded-full bg-white shadow-sm transition-transform",
                        showAgentReasoning ? "translate-x-5" : "translate-x-0",
                      )}
                    />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** Optional Drawer shown ONLY when user enables Show Agent Reasoning and clicks "View how MindSpace did this" */
export function ReasoningDrawer({
  trace,
  onClose,
}: {
  trace: ReasoningTrace | null;
  onClose: () => void;
}) {
  if (!trace) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/30 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-md flex-col border-l border-border bg-card p-6 shadow-2xl animate-rise"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border pb-4">
          <div className="flex items-center gap-2">
            <Sparkles className="size-4 text-primary" />
            <h3 className="text-[16px] font-bold text-foreground">How MindSpace did this</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close reasoning drawer"
            className="rounded-full p-1.5 text-muted-foreground hover:bg-muted"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="scrollbar-slim mt-5 flex-1 space-y-5 overflow-y-auto">
          <div className="rounded-2xl border border-border bg-background p-4">
            <p className="text-[11.5px] font-semibold uppercase tracking-wide text-muted-foreground">
              Goal
            </p>
            <p className="mt-1 text-[14px] font-medium text-foreground">{trace.goal}</p>
            {trace.durationMs !== undefined && (
              <p className="mt-2 text-[12px] text-muted-foreground">
                Completed in {trace.durationMs} ms
              </p>
            )}
          </div>

          <div className="space-y-3">
            <p className="text-[11.5px] font-semibold uppercase tracking-wide text-muted-foreground">
              Steps Executed
            </p>
            {trace.steps.map((step, i) => (
              <div
                key={i}
                className="flex items-start gap-3 rounded-2xl border border-border bg-background/70 p-3.5"
              >
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-foreground">{step.agent}</p>
                  <p className="mt-0.5 text-[12.5px] text-muted-foreground">{step.action}</p>
                  {step.detail && (
                    <p className="mt-1 text-[11.5px] text-muted-foreground/80">{step.detail}</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

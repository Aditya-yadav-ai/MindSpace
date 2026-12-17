import { CheckCircle2, Sparkles, X } from "lucide-react";

import type { ReasoningTrace } from "@/lib/memory-items";
import { cn } from "@/lib/utils";

/**
 * Minimal glowing AI/Agent Activity indicator for the top header bar.
 * Never clutters the default screen with debug text — only pulses while active
 * and opens the optional trace drawer when clicked.
 */
export function AgentActivityOrb({
  active = false,
  hasTrace = false,
  onClick,
}: {
  active?: boolean;
  hasTrace?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Inspect AI activity"
      title={active ? "AI is working..." : "View subtle activity trace"}
      className={cn(
        "relative grid size-7 place-items-center rounded-lg border border-border bg-card transition-all hover:border-primary/40",
        active && "border-primary/50 shadow-[0_0_16px_rgba(99,102,241,0.45)]",
      )}
    >
      <Sparkles
        className={cn(
          "size-3.5 text-primary transition-transform",
          active && "animate-pulse scale-110",
        )}
      />
      {(active || hasTrace) && (
        <span
          className={cn(
            "absolute -right-0.5 -top-0.5 size-2 rounded-full bg-primary",
            active && "animate-ping",
          )}
        />
      )}
    </button>
  );
}

/** Optional expandable trace drawer, hidden unless user clicks the glowing AI icon or Settings. */
export function AgentTraceDrawer({
  trace,
  open,
  onClose,
}: {
  trace: ReasoningTrace | null;
  open: boolean;
  onClose: () => void;
}) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-xs"
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-sm flex-col border-l border-border bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div className="flex items-center gap-2">
            <Sparkles className="size-4 text-primary" />
            <h3 className="text-[13.5px] font-semibold text-foreground">Activity Trace</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close trace"
            className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="scrollbar-slim flex-1 space-y-3 overflow-y-auto p-4">
          {!trace ? (
            <p className="rounded-xl border border-border bg-background p-3.5 text-[12.5px] text-muted-foreground">
              Run any capture, summary, or Workspace action to inspect execution steps here.
            </p>
          ) : (
            <>
              <div className="rounded-xl border border-border bg-background p-3.5">
                <p className="text-[12.5px] font-semibold text-foreground">{trace.goal}</p>
                <p className="mt-1 text-[12px] text-muted-foreground">{trace.summary}</p>
                {trace.durationMs != null && (
                  <p className="mt-2 font-mono text-[10.5px] text-muted-foreground">
                    Completed in {trace.durationMs} ms
                  </p>
                )}
              </div>

              <div className="space-y-2">
                {trace.steps.map((step, i) => (
                  <div
                    key={`${step.agent}-${i}`}
                    className="flex items-start gap-2.5 rounded-xl border border-border bg-background p-3"
                  >
                    <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-positive" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[12px] font-medium text-foreground">{step.agent}</p>
                      <p className="mt-0.5 text-[11.5px] text-muted-foreground">{step.action}</p>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}

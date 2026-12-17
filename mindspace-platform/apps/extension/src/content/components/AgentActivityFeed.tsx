import React from "react";
import {
  Bot,
  CheckCircle2,
  Eraser,
  LoaderCircle,
  ShieldAlert,
  XCircle,
} from "lucide-react";

import type { AgentActionStep } from "@mindspace/shared";

export function AgentActivityFeed({
  goal,
  steps,
  finalReport,
  highlightsActive,
  onApproveStep,
  onSkipStep,
  onClearHighlights,
}: {
  goal: string;
  steps: AgentActionStep[];
  finalReport?: string | undefined;
  highlightsActive: boolean;
  onApproveStep: (stepId: string) => void;
  onSkipStep: (stepId: string) => void;
  onClearHighlights: () => void;
}) {
  if (steps.length === 0) return null;

  return (
    <div
      data-testid="agent-activity-feed"
      className="mindspace-bubble-wrap space-y-2.5 rounded-xl border border-indigo-500/30 bg-[#111625] p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <div className="grid size-6 shrink-0 place-items-center rounded-md bg-indigo-500/20 text-indigo-300">
            <Bot className="size-3.5" />
          </div>
          <span className="truncate text-[12.5px] font-semibold text-white">
            Agent Workflow · {goal}
          </span>
        </div>
        {highlightsActive && (
          <button
            type="button"
            onClick={onClearHighlights}
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-amber-400/30 bg-amber-500/10 px-2 py-1 text-[11px] font-medium text-amber-200 hover:bg-amber-500/20"
          >
            <Eraser className="size-3" />
            <span>Clear Highlights</span>
          </button>
        )}
      </div>

      <ol className="space-y-2">
        {steps.map((step) => (
          <li
            key={step.id}
            className="rounded-lg border border-white/10 bg-[#090d16] px-3 py-2 text-[12.5px]"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                {step.status === "completed" && (
                  <CheckCircle2 className="size-3.5 shrink-0 text-emerald-400" />
                )}
                {step.status === "running" && (
                  <LoaderCircle className="size-3.5 shrink-0 animate-spin text-indigo-400" />
                )}
                {step.status === "blocked" && (
                  <ShieldAlert className="size-3.5 shrink-0 text-amber-400" />
                )}
                {step.status === "failed" && (
                  <XCircle className="size-3.5 shrink-0 text-rose-400" />
                )}
                {step.status === "pending" && (
                  <span className="size-2 shrink-0 rounded-full bg-slate-500" />
                )}
                <span className="truncate font-medium text-slate-200">{step.label}</span>
              </div>
              <span className="shrink-0 rounded bg-white/5 px-1.5 py-0.5 text-[10.5px] uppercase tracking-wide text-slate-400">
                {step.status}
              </span>
            </div>

            {step.resultSummary && (
              <p className="mt-1 text-[11.5px] text-slate-400">{step.resultSummary}</p>
            )}

            {step.status === "blocked" && step.requiresApproval && (
              <div className="mt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onApproveStep(step.id)}
                  className="rounded-md bg-indigo-500 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-indigo-400"
                >
                  Approve & Run
                </button>
                <button
                  type="button"
                  onClick={() => onSkipStep(step.id)}
                  className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-white/10"
                >
                  Skip
                </button>
              </div>
            )}
          </li>
        ))}
      </ol>

      {finalReport && (
        <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 text-[12px] text-emerald-200">
          {finalReport}
        </div>
      )}
    </div>
  );
}

import { Calendar, Check, Clock, X } from "lucide-react";
import { useState } from "react";

import type { DetectedTaskProposal } from "@mindspace/shared";

import { getConfiguredApiBase } from "../lib/api-client.js";

export function TaskApprovalCard({
  proposal,
  onResolved,
}: {
  proposal: DetectedTaskProposal;
  onResolved: (id: string, status: "scheduled" | "dismissed") => void;
}) {
  const [title, setTitle] = useState(proposal.title);
  const [startLocal, setStartLocal] = useState(() => proposal.startAtIso.slice(0, 16));
  const [endLocal, setEndLocal] = useState(() => proposal.endAtIso.slice(0, 16));
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<"pending_approval" | "scheduled" | "dismissed">(
    proposal.status,
  );

  async function handleAction(nextStatus: "scheduled" | "dismissed") {
    if (busy) return;
    setBusy(true);
    try {
      const apiBase = await getConfiguredApiBase();
      if (nextStatus === "scheduled") {
        // Persist approved schedule onto MindSpace's built-in calendar
        const startAt = new Date(startLocal).toISOString();
        const endAt = new Date(endLocal).toISOString();
        const patchRes = await fetch(`${apiBase}/v1/calendar/${encodeURIComponent(proposal.id)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title, startAt, endAt, status: "scheduled" }),
        }).catch(() => null);

        if (!patchRes || !patchRes.ok) {
          await fetch(`${apiBase}/v1/calendar`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              title,
              description: proposal.description,
              startAt,
              endAt,
              status: "scheduled",
              priority: proposal.priority,
            }),
          }).catch(() => {});
        }
      } else {
        await fetch(`${apiBase}/v1/calendar/${encodeURIComponent(proposal.id)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "dismissed" }),
        }).catch(() => {});
      }

      setStatus(nextStatus);
      onResolved(proposal.id, nextStatus);
    } finally {
      setBusy(false);
    }
  }

  if (status === "dismissed") {
    return null;
  }

  return (
    <div className="rounded-xl border border-indigo-500/25 bg-slate-900/90 p-3 text-slate-100">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-indigo-400">
          <Calendar className="size-3.5" />
          <span>Detected Task — Needs Approval</span>
        </div>
        {status === "scheduled" && (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-400">
            <Check className="size-3" />
            Scheduled
          </span>
        )}
      </div>

      <input
        type="text"
        aria-label="Task title"
        value={title}
        disabled={status === "scheduled"}
        onChange={(e) => setTitle(e.target.value)}
        className="mb-2 h-8 w-full rounded-lg border border-white/10 bg-[#090d16] px-2.5 text-[12px] text-slate-100 outline-none focus:border-indigo-500"
      />

      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className="mb-1 flex items-center gap-1 text-[10px] text-slate-400">
            <Clock className="size-2.5" />
            Start
          </span>
          <input
            type="datetime-local"
            value={startLocal}
            disabled={status === "scheduled"}
            onChange={(e) => setStartLocal(e.target.value)}
            className="h-7 w-full rounded-lg border border-white/10 bg-[#090d16] px-2 text-[11px] text-slate-200 outline-none focus:border-indigo-500"
          />
        </label>

        <label className="block">
          <span className="mb-1 flex items-center gap-1 text-[10px] text-slate-400">
            <Clock className="size-2.5" />
            End
          </span>
          <input
            type="datetime-local"
            value={endLocal}
            disabled={status === "scheduled"}
            onChange={(e) => setEndLocal(e.target.value)}
            className="h-7 w-full rounded-lg border border-white/10 bg-[#090d16] px-2 text-[11px] text-slate-200 outline-none focus:border-indigo-500"
          />
        </label>
      </div>

      {status === "pending_approval" && (
        <div className="mt-2.5 flex justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleAction("dismissed")}
            className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:bg-white/5"
          >
            <X className="size-3" />
            <span>Dismiss</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleAction("scheduled")}
            className="inline-flex items-center gap-1 rounded-lg bg-indigo-500 px-3 py-1 text-[11px] font-semibold text-white hover:bg-indigo-400"
          >
            <Check className="size-3" />
            <span>{busy ? "Saving..." : "Approve & Schedule"}</span>
          </button>
        </div>
      )}
    </div>
  );
}

import { useEffect, useState } from "react";
import { Activity, RefreshCw, X } from "lucide-react";

import type { AuditLogEntry } from "@mindspace/shared";

import { getAgentAuditLogsViaExtension } from "../../lib/api-client.js";

export function AuditActivityDrawer({ onClose }: { onClose: () => void }) {
  const [entries, setEntries] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);

  async function loadLogs() {
    setLoading(true);
    const list = await getAgentAuditLogsViaExtension();
    setEntries(list);
    setLoading(false);
  }

  useEffect(() => {
    void loadLogs();
  }, []);

  return (
    <div
      data-testid="agent-audit-drawer"
      className="mindspace-bubble-wrap space-y-2.5 rounded-xl border border-indigo-400/30 bg-[#111625] p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity className="size-4 text-indigo-400" />
          <span className="text-[13px] font-semibold text-white">Agent Activity & Audit Trail</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void loadLogs()}
            aria-label="Refresh audit logs"
            className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Agent Activity"
            className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="size-3.5" />
          </button>
        </div>
      </div>

      {entries.length === 0 ? (
        <p className="rounded-lg border border-white/10 bg-[#090d16] px-3 py-2 text-[12px] text-slate-400">
          {loading
            ? "Loading execution logs..."
            : "No audit events recorded yet. Run an agent workflow or Gmail draft."}
        </p>
      ) : (
        <ul className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
          {entries.map((item, idx) => (
            <li
              key={`${item.timestamp}-${idx}`}
              className="rounded-lg border border-white/10 bg-[#090d16] px-2.5 py-2 text-[11.5px]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono font-semibold text-indigo-300">{item.event}</span>
                <span className="rounded bg-white/5 px-1.5 py-0.5 text-[10px] uppercase text-slate-300">
                  {item.status}
                </span>
              </div>
              <p className="mt-1 text-slate-300">{item.detail}</p>
              <p className="mt-0.5 text-[10px] text-slate-500">
                {item.actor} · {item.timestamp}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

import React from "react";
import { Terminal } from "lucide-react";

import type { SlashCommandItem } from "../slash-commands.js";

export function SlashCommandMenu({
  commands,
  activeIndex,
  onSelect,
}: {
  commands: SlashCommandItem[];
  activeIndex: number;
  onSelect: (cmd: SlashCommandItem) => void;
}) {
  if (commands.length === 0) return null;

  return (
    <div
      data-testid="slash-command-menu"
      role="listbox"
      aria-label="Slash commands"
      className="mb-2 overflow-hidden rounded-xl border border-indigo-400/30 bg-[#0b101d] shadow-xl"
    >
      <div className="flex items-center gap-1.5 border-b border-white/10 px-3 py-1.5 text-[11px] font-medium text-indigo-300">
        <Terminal className="size-3" />
        <span>Commands</span>
      </div>
      <div className="divide-y divide-white/5">
        {commands.map((cmd, idx) => {
          const isSelected = idx === activeIndex;
          return (
            <button
              key={cmd.command}
              type="button"
              role="option"
              aria-selected={isSelected}
              onClick={() => onSelect(cmd)}
              className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors ${
                isSelected ? "bg-indigo-500/20 text-white" : "text-slate-300 hover:bg-white/5"
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[12px] font-semibold text-indigo-300">
                    {cmd.command}
                  </span>
                  <span className="text-[12px] font-medium text-slate-200">{cmd.label}</span>
                </div>
                <p className="truncate text-[11px] text-slate-400">{cmd.description}</p>
              </div>
              <span className="shrink-0 rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] uppercase text-slate-400">
                {cmd.mode}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

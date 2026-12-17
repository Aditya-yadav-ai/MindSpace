import { Sparkles } from "lucide-react";

import type { SmartActionChip } from "../smart-chips.js";

export function SmartChips({
  chips,
  disabled,
  onSelect,
}: {
  chips: SmartActionChip[];
  disabled: boolean;
  onSelect: (chip: SmartActionChip) => void;
}) {
  return (
    <div
      data-testid="smart-action-chips"
      className="flex flex-wrap items-center gap-1.5"
    >
      {chips.map((chip) => (
        <button
          key={chip.id}
          type="button"
          disabled={disabled}
          onClick={() => onSelect(chip)}
          className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#111625] px-2.5 py-1 text-[11px] font-medium text-slate-200 transition-colors hover:border-indigo-400/50 hover:bg-indigo-500/15 hover:text-white disabled:opacity-45"
        >
          <Sparkles className="size-2.5 text-indigo-400" />
          <span>{chip.label}</span>
        </button>
      ))}
    </div>
  );
}

import {
  Calendar,
  Camera,
  FileSpreadsheet,
  FileText,
  LayoutGrid,
  Mail,
  Search,
  Settings,
} from "lucide-react";

import { cn } from "@/lib/utils";

export type RailActionId =
  "capture" | "gmail" | "calendar" | "sheets" | "docs" | "apps" | "search" | "settings" | "profile";

/**
 * Gemini-inspired 56px (w-14) slim vertical icon sidebar shared identically
 * between the Chrome Extension Side Panel and the Web Workspace.
 */
export function GeminiRail({
  aiActive = false,
  hasCapture = false,
  activePopover = null,
  lastActionSummary,
  userInitial = "A",
  onToggleActivityTooltip,
  onTriggerCapture,
  onTriggerService,
  onTogglePopover,
}: {
  aiActive?: boolean;
  hasCapture?: boolean;
  activePopover?: "activity" | "apps" | "search" | "settings" | "profile" | null;
  lastActionSummary?: string | undefined;
  userInitial?: string;
  onToggleActivityTooltip: () => void;
  onTriggerCapture: () => void;
  onTriggerService: (service: "gmail" | "calendar" | "sheets" | "docs") => void;
  onTogglePopover: (id: "apps" | "search" | "settings" | "profile") => void;
}) {
  return (
    <aside
      aria-label="MindSpace navigation rail"
      className="relative z-20 flex h-full w-14 shrink-0 flex-col items-center justify-between border-r border-border bg-card/70 py-3 backdrop-blur-md select-none"
    >
      {/* Top Group: Glowing ✦ Agent Symbol + Core 1-Click Workspace Actions */}
      <div className="flex flex-col items-center gap-2">
        {/* Top Glowing Star / Spark Agent Activity Symbol */}
        <div className="relative">
          <button
            type="button"
            onClick={onToggleActivityTooltip}
            aria-label="MindSpace Agent Activity"
            title={lastActionSummary || "MindSpace AI Ready"}
            className={cn(
              "relative grid size-9 place-items-center rounded-xl transition-all",
              "bg-gradient-to-br from-indigo-500/20 via-violet-500/20 to-fuchsia-500/10",
              "border border-indigo-400/30 hover:border-indigo-400/60",
              aiActive &&
                "animate-pulse shadow-[0_0_20px_rgba(129,140,248,0.65)] ring-2 ring-indigo-400/40",
              activePopover === "activity" && "ring-2 ring-indigo-400/50",
            )}
          >
            <span
              className={cn(
                "text-[18px] leading-none text-indigo-400 drop-shadow-[0_0_10px_rgba(129,140,248,0.8)]",
                aiActive && "animate-spin",
              )}
            >
              ✦
            </span>
          </button>

          {/* Subtle Lightweight Action Summary Tooltip */}
          {activePopover === "activity" && (
            <div className="absolute left-12 top-0 z-50 w-56 rounded-2xl border border-border bg-card p-3 shadow-2xl">
              <p className="text-[11px] font-semibold tracking-wide text-indigo-400">
                ✦ {aiActive ? "Working quietly..." : "Background Activity"}
              </p>
              <p className="mt-1 text-[11.5px] leading-relaxed text-foreground">
                {lastActionSummary ||
                  "Ready — press Alt + B on any tab or pick a Google tool to act immediately."}
              </p>
            </div>
          )}
        </div>

        <div className="my-1 h-px w-6 bg-border" />

        {/* ⌥B / Camera: New Capture */}
        <RailButton label="New Capture (Alt + B)" onClick={onTriggerCapture} dot={hasCapture}>
          <div className="relative flex flex-col items-center leading-none">
            <Camera className="size-[17px] text-foreground/85" />
            <span className="mt-0.5 text-[8px] font-medium tracking-tight text-muted-foreground">
              ⌥B
            </span>
          </div>
        </RailButton>

        {/* ✉ Mail Agent (Gmail) */}
        <RailButton label="Draft Email (Gmail)" onClick={() => onTriggerService("gmail")}>
          <Mail className="size-[17px] text-[#EA4335]" />
        </RailButton>

        {/* 📅 Calendar Agent */}
        <RailButton label="Add to Google Calendar" onClick={() => onTriggerService("calendar")}>
          <Calendar className="size-[17px] text-[#6366F1]" />
        </RailButton>

        {/* 📊 Sheets Agent */}
        <RailButton label="Log to Google Sheets" onClick={() => onTriggerService("sheets")}>
          <FileSpreadsheet className="size-[17px] text-[#10B981]" />
        </RailButton>

        {/* 📄 Docs Agent */}
        <RailButton label="Save to Google Docs" onClick={() => onTriggerService("docs")}>
          <FileText className="size-[17px] text-sky-400" />
        </RailButton>

        {/* ⚄ Apps Hub (Remaining Google Workspace Apps) */}
        <RailButton
          label="Google Workspace Apps Hub"
          active={activePopover === "apps"}
          onClick={() => onTogglePopover("apps")}
        >
          <LayoutGrid className="size-[17px] text-foreground/80" />
        </RailButton>

        {/* 🔍 Search / Memory */}
        <RailButton
          label="Search Captures & PDFs"
          active={activePopover === "search"}
          onClick={() => onTogglePopover("search")}
        >
          <Search className="size-[17px] text-foreground/80" />
        </RailButton>
      </div>

      {/* Bottom Group: Settings + User Profile Avatar ('A') */}
      <div className="flex flex-col items-center gap-2">
        <RailButton
          label="Settings"
          active={activePopover === "settings"}
          onClick={() => onTogglePopover("settings")}
        >
          <Settings className="size-[17px] text-muted-foreground" />
        </RailButton>

        <button
          type="button"
          onClick={() => onTogglePopover("profile")}
          aria-label="User Profile"
          title="Aditya Yadav"
          className={cn(
            "grid size-8 place-items-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 text-[12px] font-semibold text-white shadow-sm transition-transform hover:scale-105",
            activePopover === "profile" && "ring-2 ring-indigo-400/60",
          )}
        >
          {userInitial}
        </button>
      </div>
    </aside>
  );
}

function RailButton({
  label,
  active = false,
  dot = false,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  dot?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn(
        "relative grid size-9 place-items-center rounded-xl transition-colors",
        active ? "bg-primary/15 text-primary ring-1 ring-primary/30" : "hover:bg-muted/80",
      )}
    >
      {children}
      {dot && (
        <span className="absolute right-1 top-1 size-1.5 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.9)]" />
      )}
    </button>
  );
}

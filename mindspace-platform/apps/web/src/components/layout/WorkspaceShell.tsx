"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  CalendarClock,
  GitFork,
  Keyboard,
  Layers,
  MessageSquareQuote,
  Sparkles,
  WifiOff,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { CommandPalette } from "@/components/layout/CommandPalette";
import { checkApiHealth, type DataSourceMode } from "@/lib/api";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { href: "/", label: "Captures", icon: Layers },
  { href: "/chat", label: "RAG Chat", icon: MessageSquareQuote },
  { href: "/graph", label: "Knowledge Graph", icon: GitFork },
  { href: "/calendar", label: "Calendar", icon: CalendarClock },
  { href: "/activity", label: "Google & Activity", icon: Activity },
] as const;

export function WorkspaceShell({
  children,
  sourceMode,
  subtitle,
}: {
  children: React.ReactNode;
  sourceMode?: DataSourceMode;
  subtitle?: string;
}) {
  const pathname = usePathname();
  const [paletteOpen, setPaletteOpen] = React.useState(false);

  const healthQuery = useQuery({
    queryKey: ["api-health"],
    queryFn: checkApiHealth,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const isOffline = healthQuery.data === false || sourceMode === "demo_fallback";

  return (
    <div className="min-h-screen bg-[#FAF8F5] text-[#1C1917] flex flex-col">
      <header className="sticky top-0 z-30 border-b border-[#E8E4DD]/90 bg-[#FAF8F5]/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-3">
          <div className="flex items-center gap-3">
            <Link href="/" className="flex items-center gap-2.5 group">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#1C1917] text-amber-300 shadow-xs transition-transform group-hover:scale-105">
                <Sparkles className="h-4 w-4" />
              </span>
              <div>
                <div className="text-sm font-semibold tracking-tight text-[#1C1917]">MindSpace</div>
                <div className="text-[11px] text-[#78716C]">
                  {subtitle || "Personal AI Memory Workspace"}
                </div>
              </div>
            </Link>
          </div>

          <nav
            aria-label="Primary Workspace"
            className="flex items-center gap-1 rounded-2xl border border-[#E8E4DD] bg-white/95 p-1 shadow-[0_1px_2px_rgba(28,25,23,0.04)]"
          >
            {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
              const active = pathname === href;
              return (
                <Link
                  key={href}
                  href={href}
                  className={cn(
                    "flex items-center gap-2 rounded-xl px-3.5 py-1.5 text-xs font-medium transition-all",
                    active
                      ? "bg-[#1C1917] text-[#FAF8F5] shadow-xs"
                      : "text-[#57534E] hover:bg-[#F4F0E8] hover:text-[#1C1917]",
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="hidden sm:inline-flex cursor-pointer"
              aria-label="Open Command Palette"
            >
              <Badge
                variant="default"
                className="gap-1.5 border-[#E8E4DD] bg-white/90 py-1 text-[11px] text-[#57534E] hover:border-[#D6D0C4]"
              >
                <Keyboard className="h-3 w-3 text-[#78716C]" />
                <span>⌘K · J/K Nav · Enter Open · Esc</span>
              </Badge>
            </button>
          </div>
        </div>
      </header>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />

      {isOffline && (
        <div
          role="alert"
          className="mx-auto mt-3 flex w-full max-w-7xl items-center justify-between gap-2 rounded-xl border border-amber-300/70 bg-amber-50/90 px-4 py-2 text-xs text-amber-900"
        >
          <div className="flex items-center gap-2">
            <WifiOff className="h-3.5 w-3.5 shrink-0 text-amber-700" />
            <span>
              Backend offline or unreachable — showing local demo memory data. Reconnect API to sync live updates.
            </span>
          </div>
        </div>
      )}

      <main className="mx-auto w-full max-w-7xl flex-1 px-5 py-6">{children}</main>
    </div>
  );
}

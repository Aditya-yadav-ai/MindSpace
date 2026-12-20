"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  CalendarClock,
  Download,
  FileText,
  GitFork,
  Layers,
  MessageSquareQuote,
  RotateCcw,
  Search,
  X,
} from "lucide-react";

import { fetchCaptures } from "@/lib/api";
import { resolveCommandPaletteKeyAction } from "@/lib/palette-keys";
import { cn } from "@/lib/utils";

interface PaletteItem {
  id: string;
  section: "Routes" | "Actions" | "Saved Captures";
  label: string;
  hint?: string;
  icon: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
}

export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
}) {
  const router = useRouter();
  const [search, setSearch] = React.useState("");
  const [activeIndex, setActiveIndex] = React.useState(0);
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const previousFocusRef = React.useRef<HTMLElement | null>(null);
  const optionRefs = React.useRef<Record<number, HTMLButtonElement | null>>({});

  const capturesQuery = useQuery({
    queryKey: ["palette-captures"],
    queryFn: fetchCaptures,
    enabled: open,
    staleTime: 30_000,
  });

  const items = React.useMemo<PaletteItem[]>(() => {
    const routes: PaletteItem[] = [
      {
        id: "route-captures",
        section: "Routes",
        label: "Captures Home",
        hint: "/",
        icon: Layers,
        onSelect: () => {
          onOpenChange(false);
          router.push("/");
        },
      },
      {
        id: "route-chat",
        section: "Routes",
        label: "Hybrid RAG Chat",
        hint: "/chat",
        icon: MessageSquareQuote,
        onSelect: () => {
          onOpenChange(false);
          router.push("/chat");
        },
      },
      {
        id: "route-graph",
        section: "Routes",
        label: "Semantic Knowledge Graph",
        hint: "/graph",
        icon: GitFork,
        onSelect: () => {
          onOpenChange(false);
          router.push("/graph");
        },
      },
      {
        id: "route-calendar",
        section: "Routes",
        label: "Built-In Calendar",
        hint: "/calendar",
        icon: CalendarClock,
        onSelect: () => {
          onOpenChange(false);
          router.push("/calendar");
        },
      },
      {
        id: "route-activity",
        section: "Routes",
        label: "Google Services & Agent Activity",
        hint: "/activity",
        icon: Activity,
        onSelect: () => {
          onOpenChange(false);
          router.push("/activity");
        },
      },
    ];

    const actions: PaletteItem[] = [
      {
        id: "action-export-md",
        section: "Actions",
        label: "Export Current Session as Markdown",
        hint: ".md",
        icon: Download,
        onSelect: () => {
          onOpenChange(false);
          window.dispatchEvent(new CustomEvent("mindspace:export-markdown"));
        },
      },
      {
        id: "action-clear-chat",
        section: "Actions",
        label: "Clear Chat",
        hint: "/chat",
        icon: RotateCcw,
        onSelect: () => {
          onOpenChange(false);
          window.dispatchEvent(new CustomEvent("mindspace:clear-chat"));
        },
      },
    ];

    const captureItems: PaletteItem[] = (capturesQuery.data?.captures ?? [])
      .slice(0, 8)
      .map((cap) => ({
        id: `cap-${cap.id}`,
        section: "Saved Captures",
        label: cap.title,
        hint: cap.domain,
        icon: FileText,
        onSelect: () => {
          onOpenChange(false);
          router.push(`/chat?captureId=${encodeURIComponent(cap.id)}`);
        },
      }));

    const all = [...routes, ...actions, ...captureItems];
    const q = search.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.section.toLowerCase().includes(q) ||
        (item.hint || "").toLowerCase().includes(q),
    );
  }, [capturesQuery.data?.captures, search, router, onOpenChange]);

  // Capture-phase window listener guarantees Cmd+K, Escape, ArrowUp/Down, and Enter work regardless of focus target
  React.useEffect(() => {
    const onWindowKeyDown = (e: KeyboardEvent) => {
      const action = resolveCommandPaletteKeyAction({
        key: e.key,
        metaKey: e.metaKey,
        ctrlKey: e.ctrlKey,
        open,
        activeIndex,
        itemCount: items.length,
      });

      if (action.type === "noop") return;

      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();

      if (action.type === "toggle") {
        onOpenChange(!open);
      } else if (action.type === "close") {
        onOpenChange(false);
      } else if (action.type === "next" || action.type === "prev") {
        setActiveIndex(action.nextIndex);
      } else if (action.type === "select") {
        items[activeIndex]?.onSelect();
      }
    };

    window.addEventListener("keydown", onWindowKeyDown, true);
    return () => window.removeEventListener("keydown", onWindowKeyDown, true);
  }, [open, activeIndex, items, onOpenChange]);

  // Save/restore focus cleanly and focus search input immediately on open
  React.useEffect(() => {
    if (open) {
      if (document.activeElement instanceof HTMLElement) {
        previousFocusRef.current = document.activeElement;
      }
      setSearch("");
      setActiveIndex(0);
      inputRef.current?.focus();
      const rafId = requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
      return () => cancelAnimationFrame(rafId);
    }

    if (previousFocusRef.current) {
      previousFocusRef.current.focus?.();
      previousFocusRef.current = null;
    }
    return undefined;
  }, [open]);

  React.useEffect(() => {
    setActiveIndex(0);
  }, [search]);

  React.useEffect(() => {
    if (!open) return;
    optionRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex]);

  if (!open) return null;

  const activeItem = items[activeIndex];

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/35 pt-20 px-4 backdrop-blur-xs"
      onClick={() => onOpenChange(false)}
    >
      <div
        data-testid="command-palette"
        role="dialog"
        aria-modal="true"
        aria-label="MindSpace Command Palette"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-[#E8E4DD] bg-white shadow-2xl"
      >
        <div className="flex items-center gap-2.5 border-b border-[#E8E4DD] px-4 py-3">
          <Search className="h-4 w-4 text-[#78716C]" />
          <input
            ref={inputRef}
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Jump to routes, saved captures, or actions..."
            aria-label="Command palette search"
            aria-activedescendant={activeItem ? `palette-opt-${activeItem.id}` : undefined}
            className="flex-1 bg-transparent text-sm text-[#1C1917] placeholder:text-[#78716C] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label="Close command palette"
            className="rounded-lg p-1 text-[#78716C] hover:bg-[#F2EFE9] hover:text-[#1C1917]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div
          role="listbox"
          aria-label="Command options"
          className="max-h-80 overflow-y-auto p-2"
        >
          {items.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-[#78716C]">
              No matching routes, actions, or saved captures.
            </div>
          ) : (
            items.map((item, idx) => {
              const Icon = item.icon;
              const active = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  id={`palette-opt-${item.id}`}
                  ref={(el) => {
                    optionRefs.current[idx] = el;
                  }}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={item.onSelect}
                  className={cn(
                    "flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-xs transition-colors cursor-pointer",
                    active ? "bg-[#1C1917] text-[#FAF8F5]" : "text-[#1C1917] hover:bg-[#F4F0E8]",
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Icon
                      className={cn(
                        "h-3.5 w-3.5 shrink-0",
                        active ? "text-amber-300" : "text-[#78716C]",
                      )}
                    />
                    <span className="truncate font-medium">{item.label}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {item.hint && (
                      <span
                        className={cn(
                          "text-[11px]",
                          active ? "text-stone-300" : "text-[#78716C]",
                        )}
                      >
                        {item.hint}
                      </span>
                    )}
                    <span
                      className={cn(
                        "rounded px-1.5 py-0.5 text-[10px] font-medium",
                        active ? "bg-white/15 text-white" : "bg-[#F2EFE9] text-[#57534E]",
                      )}
                    >
                      {item.section}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

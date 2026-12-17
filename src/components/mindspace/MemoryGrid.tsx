import { CheckCircle2, ExternalLink, Plus, Sparkles, Star, Trash2, X } from "lucide-react";
import { useMemo, useState } from "react";

import { MemoryCard } from "@/components/mindspace/MemoryCard";
import type { MemoryItem, ReasoningTrace } from "@/lib/memory-items";
import { cn } from "@/lib/utils";

export type MemoryFilter = "all" | "recent" | "clustered" | "starred";

const FILTERS: { id: MemoryFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "recent", label: "Recent" },
  { id: "clustered", label: "Clustered" },
  { id: "starred", label: "Starred" },
];

export function MemoryGrid({
  memories,
  searchQuery,
  selectedItem,
  onSelectItem,
  onToggleStar,
  onDeleteItem,
  onOpenSaveModal,
  showAgentReasoning,
  onInspectReasoning,
}: {
  memories: MemoryItem[];
  searchQuery: string;
  selectedItem: MemoryItem | null;
  onSelectItem: (item: MemoryItem | null) => void;
  onToggleStar: (id: string) => void;
  onDeleteItem: (id: string) => void;
  onOpenSaveModal: () => void;
  showAgentReasoning: boolean;
  onInspectReasoning: (trace: ReasoningTrace) => void;
}) {
  const [filter, setFilter] = useState<MemoryFilter>("all");

  const filtered = useMemo(() => {
    let list = memories;
    if (filter === "clustered") {
      list = list.filter((m) => m.kind === "cluster");
    } else if (filter === "starred") {
      list = list.filter((m) => m.starred);
    } else if (filter === "recent") {
      list = [...list].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
    }

    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter((m) => {
        const hay = [
          m.title,
          m.subtitle,
          m.summary,
          m.merchant,
          m.amount,
          ...(m.bullets || []),
          ...(m.tags || []),
          ...(m.clusterItems?.map((c) => `${c.title} ${c.subtitle || ""} ${c.detail || ""}`) || []),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return hay.includes(q);
      });
    }
    return list;
  }, [memories, filter, searchQuery]);

  // Subtle display count matching the personal stream aesthetic
  const capturedCount = memories.length;

  return (
    <section className="flex flex-col space-y-5">
      {/* Section Header & Filter Pills */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[22px] font-bold tracking-tight text-foreground">My Memories</h2>
          <p className="mt-0.5 text-[13px] font-medium text-muted-foreground">
            Memory Stream • {capturedCount} {capturedCount === 1 ? "item" : "items"} captured
          </p>
        </div>

        <div className="flex items-center gap-1.5 rounded-full bg-transparent p-0.5">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={cn(
                "rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-all",
                filter === f.id
                  ? "bg-secondary text-foreground font-semibold shadow-2xs"
                  : "text-muted-foreground hover:bg-secondary/50 hover:text-foreground",
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Bento / Masonry Card Grid */}
      {filtered.length === 0 ? (
        <div className="flex min-h-[260px] flex-col items-center justify-center rounded-[20px] border border-dashed border-border bg-card/60 p-8 text-center">
          <p className="text-[15px] font-semibold text-foreground">No matching memories found</p>
          <p className="mt-1 max-w-sm text-[13px] text-muted-foreground">
            Try switching filters or save a new note, article, receipt, or voice memo.
          </p>
          <button
            type="button"
            onClick={onOpenSaveModal}
            className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-[13px] font-semibold text-primary-foreground shadow-xs transition-transform hover:scale-[1.02]"
          >
            <Plus className="size-4" />
            <span>Save New Memory</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-12">
          {filtered.map((item, idx) => {
            // Bento balance: first article spans wider, top cards pair cleanly, bottom row 3-up on large screens
            let spanClass = "lg:col-span-4";
            if (item.kind === "article" && idx <= 2) {
              spanClass = "md:col-span-2 lg:col-span-7";
            } else if (item.kind === "event" && idx === 0) {
              spanClass = "lg:col-span-5";
            } else if (filtered.length <= 2) {
              spanClass = "lg:col-span-6";
            }

            return (
              <div key={item.id} className={spanClass}>
                <MemoryCard
                  item={item}
                  onSelect={onSelectItem}
                  onToggleStar={onToggleStar}
                  showReasoningLink={showAgentReasoning}
                  onInspectReasoning={(m) => m.reasoning && onInspectReasoning(m.reasoning)}
                />
              </div>
            );
          })}
        </div>
      )}

      {/* Clean Apple-Notes style Memory Detail Modal */}
      {selectedItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-xs"
          onClick={() => onSelectItem(null)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-[22px] border border-border bg-card p-6 shadow-2xl animate-rise"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-[12px] font-medium text-muted-foreground">
                  {selectedItem.subtitle || "Saved Memory"}
                </p>
                <h3 className="mt-0.5 text-[20px] font-bold text-foreground">
                  {selectedItem.title}
                </h3>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onToggleStar(selectedItem.id)}
                  className="rounded-full p-2 text-muted-foreground hover:bg-muted"
                  title={selectedItem.starred ? "Unstar" : "Star"}
                >
                  <Star
                    className={cn(
                      "size-4",
                      selectedItem.starred && "fill-amber-400 text-amber-500",
                    )}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDeleteItem(selectedItem.id);
                    onSelectItem(null);
                  }}
                  className="rounded-full p-2 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                  title="Delete memory"
                >
                  <Trash2 className="size-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onSelectItem(null)}
                  className="rounded-full p-2 text-muted-foreground hover:bg-muted"
                  aria-label="Close detail"
                >
                  <X className="size-4" />
                </button>
              </div>
            </div>

            <div className="mt-4 space-y-4">
              {selectedItem.imageDataUrl && (
                <img
                  src={selectedItem.imageDataUrl}
                  alt={selectedItem.title}
                  className="max-h-56 w-full rounded-xl border border-border object-cover"
                />
              )}

              <p className="text-[14px] leading-relaxed text-foreground/90">
                {selectedItem.summary}
              </p>

              {selectedItem.bullets && selectedItem.bullets.length > 0 && (
                <ul className="space-y-2 rounded-2xl bg-muted/50 p-4 text-[13.5px] text-foreground/90">
                  {selectedItem.bullets.map((b, i) => (
                    <li key={i} className="flex items-start gap-2.5">
                      <span className="mt-2 size-1.5 shrink-0 rounded-full bg-primary" />
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
              )}

              {selectedItem.clusterItems && selectedItem.clusterItems.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Grouped Items
                  </p>
                  <div className="space-y-2">
                    {selectedItem.clusterItems.map((sub) => (
                      <div
                        key={sub.id}
                        className="rounded-xl border border-border bg-background/70 p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13.5px] font-semibold text-foreground">
                            {sub.title}
                          </span>
                          {sub.subtitle && (
                            <span className="text-[12px] text-muted-foreground">
                              {sub.subtitle}
                            </span>
                          )}
                        </div>
                        {sub.detail && (
                          <p className="mt-1 text-[12.5px] text-muted-foreground">{sub.detail}</p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {selectedItem.statusBadge && (
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E5F4EC] px-3 py-1 text-[12px] font-semibold text-[#1A7348] dark:bg-emerald-950/60 dark:text-emerald-300">
                    <CheckCircle2 className="size-3.5" />
                    <span>{selectedItem.statusBadge}</span>
                  </span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                {selectedItem.sourceUrl ? (
                  <a
                    href={selectedItem.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-[13px] font-medium text-primary hover:underline"
                  >
                    <ExternalLink className="size-3.5" />
                    <span>Open Original Page</span>
                  </a>
                ) : (
                  <span className="text-[12px] text-muted-foreground">
                    Saved {new Date(selectedItem.createdAt).toLocaleDateString()}
                  </span>
                )}

                {showAgentReasoning && selectedItem.reasoning && (
                  <button
                    type="button"
                    onClick={() => {
                      if (selectedItem.reasoning) {
                        onInspectReasoning(selectedItem.reasoning);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-[12px] font-medium text-primary hover:bg-primary/5"
                  >
                    <Sparkles className="size-3.5" />
                    <span>View how MindSpace did this</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

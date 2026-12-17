import {
  CheckCircle2,
  FileText,
  Hotel,
  ListChecks,
  Mic,
  Newspaper,
  Plane,
  Receipt,
  Sparkles,
  Star,
  Image as ImageIcon,
} from "lucide-react";

import type { MemoryItem } from "@/lib/memory-items";
import { cn } from "@/lib/utils";

/** Stylized mini SVG flight/travel map graphic for Event/Ticket cards */
function MiniRouteGraphic({ from = "Delhi", to = "Goa" }: { from?: string; to?: string }) {
  return (
    <div className="relative h-16 w-full overflow-hidden rounded-xl border border-border/70 bg-[#EEF4F7] dark:bg-[#1D2830]">
      <svg
        viewBox="0 0 280 76"
        className="h-full w-full"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {/* Soft coastline / terrain shapes */}
        <path
          d="M0 0 H155 C140 22, 118 35, 130 58 C135 66, 128 76, 120 76 H0 Z"
          className="fill-[#F7F3EA] dark:fill-[#2A2926]"
        />
        <path
          d="M175 76 C195 52, 225 48, 280 38 V76 Z"
          className="fill-[#E7EFE4] dark:fill-[#222B26]"
        />
        {/* Subtle roads */}
        <path
          d="M20 12 L90 42 M40 65 L105 22"
          stroke="currentColor"
          className="text-stone-300/60 dark:text-stone-600/40"
          strokeWidth="1"
        />
        {/* Curved dotted flight arc */}
        <path
          d="M 88 26 Q 145 8 196 52"
          fill="none"
          stroke="#5B6B7C"
          strokeWidth="1.6"
          strokeDasharray="3.5 3.5"
          strokeLinecap="round"
        />
        {/* Origin & Destination dots */}
        <circle cx="88" cy="26" r="4" fill="#FFFFFF" stroke="#5B6B7C" strokeWidth="2" />
        <circle cx="196" cy="52" r="4" fill="#1F8A5B" stroke="#FFFFFF" strokeWidth="2" />
      </svg>
      <div className="pointer-events-none absolute bottom-1.5 left-2.5 flex items-center gap-1 rounded-full bg-white/85 px-2 py-0.5 text-[10px] font-medium text-stone-700 shadow-2xs backdrop-blur-xs dark:bg-stone-900/80 dark:text-stone-200">
        <span>{from}</span>
        <span>→</span>
        <span>{to}</span>
      </div>
    </div>
  );
}

/** Cluster mini preview icons/thumbnails */
function ClusterThumbnail({
  kind,
  label,
}: {
  kind: "ticket" | "hotel" | "photo" | "checklist" | "note";
  label: string;
}) {
  if (kind === "photo") {
    return (
      <div
        title={label}
        className="relative h-10 w-11 overflow-hidden rounded-lg border border-border/70 bg-gradient-to-b from-sky-200 via-amber-100 to-teal-300 dark:from-sky-900 dark:via-stone-800 dark:to-teal-900"
      >
        <div className="absolute inset-x-0 bottom-0 h-3 bg-amber-200/80 dark:bg-amber-900/50" />
        <div className="absolute right-2 top-1.5 size-2 rounded-full bg-amber-400/90" />
      </div>
    );
  }

  const config = {
    ticket: {
      icon: Plane,
      bg: "bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-300",
    },
    hotel: {
      icon: Hotel,
      bg: "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300",
    },
    checklist: {
      icon: ListChecks,
      bg: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300",
    },
    note: {
      icon: FileText,
      bg: "bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300",
    },
  }[kind];

  const Icon = config.icon;
  return (
    <div
      title={label}
      className={cn(
        "grid h-10 w-10 place-items-center rounded-lg border border-border/70",
        config.bg,
      )}
    >
      <Icon className="size-4" />
    </div>
  );
}

export function MemoryCard({
  item,
  onSelect,
  onToggleStar,
  showReasoningLink = false,
  onInspectReasoning,
}: {
  item: MemoryItem;
  onSelect: (item: MemoryItem) => void;
  onToggleStar: (id: string) => void;
  showReasoningLink?: boolean;
  onInspectReasoning?: (item: MemoryItem) => void;
}) {
  const isCluster = item.kind === "cluster";

  return (
    <div className={cn("group relative", isCluster && "pt-2")}>
      {/* Layered stack plates behind Clustered Collection cards */}
      {isCluster && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-4 top-0 h-4 rounded-t-[16px] border border-border bg-card/70 shadow-2xs"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-2 top-1 h-4 rounded-t-[18px] border border-border bg-card/90 shadow-2xs"
          />
        </>
      )}

      <article
        onClick={() => onSelect(item)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelect(item);
          }
        }}
        className={cn(
          "relative flex h-full cursor-pointer flex-col justify-between rounded-[20px] border border-border bg-card p-5 transition-all duration-200",
          "shadow-[0_2px_10px_-2px_rgba(28,25,23,0.04),0_1px_3px_0_rgba(28,25,23,0.03)]",
          "hover:-translate-y-0.5 hover:border-stone-300 hover:shadow-[0_12px_28px_-8px_rgba(28,25,23,0.08)] dark:hover:border-stone-700",
        )}
      >
        {/* Star toggle button (subtle top-right) */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleStar(item.id);
          }}
          aria-label={item.starred ? "Remove from starred" : "Star memory"}
          className={cn(
            "absolute right-4 top-4 rounded-full p-1.5 transition-all",
            item.starred
              ? "text-amber-500 opacity-100"
              : "text-muted-foreground/40 opacity-0 group-hover:opacity-100 hover:bg-muted hover:text-amber-500",
          )}
        >
          <Star className={cn("size-3.5", item.starred && "fill-amber-400")} />
        </button>

        {/* 1. EVENT / TICKET CARD */}
        {item.kind === "event" && (
          <div className="space-y-3.5">
            <div className="pr-6">
              <h3 className="text-[16px] font-semibold leading-snug text-foreground">
                {item.title}
              </h3>
              <div className="mt-2 flex items-start justify-between gap-2">
                <div>
                  <p className="text-[14px] font-bold text-foreground">
                    {item.eventCode || item.subtitle || "Confirmed"}
                  </p>
                  <p className="text-[12.5px] text-muted-foreground">
                    {item.routeFrom && item.routeTo
                      ? `${item.routeFrom} to ${item.routeTo}`
                      : item.summary.slice(0, 48)}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-[14px] font-bold text-foreground">
                    {item.dateLabel || "Upcoming"}
                  </p>
                  <p className="text-[12.5px] text-muted-foreground">{item.timeLabel || ""}</p>
                </div>
              </div>
            </div>

            {item.routeFrom && item.routeTo ? (
              <MiniRouteGraphic from={item.routeFrom} to={item.routeTo} />
            ) : (
              <p className="line-clamp-2 text-[13px] leading-relaxed text-muted-foreground">
                {item.summary}
              </p>
            )}

            {item.statusBadge && (
              <div className="pt-0.5">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E5F4EC] px-2.5 py-1 text-[11.5px] font-semibold text-[#1A7348] dark:bg-emerald-950/60 dark:text-emerald-300">
                  <CheckCircle2 className="size-3.5 shrink-0" />
                  <span>{item.statusBadge}</span>
                </span>
              </div>
            )}
          </div>
        )}

        {/* 2. ARTICLE / WEBPAGE SUMMARY CARD */}
        {item.kind === "article" && (
          <div className="space-y-3.5">
            <div className="flex items-start gap-3 pr-6">
              <div className="grid size-11 shrink-0 place-items-center rounded-xl border border-indigo-200/70 bg-gradient-to-br from-indigo-50 via-purple-50 to-sky-50 text-indigo-600 dark:border-indigo-900/50 dark:from-indigo-950/60 dark:to-purple-950/50 dark:text-indigo-300">
                <Newspaper className="size-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-[16px] font-semibold leading-snug text-foreground">
                  {item.title}
                </h3>
                <p className="text-[12.5px] text-muted-foreground">
                  {item.subtitle || "Article Summary"}
                </p>
              </div>
            </div>

            {item.bullets && item.bullets.length > 0 ? (
              <ul className="space-y-1.5 text-[13px] leading-relaxed text-foreground/85">
                {item.bullets.slice(0, 3).map((b, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-stone-400 dark:bg-stone-500" />
                    <span className="line-clamp-2">{b}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="line-clamp-3 text-[13px] leading-relaxed text-muted-foreground">
                {item.summary}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-[11.5px] font-medium text-muted-foreground">
                {(item.tags && item.tags[0]) || "#ReadLater"}
                {item.readTime ? ` • ${item.readTime}` : ""}
              </span>
            </div>
          </div>
        )}

        {/* 3. AUTO-CLUSTERED COLLECTION STACK */}
        {item.kind === "cluster" && (
          <div className="space-y-3.5">
            <div className="pr-6">
              <h3 className="text-[16px] font-semibold leading-snug text-foreground">
                {item.title}
              </h3>
              <p className="text-[12.5px] text-muted-foreground">
                {item.subtitle || "Clustered Collection"}
              </p>
            </div>

            <div className="space-y-2.5">
              <p className="text-[12.5px] font-semibold text-foreground/85">
                {item.clusterItems?.length || 0} items collected
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {(item.clusterItems || []).slice(0, 4).map((sub) => (
                  <ClusterThumbnail key={sub.id} kind={sub.kind} label={sub.title} />
                ))}
              </div>
            </div>
          </div>
        )}

        {/* 4. RECEIPT / EXPENSE CARD */}
        {item.kind === "receipt" && (
          <div className="space-y-3">
            <div className="flex items-start gap-3 pr-6">
              <div className="grid size-10 shrink-0 place-items-center rounded-xl border border-border bg-muted/60 text-stone-600 dark:text-stone-300">
                <Receipt className="size-4.5" />
              </div>
              <h3 className="text-[15.5px] font-semibold leading-snug text-foreground">
                {item.title}
              </h3>
            </div>

            <div>
              <p className="text-[22px] font-bold tracking-tight text-foreground">
                {item.amount || "$0.00"}
              </p>
              <p className="mt-0.5 line-clamp-1 text-[12.5px] text-muted-foreground">
                {item.summary}
              </p>
            </div>

            {item.statusBadge && (
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E5F4EC] px-2.5 py-1 text-[11.5px] font-semibold text-[#1A7348] dark:bg-emerald-950/60 dark:text-emerald-300">
                  <CheckCircle2 className="size-3.5 shrink-0" />
                  <span>{item.statusBadge}</span>
                </span>
              </div>
            )}
          </div>
        )}

        {/* 5. QUICK VOICE MEMO CARD */}
        {item.kind === "voice" && (
          <div className="space-y-3.5">
            <div className="flex items-center justify-between pr-6">
              <h3 className="text-[16px] font-semibold text-foreground">{item.title}</h3>
              <span className="grid size-7 place-items-center rounded-full bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                <Mic className="size-3.5" />
              </span>
            </div>

            {/* Clean warm waveform */}
            <div
              className="flex h-10 items-center justify-between gap-[3px] px-1"
              aria-hidden="true"
            >
              {(
                item.waveform || [24, 52, 74, 40, 82, 58, 36, 90, 62, 46, 76, 50, 84, 40, 60, 32]
              ).map((heightPct, i) => (
                <span
                  key={i}
                  style={{ height: `${Math.max(18, Math.min(100, heightPct))}%` }}
                  className="w-[3px] rounded-full bg-stone-400/75 transition-all group-hover:bg-primary/70 dark:bg-stone-500"
                />
              ))}
            </div>

            <div className="space-y-1">
              <p className="line-clamp-2 text-[13px] font-medium text-foreground/90">
                {item.summary}
              </p>
              <p className="text-[12px] text-muted-foreground">
                {item.dateLabel || "Today"}
                {item.timeLabel ? ` • ${item.timeLabel}` : ""}
              </p>
            </div>
          </div>
        )}

        {/* 6. GENERAL NOTE / SCREENSHOT CARD */}
        {item.kind === "note" && (
          <div className="space-y-3">
            <div className="flex items-start gap-3 pr-6">
              <div className="grid size-9 shrink-0 place-items-center rounded-xl border border-border bg-amber-50/70 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
                {item.imageDataUrl ? (
                  <ImageIcon className="size-4" />
                ) : (
                  <FileText className="size-4" />
                )}
              </div>
              <div className="min-w-0">
                <h3 className="text-[15.5px] font-semibold leading-snug text-foreground">
                  {item.title}
                </h3>
                <p className="text-[12px] text-muted-foreground">
                  {item.subtitle || "Personal Note"}
                </p>
              </div>
            </div>

            {item.imageDataUrl && (
              <div className="overflow-hidden rounded-xl border border-border/70 bg-muted/40">
                <img
                  src={item.imageDataUrl}
                  alt={item.title}
                  className="h-24 w-full object-cover"
                />
              </div>
            )}

            <p className="line-clamp-3 text-[13px] leading-relaxed text-muted-foreground">
              {item.summary}
            </p>

            {item.tags && item.tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {item.tags.slice(0, 2).map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Optional Pro/Advanced Reasoning Link (hidden unless user enables in Settings) */}
        {showReasoningLink && item.reasoning && (
          <div className="mt-3 border-t border-border/70 pt-2.5">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onInspectReasoning?.(item);
              }}
              className="inline-flex items-center gap-1 text-[11.5px] font-medium text-primary hover:underline"
            >
              <Sparkles className="size-3" />
              <span>View how MindSpace did this</span>
            </button>
          </div>
        )}
      </article>
    </div>
  );
}

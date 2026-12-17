import { Globe, ShieldCheck, Zap } from "lucide-react";

export function ContextPill({
  title,
  domain,
  saved,
  redactionCount,
  cacheHit,
}: {
  title: string;
  domain: string;
  saved: boolean;
  redactionCount: number;
  cacheHit: boolean;
}) {
  const cleanTitle = (title || "Active Tab").trim();
  const cleanDomain = (domain || "localhost").replace(/^www\./i, "");

  return (
    <div
      data-testid="context-pill"
      className="flex min-w-0 items-center justify-between gap-2 rounded-full border border-white/10 bg-[#111625] px-3 py-1.5 text-[11.5px]"
    >
      <div className="flex min-w-0 items-center gap-2">
        <span className="grid size-4 shrink-0 place-items-center rounded-full bg-indigo-500/20 text-indigo-300">
          <Globe className="size-2.5" />
        </span>
        <span className="truncate font-medium text-slate-100" title={cleanTitle}>
          {cleanTitle}
        </span>
        <span className="shrink-0 text-slate-500">•</span>
        <span className="max-w-[120px] shrink-0 truncate text-slate-400">{cleanDomain}</span>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {redactionCount > 0 && (
          <span
            title={`${redactionCount} sensitive tokens masked locally before leaving your browser`}
            className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-300"
          >
            <ShieldCheck className="size-2.5" />
            <span>{redactionCount} scrubbed</span>
          </span>
        )}

        {cacheHit && (
          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/20 px-2 py-0.5 text-[10px] font-medium text-indigo-300">
            <Zap className="size-2.5" />
            <span>Cached</span>
          </span>
        )}

        <span
          className={
            saved
              ? "inline-flex items-center gap-1 text-[10.5px] font-medium text-emerald-400"
              : "inline-flex items-center gap-1 text-[10.5px] font-medium text-indigo-300"
          }
        >
          <span
            className={
              saved ? "size-1.5 rounded-full bg-emerald-400" : "size-1.5 rounded-full bg-indigo-400"
            }
          />
          <span>{saved ? "Saved" : "Active Page"}</span>
        </span>
      </div>
    </div>
  );
}

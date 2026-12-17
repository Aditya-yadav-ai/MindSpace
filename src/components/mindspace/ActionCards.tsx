import {
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  LoaderCircle,
  Mail,
} from "lucide-react";
import { useEffect, useState } from "react";

import type { PageContext } from "@/components/mindspace/page-context";
import {
  buildActionDrafts,
  detectScreenEntities,
  executeWorkspaceGoogleAction,
  type GoogleActionDrafts,
  type SyncedActionItem,
} from "@/lib/workspace-sync";
import { cn } from "@/lib/utils";

type ServiceKey = "gmail" | "calendar" | "sheets" | "docs";

const SERVICE_META: Record<
  ServiceKey,
  {
    label: string;
    cta: string;
    icon: typeof Mail;
    accentText: string;
    accentBg: string;
    accentBorder: string;
    buttonBg: string;
  }
> = {
  gmail: {
    label: "Gmail Draft",
    cta: "Create Mail",
    icon: Mail,
    accentText: "text-[#EA4335]",
    accentBg: "bg-[#EA4335]/12",
    accentBorder: "border-[#EA4335]/25",
    buttonBg: "bg-[#EA4335] hover:bg-[#EA4335]/90 text-white",
  },
  calendar: {
    label: "Google Calendar",
    cta: "Add to Calendar",
    icon: Calendar,
    accentText: "text-[#6366F1]",
    accentBg: "bg-[#6366F1]/12",
    accentBorder: "border-[#6366F1]/25",
    buttonBg: "bg-[#6366F1] hover:bg-[#6366F1]/90 text-white",
  },
  sheets: {
    label: "Google Sheets",
    cta: "Save Row",
    icon: FileSpreadsheet,
    accentText: "text-[#10B981]",
    accentBg: "bg-[#10B981]/12",
    accentBorder: "border-[#10B981]/25",
    buttonBg: "bg-[#10B981] hover:bg-[#10B981]/90 text-white",
  },
  docs: {
    label: "Google Docs",
    cta: "Save to Docs",
    icon: FileText,
    accentText: "text-sky-400",
    accentBg: "bg-sky-500/12",
    accentBorder: "border-sky-500/25",
    buttonBg: "bg-sky-500 hover:bg-sky-500/90 text-white",
  },
};

export function WorkspaceActionCards({
  pageContext,
  compact = false,
  onStartRun,
  onCompleteRun,
}: {
  pageContext: PageContext;
  compact?: boolean;
  onStartRun?: (goal: string) => void;
  onCompleteRun?: (result: {
    service: ServiceKey;
    title: string;
    summary: string;
    simulated: boolean;
    webUrl?: string | null | undefined;
    actionRecord: SyncedActionItem;
  }) => void;
}) {
  const entities = detectScreenEntities(pageContext);
  const [drafts, setDrafts] = useState<GoogleActionDrafts>(() =>
    buildActionDrafts(pageContext, entities),
  );
  const [expanded, setExpanded] = useState<ServiceKey | null>(null);
  const [confirming, setConfirming] = useState<ServiceKey | null>(null);
  const [busy, setBusy] = useState<ServiceKey | null>(null);
  const [doneMap, setDoneMap] = useState<
    Partial<Record<ServiceKey, { summary: string; webUrl?: string | null; simulated: boolean }>>
  >({});

  useEffect(() => {
    const nextEntities = detectScreenEntities(pageContext);
    setDrafts(buildActionDrafts(pageContext, nextEntities));
    setDoneMap({});
    setConfirming(null);
  }, [pageContext]);

  async function handleConfirmExecute(service: ServiceKey) {
    if (busy) return;
    setBusy(service);
    onStartRun?.(`Execute ${SERVICE_META[service].label}`);
    try {
      const res = await executeWorkspaceGoogleAction({
        service,
        drafts,
        userId: "local-user",
      });
      setDoneMap((prev) => ({
        ...prev,
        [service]: {
          summary: res.summary,
          webUrl: res.webUrl,
          simulated: res.simulated,
        },
      }));
      setConfirming(null);
      setExpanded(null);
      onCompleteRun?.({
        service,
        title: res.title,
        summary: res.summary,
        simulated: res.simulated,
        webUrl: res.webUrl,
        actionRecord: res.actionRecord,
      });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between px-0.5">
        <span className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
          Workspace Actions
        </span>
        {(entities.emails.length > 0 ||
          entities.amounts.length > 0 ||
          entities.dates.length > 0) && (
          <span className="text-[10.5px] text-primary">Auto-detected from screen</span>
        )}
      </div>

      <div className={cn("grid gap-2", compact ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-2")}>
        {entities.suggestedServices.map((service) => {
          const meta = SERVICE_META[service];
          const Icon = meta.icon;
          const isExpanded = expanded === service;
          const isConfirming = confirming === service;
          const isBusy = busy === service;
          const done = doneMap[service];

          const previewLine =
            service === "gmail"
              ? `To: ${drafts.gmail.to} · ${drafts.gmail.subject}`
              : service === "calendar"
                ? `${drafts.calendar.summary} · ${drafts.calendar.date}`
                : service === "sheets"
                  ? `${drafts.sheets.merchant} · ${drafts.sheets.amount}`
                  : drafts.docs.title;

          return (
            <div
              key={service}
              className={cn(
                "rounded-xl border border-border bg-card p-2.5 transition-colors",
                (isExpanded || isConfirming) && meta.accentBorder,
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setExpanded(isExpanded ? null : service)}
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                >
                  <div
                    className={cn(
                      "grid size-7 shrink-0 place-items-center rounded-lg",
                      meta.accentBg,
                      meta.accentText,
                    )}
                  >
                    <Icon className="size-3.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-[12.5px] font-semibold text-foreground">
                        {meta.label}
                      </span>
                      {done && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-positive/15 px-1.5 py-0.5 text-[9.5px] font-medium text-positive">
                          <Check className="size-2.5" />
                          {done.simulated ? "Saved" : "Synced"}
                        </span>
                      )}
                    </div>
                    <p className="truncate text-[11px] text-muted-foreground">{previewLine}</p>
                  </div>
                  {isExpanded ? (
                    <ChevronUp className="size-3.5 shrink-0 text-muted-foreground" />
                  ) : (
                    <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
                  )}
                </button>

                {!isConfirming && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      if (done) {
                        setExpanded(service);
                        setConfirming(service);
                      } else {
                        setConfirming(service);
                        setExpanded(service);
                      }
                    }}
                    className={cn(
                      "shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-all disabled:opacity-50",
                      done
                        ? "border border-border bg-secondary text-foreground hover:bg-accent"
                        : meta.buttonBg,
                    )}
                  >
                    {done ? "Edit" : meta.cta}
                  </button>
                )}
              </div>

              {/* Inline Editable Fields & Inline Confirmation */}
              {(isExpanded || isConfirming) && (
                <div className="mt-2.5 space-y-2 border-t border-border pt-2.5">
                  {service === "gmail" && (
                    <>
                      <input
                        type="email"
                        value={drafts.gmail.to}
                        onChange={(e) =>
                          setDrafts((p) => ({
                            ...p,
                            gmail: { ...p.gmail, to: e.target.value },
                          }))
                        }
                        placeholder="Recipient email"
                        className="h-7 w-full rounded-lg border border-border bg-background px-2 text-[11.5px] text-foreground outline-none focus:border-[#EA4335]"
                      />
                      <input
                        type="text"
                        value={drafts.gmail.subject}
                        onChange={(e) =>
                          setDrafts((p) => ({
                            ...p,
                            gmail: { ...p.gmail, subject: e.target.value },
                          }))
                        }
                        placeholder="Subject"
                        className="h-7 w-full rounded-lg border border-border bg-background px-2 text-[11.5px] text-foreground outline-none focus:border-[#EA4335]"
                      />
                      <textarea
                        rows={3}
                        value={drafts.gmail.body}
                        onChange={(e) =>
                          setDrafts((p) => ({
                            ...p,
                            gmail: { ...p.gmail, body: e.target.value },
                          }))
                        }
                        className="w-full resize-none rounded-lg border border-border bg-background p-2 text-[11.5px] leading-relaxed text-foreground outline-none focus:border-[#EA4335]"
                      />
                    </>
                  )}

                  {service === "calendar" && (
                    <>
                      <input
                        type="text"
                        value={drafts.calendar.summary}
                        onChange={(e) =>
                          setDrafts((p) => ({
                            ...p,
                            calendar: { ...p.calendar, summary: e.target.value },
                          }))
                        }
                        placeholder="Event title"
                        className="h-7 w-full rounded-lg border border-border bg-background px-2 text-[11.5px] text-foreground outline-none focus:border-primary"
                      />
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          type="text"
                          value={drafts.calendar.date}
                          onChange={(e) =>
                            setDrafts((p) => ({
                              ...p,
                              calendar: { ...p.calendar, date: e.target.value },
                            }))
                          }
                          placeholder="YYYY-MM-DD"
                          className="h-7 w-full rounded-lg border border-border bg-background px-2 text-[11.5px] text-foreground outline-none focus:border-primary"
                        />
                        <input
                          type="text"
                          value={drafts.calendar.time}
                          onChange={(e) =>
                            setDrafts((p) => ({
                              ...p,
                              calendar: { ...p.calendar, time: e.target.value },
                            }))
                          }
                          placeholder="10:00 AM"
                          className="h-7 w-full rounded-lg border border-border bg-background px-2 text-[11.5px] text-foreground outline-none focus:border-primary"
                        />
                      </div>
                    </>
                  )}

                  {service === "sheets" && (
                    <div className="grid grid-cols-3 gap-1.5">
                      <input
                        type="text"
                        value={drafts.sheets.merchant}
                        onChange={(e) =>
                          setDrafts((p) => ({
                            ...p,
                            sheets: { ...p.sheets, merchant: e.target.value },
                          }))
                        }
                        placeholder="Merchant"
                        className="h-7 w-full rounded-lg border border-border bg-background px-2 text-[11.5px] text-foreground outline-none focus:border-[#10B981]"
                      />
                      <input
                        type="text"
                        value={drafts.sheets.amount}
                        onChange={(e) =>
                          setDrafts((p) => ({
                            ...p,
                            sheets: { ...p.sheets, amount: e.target.value },
                          }))
                        }
                        placeholder="$0.00"
                        className="h-7 w-full rounded-lg border border-border bg-background px-2 text-[11.5px] text-foreground outline-none focus:border-[#10B981]"
                      />
                      <input
                        type="text"
                        value={drafts.sheets.category}
                        onChange={(e) =>
                          setDrafts((p) => ({
                            ...p,
                            sheets: { ...p.sheets, category: e.target.value },
                          }))
                        }
                        placeholder="Category"
                        className="h-7 w-full rounded-lg border border-border bg-background px-2 text-[11.5px] text-foreground outline-none focus:border-[#10B981]"
                      />
                    </div>
                  )}

                  {service === "docs" && (
                    <>
                      <input
                        type="text"
                        value={drafts.docs.title}
                        onChange={(e) =>
                          setDrafts((p) => ({
                            ...p,
                            docs: { ...p.docs, title: e.target.value },
                          }))
                        }
                        placeholder="Document title"
                        className="h-7 w-full rounded-lg border border-border bg-background px-2 text-[11.5px] text-foreground outline-none focus:border-sky-500"
                      />
                      <textarea
                        rows={3}
                        value={drafts.docs.body}
                        onChange={(e) =>
                          setDrafts((p) => ({
                            ...p,
                            docs: { ...p.docs, body: e.target.value },
                          }))
                        }
                        className="w-full resize-none rounded-lg border border-border bg-background p-2 text-[11.5px] leading-relaxed text-foreground outline-none focus:border-sky-500"
                      />
                    </>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    {done?.webUrl ? (
                      <a
                        href={done.webUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                      >
                        <span>Open in Google</span>
                        <ExternalLink className="size-3" />
                      </a>
                    ) : (
                      <span className="text-[10.5px] text-muted-foreground">
                        Ready for 1-click sync
                      </span>
                    )}

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirming(null);
                          setExpanded(null);
                        }}
                        className="rounded-lg border border-border px-2 py-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleConfirmExecute(service)}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-all disabled:opacity-50",
                          meta.buttonBg,
                        )}
                      >
                        {isBusy && <LoaderCircle className="size-3 animate-spin" />}
                        <span>{isBusy ? "Running..." : `Confirm ${meta.cta}`}</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

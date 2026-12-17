"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CalendarClock,
  Check,
  Clock,
  Trash2,
  Wand2,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  deleteCalendarEvent,
  fetchCalendar,
  patchCalendarEvent,
  type CalendarApiPayload,
  type DataSourceMode,
} from "@/lib/api";
import {
  detectOverlappingEventIds,
  findConflictPairs,
  findNextFreeSlot,
  type CalendarEventItem,
  type CalendarEventStatus,
} from "@/lib/calendar-conflicts";
import { cn } from "@/lib/utils";

function formatLocalTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatDayHeading(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "Scheduled";
  return dt.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
}

function toDatetimeLocalValue(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

export function CalendarTimelineView({
  onSourceModeChange,
}: {
  onSourceModeChange?: (mode: DataSourceMode) => void;
}) {
  const queryClient = useQueryClient();
  const [viewMode, setViewMode] = React.useState<"daily" | "weekly">("weekly");
  const [rescheduleTargetId, setRescheduleTargetId] = React.useState<string | null>(null);
  const [customStartLocal, setCustomStartLocal] = React.useState("");
  const [statusBanner, setStatusBanner] = React.useState<string | null>(null);

  const calendarQuery = useQuery({
    queryKey: ["calendar-events"],
    queryFn: async () => {
      const res = await fetchCalendar();
      onSourceModeChange?.(res.sourceMode);
      return res;
    },
  });

  const patchMutation = useMutation({
    mutationFn: (vars: {
      id: string;
      patch: {
        status?: CalendarEventStatus;
        startAt?: string;
        endAt?: string;
      };
      label?: string;
    }) => patchCalendarEvent({ id: vars.id, patch: vars.patch }),
    onMutate: async (vars) => {
      await queryClient.cancelQueries({ queryKey: ["calendar-events"] });
      const previous = queryClient.getQueryData<CalendarApiPayload>(["calendar-events"]);
      if (previous) {
        const nextEvents = previous.events.map((ev) =>
          ev.id === vars.id ? { ...ev, ...vars.patch } : ev,
        );
        queryClient.setQueryData<CalendarApiPayload>(["calendar-events"], {
          ...previous,
          events: nextEvents,
          conflictIds: detectOverlappingEventIds(nextEvents),
        });
      }
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) {
        queryClient.setQueryData(["calendar-events"], ctx.previous);
      }
    },
    onSuccess: (res, vars) => {
      onSourceModeChange?.(res.sourceMode);
      if (vars.label) setStatusBanner(vars.label);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["calendar-events"] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteCalendarEvent(id),
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: ["calendar-events"] });
      const previous = queryClient.getQueryData<CalendarApiPayload>(["calendar-events"]);
      if (previous) {
        const nextEvents = previous.events.filter((ev) => ev.id !== id);
        queryClient.setQueryData<CalendarApiPayload>(["calendar-events"], {
          ...previous,
          events: nextEvents,
          conflictIds: detectOverlappingEventIds(nextEvents),
        });
      }
      return { previous };
    },
    onError: (_err, _id, ctx) => {
      if (ctx?.previous) {
        queryClient.setQueryData(["calendar-events"], ctx.previous);
      }
    },
    onSuccess: (res) => {
      onSourceModeChange?.(res.sourceMode);
      setStatusBanner("Removed event from MindSpace Calendar.");
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["calendar-events"] });
    },
  });

  const allEvents: CalendarEventItem[] = React.useMemo(
    () =>
      [...(calendarQuery.data?.events ?? [])]
        .filter((e) => e.status !== "dismissed")
        .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt)),
    [calendarQuery.data?.events],
  );

  const visibleEvents = React.useMemo(() => {
    if (viewMode === "weekly") return allEvents;
    const todayStr = new Date().toDateString();
    return allEvents.filter((ev) => new Date(ev.startAt).toDateString() === todayStr);
  }, [allEvents, viewMode]);

  const conflictIds = React.useMemo(() => new Set(detectOverlappingEventIds(allEvents)), [allEvents]);
  const conflictPairs = React.useMemo(() => findConflictPairs(allEvents), [allEvents]);

  const groupedByDay = React.useMemo(() => {
    const groups = new Map<string, CalendarEventItem[]>();
    for (const ev of visibleEvents) {
      const key = formatDayHeading(ev.startAt);
      const list = groups.get(key) ?? [];
      list.push(ev);
      groups.set(key, list);
    }
    return Array.from(groups.entries());
  }, [visibleEvents]);

  const handleAutoResolve = (ev: CalendarEventItem) => {
    const slot = findNextFreeSlot(ev, allEvents, { paddingMinutes: 5, roundStepMinutes: 15 });
    patchMutation.mutate({
      id: ev.id,
      patch: {
        startAt: slot.startAt,
        endAt: slot.endAt,
        status: "scheduled",
      },
      label: `Auto-resolved "${ev.title}" to ${formatDayHeading(slot.startAt)} at ${formatLocalTime(slot.startAt)}.`,
    });
  };

  const handleSaveReschedule = (ev: CalendarEventItem) => {
    const parsedStart = Date.parse(customStartLocal);
    if (!Number.isFinite(parsedStart)) return;
    const duration = Math.max(15 * 60_000, Date.parse(ev.endAt) - Date.parse(ev.startAt));
    const startAt = new Date(parsedStart).toISOString();
    const endAt = new Date(parsedStart + duration).toISOString();
    setRescheduleTargetId(null);
    patchMutation.mutate({
      id: ev.id,
      patch: { startAt, endAt },
      label: `Rescheduled "${ev.title}" to ${formatLocalTime(startAt)}.`,
    });
  };

  return (
    <div className="flex flex-col gap-5">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                <CalendarClock className="h-4 w-4 text-amber-600" />
                <span>Built-In Calendar & Conflict Resolver</span>
              </CardTitle>
              <CardDescription>
                HITL approvals, optimistic TanStack Query mutations, and automatic free-slot conflict resolution.
              </CardDescription>
            </div>

            <div className="flex items-center gap-1 rounded-xl border border-[#E8E4DD] bg-[#FAF8F5] p-1">
              <Button
                variant={viewMode === "daily" ? "default" : "ghost"}
                size="sm"
                onClick={() => setViewMode("daily")}
              >
                Today
              </Button>
              <Button
                variant={viewMode === "weekly" ? "default" : "ghost"}
                size="sm"
                onClick={() => setViewMode("weekly")}
              >
                Weekly Agenda
              </Button>
            </div>
          </div>
        </CardHeader>
      </Card>

      {conflictPairs.length > 0 && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-5 py-3.5 text-xs text-amber-950"
        >
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
            <div>
              <span className="font-semibold">
                {conflictPairs.length} schedule collision{conflictPairs.length === 1 ? "" : "s"} detected:
              </span>{" "}
              {conflictPairs
                .map((p) => `"${p.firstTitle}" overlaps "${p.secondTitle}" by ${p.overlapMinutes}m`)
                .join(" • ")}
            </div>
          </div>
        </div>
      )}

      {statusBanner && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900">
          <span>{statusBanner}</span>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            className="text-emerald-700 underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {groupedByDay.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-[#78716C]">
            No events scheduled for this view yet.
          </CardContent>
        </Card>
      ) : (
        <div className="flex flex-col gap-6">
          {groupedByDay.map(([dayLabel, events]) => (
            <section key={dayLabel} className="flex flex-col gap-3">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#78716C]">
                {dayLabel}
              </h2>

              <div className="flex flex-col gap-3">
                {events.map((ev) => {
                  const hasConflict = conflictIds.has(ev.id);
                  const isEditing = rescheduleTargetId === ev.id;
                  return (
                    <Card
                      key={ev.id}
                      className={cn(
                        "transition-all",
                        hasConflict && "border-amber-400 bg-amber-50/40 ring-1 ring-amber-300/60",
                      )}
                    >
                      <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex flex-col gap-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center gap-1 rounded-lg bg-[#F2EFE9] px-2.5 py-1 text-xs font-semibold text-[#1C1917]">
                              <Clock className="h-3 w-3 text-[#78716C]" />
                              {formatLocalTime(ev.startAt)} – {formatLocalTime(ev.endAt)}
                            </span>

                            <Badge
                              variant={
                                ev.status === "scheduled"
                                  ? "success"
                                  : ev.status === "pending_approval"
                                    ? "indigo"
                                    : "default"
                              }
                            >
                              {ev.status === "pending_approval"
                                ? "Needs Approval"
                                : ev.status === "scheduled"
                                  ? "Scheduled"
                                  : ev.status}
                            </Badge>

                            {hasConflict && (
                              <Badge variant="danger">
                                <AlertTriangle className="h-3 w-3" />
                                <span>Overlap Conflict</span>
                              </Badge>
                            )}
                          </div>

                          <div className="text-sm font-semibold text-[#1C1917]">{ev.title}</div>
                          {ev.description && (
                            <p className="text-xs text-[#57534E]">{ev.description}</p>
                          )}

                          {isEditing && (
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              <input
                                type="datetime-local"
                                value={customStartLocal}
                                onChange={(e) => setCustomStartLocal(e.target.value)}
                                className="rounded-lg border border-[#E8E4DD] bg-white px-2.5 py-1.5 text-xs"
                              />
                              <Button size="sm" onClick={() => handleSaveReschedule(ev)}>
                                Save Slot
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setRescheduleTargetId(null)}
                              >
                                Cancel
                              </Button>
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {ev.status === "pending_approval" && (
                            <Button
                              size="sm"
                              variant="success"
                              onClick={() =>
                                patchMutation.mutate({
                                  id: ev.id,
                                  patch: { status: "scheduled" },
                                  label: `Approved "${ev.title}".`,
                                })
                              }
                            >
                              <Check className="h-3.5 w-3.5" />
                              <span>Approve</span>
                            </Button>
                          )}

                          {hasConflict && (
                            <Button
                              size="sm"
                              variant="default"
                              onClick={() => handleAutoResolve(ev)}
                            >
                              <Wand2 className="h-3.5 w-3.5 text-amber-300" />
                              <span>Auto-Resolve to Next Free Slot</span>
                            </Button>
                          )}

                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setRescheduleTargetId(ev.id);
                              setCustomStartLocal(toDatetimeLocalValue(ev.startAt));
                            }}
                          >
                            Reschedule
                          </Button>

                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Delete ${ev.title}`}
                            onClick={() => deleteMutation.mutate(ev.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-red-600" />
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

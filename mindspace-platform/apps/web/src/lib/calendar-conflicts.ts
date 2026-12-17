export type CalendarEventStatus = "pending_approval" | "scheduled" | "completed" | "dismissed";
export type CalendarEventPriority = "low" | "medium" | "high";

export interface CalendarEventItem {
  id: string;
  userId: string;
  captureId?: string | null;
  title: string;
  description?: string | null;
  startAt: string;
  endAt: string;
  status: CalendarEventStatus;
  priority: CalendarEventPriority;
  reminderMinutesBefore: number;
  notifiedAt?: string | null;
}

export interface ConflictPair {
  firstId: string;
  secondId: string;
  firstTitle: string;
  secondTitle: string;
  overlapMinutes: number;
}

function isBlockingEvent(ev: CalendarEventItem): boolean {
  return ev.status === "scheduled" || ev.status === "pending_approval";
}

function intervalOverlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

/**
 * Returns IDs of all active (`scheduled` or `pending_approval`) events that collide in time.
 * Adjacent back-to-back events (end === next.start) do NOT conflict.
 */
export function detectOverlappingEventIds(events: CalendarEventItem[]): string[] {
  const active = events
    .filter(isBlockingEvent)
    .map((e) => ({ e, startMs: Date.parse(e.startAt), endMs: Date.parse(e.endAt) }))
    .filter((x) => Number.isFinite(x.startMs) && Number.isFinite(x.endMs) && x.endMs > x.startMs)
    .sort((a, b) => a.startMs - b.startMs);

  const ids = new Set<string>();
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i]!;
      const b = active[j]!;
      if (b.startMs >= a.endMs) break;
      if (intervalOverlaps(a.startMs, a.endMs, b.startMs, b.endMs)) {
        ids.add(a.e.id);
        ids.add(b.e.id);
      }
    }
  }
  return Array.from(ids);
}

/**
 * Enumerates every pairwise collision with exact overlap duration in minutes.
 */
export function findConflictPairs(events: CalendarEventItem[]): ConflictPair[] {
  const active = events
    .filter(isBlockingEvent)
    .map((e) => ({ e, startMs: Date.parse(e.startAt), endMs: Date.parse(e.endAt) }))
    .filter((x) => Number.isFinite(x.startMs) && Number.isFinite(x.endMs) && x.endMs > x.startMs)
    .sort((a, b) => a.startMs - b.startMs);

  const pairs: ConflictPair[] = [];
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i]!;
      const b = active[j]!;
      if (b.startMs >= a.endMs) break;
      if (intervalOverlaps(a.startMs, a.endMs, b.startMs, b.endMs)) {
        const overlapMs = Math.min(a.endMs, b.endMs) - Math.max(a.startMs, b.startMs);
        pairs.push({
          firstId: a.e.id,
          secondId: b.e.id,
          firstTitle: a.e.title,
          secondTitle: b.e.title,
          overlapMinutes: Math.max(1, Math.round(overlapMs / 60_000)),
        });
      }
    }
  }
  return pairs;
}

/**
 * Finds the earliest conflict-free time slot preserving the target event's exact duration,
 * stepping forward past any colliding active events (with optional padding minutes).
 */
export function findNextFreeSlot(
  targetEvent: CalendarEventItem,
  allEvents: CalendarEventItem[],
  opts?: { paddingMinutes?: number; roundStepMinutes?: number },
): { startAt: string; endAt: string } {
  const paddingMs = (opts?.paddingMinutes ?? 5) * 60_000;
  const stepMs = (opts?.roundStepMinutes ?? 15) * 60_000;

  const origStart = Date.parse(targetEvent.startAt);
  const origEnd = Date.parse(targetEvent.endAt);
  const durationMs =
    Number.isFinite(origStart) && Number.isFinite(origEnd) && origEnd > origStart
      ? origEnd - origStart
      : 30 * 60_000;

  const blockers = allEvents
    .filter((e) => e.id !== targetEvent.id && isBlockingEvent(e))
    .map((e) => ({ startMs: Date.parse(e.startAt), endMs: Date.parse(e.endAt) }))
    .filter((x) => Number.isFinite(x.startMs) && Number.isFinite(x.endMs) && x.endMs > x.startMs)
    .sort((a, b) => a.startMs - b.startMs);

  let candidateStart = Number.isFinite(origStart) ? origStart : Date.now();
  // Round upward cleanly to next grid boundary so auto-resolved times look human-friendly
  const remainder = candidateStart % stepMs;
  if (remainder !== 0) {
    candidateStart += stepMs - remainder;
  }

  for (let guard = 0; guard < 200; guard++) {
    const candidateEnd = candidateStart + durationMs;
    const hit = blockers.find((b) => intervalOverlaps(candidateStart, candidateEnd, b.startMs, b.endMs));
    if (!hit) {
      return {
        startAt: new Date(candidateStart).toISOString(),
        endAt: new Date(candidateEnd).toISOString(),
      };
    }

    const jumped = hit.endMs + paddingMs;
    const rem = jumped % stepMs;
    candidateStart = rem === 0 ? jumped : jumped + (stepMs - rem);
  }

  return {
    startAt: new Date(candidateStart).toISOString(),
    endAt: new Date(candidateStart + durationMs).toISOString(),
  };
}

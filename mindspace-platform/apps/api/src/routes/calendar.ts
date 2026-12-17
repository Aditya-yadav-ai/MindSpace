import crypto from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { calendarEvents, db } from "@mindspace/db";

import { resolveTenantUserId } from "../lib/security.js";

export type InMemoryCalendarEvent = {
  id: string;
  userId: string;
  captureId?: string | null;
  title: string;
  description?: string | null;
  startAt: string;
  endAt: string;
  status: "pending_approval" | "scheduled" | "completed" | "dismissed";
  priority: "low" | "medium" | "high";
  reminderMinutesBefore: number;
  notifiedAt?: string | null;
};

const CreateEventBody = z.object({
  captureId: z.string().uuid().optional(),
  title: z.string().trim().min(1).max(200),
  description: z.string().max(1000).optional(),
  startAt: z.string().datetime(),
  endAt: z.string().datetime(),
  status: z.enum(["pending_approval", "scheduled", "completed", "dismissed"]).default("scheduled"),
  priority: z.enum(["low", "medium", "high"]).default("medium"),
  reminderMinutesBefore: z.number().int().min(0).max(1440).default(15),
});

const PatchEventBody = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  startAt: z.string().datetime().optional(),
  endAt: z.string().datetime().optional(),
  status: z.enum(["pending_approval", "scheduled", "completed", "dismissed"]).optional(),
  priority: z.enum(["low", "medium", "high"]).optional(),
});

function detectConflicts(events: InMemoryCalendarEvent[]) {
  const scheduled = events
    .filter((e) => e.status === "scheduled")
    .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt));

  const conflictIds = new Set<string>();
  for (let i = 0; i < scheduled.length - 1; i++) {
    const curr = scheduled[i]!;
    const next = scheduled[i + 1]!;
    if (Date.parse(next.startAt) < Date.parse(curr.endAt)) {
      conflictIds.add(curr.id);
      conflictIds.add(next.id);
    }
  }
  return Array.from(conflictIds);
}

export function registerCalendarRoutes(
  app: FastifyInstance,
  deps: { memoryEvents: InMemoryCalendarEvent[] },
) {
  app.get("/v1/calendar", async (request, reply) => {
    const userId = resolveTenantUserId(request);
    if (!userId) {
      return reply.status(400).send({ error: "Invalid X-MindSpace-User UUID header" });
    }

    if (process.env["MINDSPACE_INMEMORY_ONLY"] !== "1") {
      try {
        const rows = await db
          .select()
          .from(calendarEvents)
          .where(eq(calendarEvents.userId, userId))
          .orderBy(asc(calendarEvents.startAt));

      if (rows.length > 0) {
        const serialized: InMemoryCalendarEvent[] = rows.map((r) => ({
          id: r.id,
          userId: r.userId,
          captureId: r.captureId,
          title: r.title,
          description: r.description,
          startAt: r.startAt.toISOString(),
          endAt: r.endAt.toISOString(),
          status: r.status,
          priority: r.priority,
          reminderMinutesBefore: r.reminderMinutesBefore,
          notifiedAt: r.notifiedAt ? r.notifiedAt.toISOString() : null,
        }));
          return {
            ok: true,
            events: serialized,
            conflictIds: detectConflicts(serialized),
          };
        }
      } catch {
        /* fallback to memoryEvents */
      }
    }

    const tenantEvents = deps.memoryEvents.filter((e) => e.userId === userId);
    return {
      ok: true,
      events: tenantEvents,
      conflictIds: detectConflicts(tenantEvents),
    };
  });

  app.post("/v1/calendar", async (request, reply) => {
    const parsed = CreateEventBody.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(422).send({ error: "Invalid calendar event", issues: parsed.error.issues });
    }

    const userId = resolveTenantUserId(request);
    if (!userId) {
      return reply.status(400).send({ error: "Invalid X-MindSpace-User UUID header" });
    }
    const id = crypto.randomUUID();
    const data = parsed.data;

    const record: InMemoryCalendarEvent = {
      id,
      userId,
      captureId: data.captureId ?? null,
      title: data.title,
      description: data.description ?? null,
      startAt: data.startAt,
      endAt: data.endAt,
      status: data.status,
      priority: data.priority,
      reminderMinutesBefore: data.reminderMinutesBefore,
      notifiedAt: null,
    };

    if (process.env["MINDSPACE_INMEMORY_ONLY"] !== "1") {
      try {
        await db.insert(calendarEvents).values({
          id,
          userId,
          captureId: data.captureId ?? null,
          title: data.title,
          description: data.description ?? null,
          startAt: new Date(data.startAt),
          endAt: new Date(data.endAt),
          status: data.status,
          priority: data.priority,
          reminderMinutesBefore: data.reminderMinutesBefore,
        });
      } catch {
        /* fallback */
      }
    }

    deps.memoryEvents.push(record);
    return reply.status(201).send({ ok: true, event: record });
  });

  app.patch<{ Params: { id: string } }>("/v1/calendar/:id", async (request, reply) => {
    const parsed = PatchEventBody.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(422).send({ error: "Invalid update", issues: parsed.error.issues });
    }
    const { id } = request.params;
    const userId = resolveTenantUserId(request);
    if (!userId) {
      return reply.status(400).send({ error: "Invalid X-MindSpace-User UUID header" });
    }
    const patch = parsed.data;

    let updatedInDb = false;
    if (process.env["MINDSPACE_INMEMORY_ONLY"] !== "1") {
      try {
        const updated = await db
          .update(calendarEvents)
          .set({
            ...(patch.title ? { title: patch.title } : {}),
            ...(patch.startAt ? { startAt: new Date(patch.startAt) } : {}),
            ...(patch.endAt ? { endAt: new Date(patch.endAt) } : {}),
            ...(patch.status ? { status: patch.status } : {}),
            ...(patch.priority ? { priority: patch.priority } : {}),
            updatedAt: new Date(),
          })
          .where(and(eq(calendarEvents.id, id), eq(calendarEvents.userId, userId)))
          .returning({ id: calendarEvents.id });
        updatedInDb = updated.length > 0;
      } catch {
        /* fallback */
      }
    }

    const idx = deps.memoryEvents.findIndex((e) => e.id === id && e.userId === userId);
    if (idx !== -1) {
      deps.memoryEvents[idx] = {
        ...deps.memoryEvents[idx]!,
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.startAt !== undefined ? { startAt: patch.startAt } : {}),
        ...(patch.endAt !== undefined ? { endAt: patch.endAt } : {}),
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.priority !== undefined ? { priority: patch.priority } : {}),
      };
      return { ok: true, id };
    }

    if (updatedInDb) {
      return { ok: true, id };
    }

    return reply.status(404).send({ error: "Calendar event not found", id });
  });

  app.delete<{ Params: { id: string } }>("/v1/calendar/:id", async (request, reply) => {
    const { id } = request.params;
    const userId = resolveTenantUserId(request);
    if (!userId) {
      return reply.status(400).send({ error: "Invalid X-MindSpace-User UUID header" });
    }

    let deletedFromDb = false;
    if (process.env["MINDSPACE_INMEMORY_ONLY"] !== "1") {
      try {
        const removed = await db
          .delete(calendarEvents)
          .where(and(eq(calendarEvents.id, id), eq(calendarEvents.userId, userId)))
          .returning({ id: calendarEvents.id });
        deletedFromDb = removed.length > 0;
      } catch {
        /* fallback to memoryEvents */
      }
    }

    const idx = deps.memoryEvents.findIndex((e) => e.id === id && e.userId === userId);
    if (idx !== -1) {
      deps.memoryEvents.splice(idx, 1);
      return { ok: true, id, deleted: true };
    }

    if (deletedFromDb) {
      return { ok: true, id, deleted: true };
    }

    return reply.status(404).send({ error: "Calendar event not found", id });
  });

  /** Returns scheduled reminders whose notification window has arrived cleanly. */
  app.get("/v1/calendar/due-reminders", async (request, reply) => {
    const userId = resolveTenantUserId(request);
    if (!userId) {
      return reply.status(400).send({ error: "Invalid X-MindSpace-User UUID header" });
    }
    const nowMs = Date.now();
    const due = deps.memoryEvents.filter((ev) => {
      if (ev.userId !== userId || ev.status !== "scheduled" || ev.notifiedAt) return false;
      const startMs = Date.parse(ev.startAt);
      const notifyAtMs = startMs - ev.reminderMinutesBefore * 60_000;
      return notifyAtMs <= nowMs && startMs + 3_600_000 >= nowMs;
    });
    return { ok: true, due };
  });
}

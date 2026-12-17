import Dexie, { type Table } from "dexie";

import type { CapturePayload } from "@mindspace/shared";

export type OfflineQueueStatus = "SYNC_PENDING" | "SYNCING" | "SYNCED" | "FAILED";

export type OfflineCaptureRecord = {
  id?: number;
  idempotencyKey: string;
  apiBaseUrl: string;
  payload: CapturePayload;
  status: OfflineQueueStatus;
  attempts: number;
  createdAt: number;
  lastError?: string | undefined;
};

export class MindSpaceOfflineDB extends Dexie {
  offlineCaptures!: Table<OfflineCaptureRecord, number>;

  constructor(name = "mindspace_offline_v1") {
    super(name);
    this.version(1).stores({
      offlineCaptures: "++id, &idempotencyKey, status, createdAt",
    });
  }
}

let defaultDb: MindSpaceOfflineDB | null = null;

export function getOfflineDb(dbInstance?: MindSpaceOfflineDB): MindSpaceOfflineDB {
  if (dbInstance) return dbInstance;
  if (!defaultDb) {
    defaultDb = new MindSpaceOfflineDB();
  }
  return defaultDb;
}

export async function enqueueOfflineCapture(
  params: {
    apiBaseUrl: string;
    payload: CapturePayload;
    lastError?: string | undefined;
  },
  dbInstance?: MindSpaceOfflineDB,
): Promise<OfflineCaptureRecord> {
  const db = getOfflineDb(dbInstance);
  const idempotencyKey =
    typeof params.payload.idempotencyKey === "string" && params.payload.idempotencyKey.trim()
      ? params.payload.idempotencyKey
      : crypto.randomUUID();
  const existing = await db.offlineCaptures
    .where("idempotencyKey")
    .equals(idempotencyKey)
    .first();

  if (existing) {
    return existing;
  }

  const record: OfflineCaptureRecord = {
    idempotencyKey,
    apiBaseUrl: params.apiBaseUrl,
    payload: { ...params.payload, idempotencyKey },
    status: "SYNC_PENDING",
    attempts: 0,
    createdAt: Date.now(),
    lastError: params.lastError,
  };

  const id = await db.offlineCaptures.add(record);
  return { ...record, id };
}

export async function listOfflineCaptures(
  dbInstance?: MindSpaceOfflineDB,
): Promise<OfflineCaptureRecord[]> {
  const db = getOfflineDb(dbInstance);
  return db.offlineCaptures.orderBy("createdAt").toArray();
}

export async function getPendingCaptureCount(dbInstance?: MindSpaceOfflineDB): Promise<number> {
  const db = getOfflineDb(dbInstance);
  return db.offlineCaptures.where("status").equals("SYNC_PENDING").count();
}

export type DispatchOfflineFn = (record: OfflineCaptureRecord) => Promise<{ ok: boolean; error?: string }>;

/**
 * Replays all SYNC_PENDING records with their preserved X-Idempotency-Key.
 * Deletes synced items cleanly; marks FAILED after 5 consecutive attempts.
 */
export async function flushOfflineCaptures(
  dispatchFn: DispatchOfflineFn,
  dbInstance?: MindSpaceOfflineDB,
): Promise<{ synced: number; remaining: number; failed: number }> {
  const db = getOfflineDb(dbInstance);
  const pending = await db.offlineCaptures.where("status").equals("SYNC_PENDING").toArray();

  let synced = 0;
  let failed = 0;

  for (const item of pending) {
    if (item.id == null) continue;
    await db.offlineCaptures.update(item.id, { status: "SYNCING" });

    try {
      const result = await dispatchFn(item);
      if (result.ok) {
        await db.offlineCaptures.delete(item.id);
        synced += 1;
      } else {
        const nextAttempts = item.attempts + 1;
        const nextStatus: OfflineQueueStatus = nextAttempts >= 5 ? "FAILED" : "SYNC_PENDING";
        await db.offlineCaptures.update(item.id, {
          status: nextStatus,
          attempts: nextAttempts,
          lastError: result.error || "Sync rejected",
        });
        if (nextStatus === "FAILED") failed += 1;
      }
    } catch (err) {
      const nextAttempts = item.attempts + 1;
      const nextStatus: OfflineQueueStatus = nextAttempts >= 5 ? "FAILED" : "SYNC_PENDING";
      await db.offlineCaptures.update(item.id, {
        status: nextStatus,
        attempts: nextAttempts,
        lastError: err instanceof Error ? err.message : String(err),
      });
      if (nextStatus === "FAILED") failed += 1;
    }
  }

  const remaining = await db.offlineCaptures.where("status").equals("SYNC_PENDING").count();
  return { synced, remaining, failed };
}

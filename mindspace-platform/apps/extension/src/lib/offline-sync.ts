import {
  getOfflineDb,
  type DispatchOfflineFn,
  type MindSpaceOfflineDB,
  type OfflineQueueStatus,
} from "./offline-queue.js";

/**
 * Replays SYNC_PENDING records to POST /v1/captures/stream and marks successful items SYNCED.
 */
export async function flushPendingCaptures(params: {
  dispatchFn: DispatchOfflineFn;
  db?: MindSpaceOfflineDB | undefined;
}): Promise<{ synced: number; remaining: number; failed: number }> {
  const db = getOfflineDb(params.db);
  const pending = await db.offlineCaptures.where("status").equals("SYNC_PENDING").toArray();

  let synced = 0;
  let failed = 0;

  for (const item of pending) {
    if (item.id == null) continue;
    await db.offlineCaptures.update(item.id, { status: "SYNCING" });

    try {
      const result = await params.dispatchFn(item);
      if (result.ok) {
        await db.offlineCaptures.update(item.id, {
          status: "SYNCED",
          lastError: undefined,
        });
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
        lastError: err instanceof Error ? err.message : "Network error",
      });
      if (nextStatus === "FAILED") failed += 1;
    }
  }

  const remaining = await db.offlineCaptures.where("status").equals("SYNC_PENDING").count();
  return { synced, remaining, failed };
}

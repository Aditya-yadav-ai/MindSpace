/**
 * Server-side SQLite persistence for Real-Time Extension <-> Web Workspace synchronization.
 * Stores Alt+B screen captures, Gmail drafts, Calendar events, Sheets logs, and Docs exports.
 */
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

export type SyncedCaptureRecord = {
  id: string;
  userId: string;
  url: string;
  title: string;
  domain: string;
  text: string;
  selection?: string | undefined;
  emails?: string[] | undefined;
  screenshot?: string | null | undefined;
  capturedAt: string;
  capturedVia: string;
  analysis?: Record<string, unknown> | null | undefined;
};

export type SyncedActionRecord = {
  id: string;
  userId: string;
  service: string;
  action: string;
  title: string;
  summary: string;
  status: "completed" | "simulated";
  webUrl?: string | null | undefined;
  payload?: Record<string, unknown> | undefined;
  createdAt: string;
};

let _syncDb: DatabaseSync | null = null;

function getSyncDbPath(): string {
  if (process.env["MINDSPACE_AUTH_DB_PATH"]) {
    return process.env["MINDSPACE_AUTH_DB_PATH"];
  }
  const cwd = process.cwd();
  if (fs.existsSync(path.join(cwd, "apps/api/mas/outputs"))) {
    return path.join(cwd, "apps/api/mas/outputs/mindspace_auth.db");
  }
  if (fs.existsSync(path.join(cwd, "mindspace-stage8/apps/api/mas/outputs"))) {
    return path.join(cwd, "mindspace-stage8/apps/api/mas/outputs/mindspace_auth.db");
  }
  return path.resolve(cwd, "apps/api/mas/outputs/mindspace_auth.db");
}

function getSyncDb(): DatabaseSync {
  if (!_syncDb) {
    const dbPath = getSyncDbPath();
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    _syncDb = new DatabaseSync(dbPath);
    _syncDb.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;

      CREATE TABLE IF NOT EXISTS workspace_synced_captures (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        url TEXT NOT NULL,
        title TEXT NOT NULL,
        domain TEXT NOT NULL,
        text TEXT NOT NULL,
        emails_json TEXT,
        screenshot TEXT,
        analysis_json TEXT,
        captured_via TEXT NOT NULL,
        captured_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS workspace_synced_actions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        service TEXT NOT NULL,
        action TEXT NOT NULL,
        title TEXT NOT NULL,
        summary TEXT NOT NULL,
        status TEXT NOT NULL,
        web_url TEXT,
        payload_json TEXT,
        created_at TEXT NOT NULL
      );
    `);
  }
  return _syncDb;
}

export function saveSyncedCapture(capture: SyncedCaptureRecord): SyncedCaptureRecord {
  const db = getSyncDb();
  db.prepare(
    `INSERT OR REPLACE INTO workspace_synced_captures
     (id, user_id, url, title, domain, text, emails_json, screenshot, analysis_json, captured_via, captured_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    capture.id,
    capture.userId || "local-user",
    capture.url || "",
    capture.title || "Captured Screen",
    capture.domain || "",
    (capture.text || "").slice(0, 60_000),
    JSON.stringify(capture.emails || []),
    capture.screenshot || null,
    capture.analysis ? JSON.stringify(capture.analysis) : null,
    capture.capturedVia || "alt+b",
    capture.capturedAt || new Date().toISOString(),
  );
  return capture;
}

export function saveSyncedAction(action: SyncedActionRecord): SyncedActionRecord {
  const db = getSyncDb();
  db.prepare(
    `INSERT OR REPLACE INTO workspace_synced_actions
     (id, user_id, service, action, title, summary, status, web_url, payload_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    action.id,
    action.userId || "local-user",
    action.service,
    action.action,
    action.title,
    action.summary,
    action.status,
    action.webUrl || null,
    action.payload ? JSON.stringify(action.payload) : null,
    action.createdAt || new Date().toISOString(),
  );
  return action;
}

export function listWorkspaceSyncState(
  userId = "local-user",
  limit = 25,
): {
  captures: SyncedCaptureRecord[];
  actions: SyncedActionRecord[];
} {
  const db = getSyncDb();
  const capRows = db
    .prepare(
      `SELECT id, user_id, url, title, domain, text, emails_json, screenshot, analysis_json, captured_via, captured_at
       FROM workspace_synced_captures
       WHERE user_id = ? OR user_id = 'local-user'
       ORDER BY captured_at DESC
       LIMIT ?`,
    )
    .all(userId, limit) as Array<Record<string, unknown>>;

  const actRows = db
    .prepare(
      `SELECT id, user_id, service, action, title, summary, status, web_url, payload_json, created_at
       FROM workspace_synced_actions
       WHERE user_id = ? OR user_id = 'local-user'
       ORDER BY created_at DESC
       LIMIT ?`,
    )
    .all(userId, limit) as Array<Record<string, unknown>>;

  const captures: SyncedCaptureRecord[] = capRows.map((r) => ({
    id: String(r["id"]),
    userId: String(r["user_id"]),
    url: String(r["url"] || ""),
    title: String(r["title"] || ""),
    domain: String(r["domain"] || ""),
    text: String(r["text"] || ""),
    emails: safeJsonArray<string>(r["emails_json"]),
    screenshot: typeof r["screenshot"] === "string" ? r["screenshot"] : null,
    capturedVia: String(r["captured_via"] || "alt+b"),
    capturedAt: String(r["captured_at"] || ""),
    analysis: safeJsonObj(r["analysis_json"]),
  }));

  const actions: SyncedActionRecord[] = actRows.map((r) => ({
    id: String(r["id"]),
    userId: String(r["user_id"]),
    service: String(r["service"] || "ai") as SyncedActionRecord["service"],
    action: String(r["action"] || ""),
    title: String(r["title"] || ""),
    summary: String(r["summary"] || ""),
    status: r["status"] === "simulated" ? "simulated" : "completed",
    webUrl: typeof r["web_url"] === "string" ? r["web_url"] : null,
    payload: safeJsonObj(r["payload_json"]) || undefined,
    createdAt: String(r["created_at"] || ""),
  }));

  return { captures, actions };
}

function safeJsonArray<T>(val: unknown): T[] {
  if (typeof val !== "string" || !val) return [];
  try {
    const parsed = JSON.parse(val);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function safeJsonObj(val: unknown): Record<string, unknown> | null {
  if (typeof val !== "string" || !val) return null;
  try {
    const parsed = JSON.parse(val);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

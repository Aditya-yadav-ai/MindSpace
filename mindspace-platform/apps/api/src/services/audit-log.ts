import fs from "node:fs";
import path from "node:path";

import type { AuditLogEntry } from "@mindspace/shared";

const MAX_IN_MEMORY_AUDIT = 100;
const inMemoryAuditEntries: AuditLogEntry[] = [];

export function appendAuditEntry(entry: Omit<AuditLogEntry, "timestamp"> & { timestamp?: string }): void {
  inMemoryAuditEntries.unshift({
    timestamp: entry.timestamp ?? new Date().toISOString(),
    event: entry.event,
    actor: entry.actor,
    status: entry.status,
    detail: entry.detail,
  });
  if (inMemoryAuditEntries.length > MAX_IN_MEMORY_AUDIT) {
    inMemoryAuditEntries.length = MAX_IN_MEMORY_AUDIT;
  }
}

function findPythonAuditTrailPath(): string | null {
  const configured = process.env["MINDSPACE_AUDIT_LOG_PATH"];
  const candidates = [
    ...(configured ? [configured] : []),
    path.resolve(process.cwd(), "../../mindspace-stage8/apps/api/mas/outputs/audit_trail.jsonl"),
    path.resolve(process.cwd(), "../mindspace-stage8/apps/api/mas/outputs/audit_trail.jsonl"),
    path.resolve(process.cwd(), "apps/api/mas/outputs/audit_trail.jsonl"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

/**
 * Returns recent live execution audit logs combined with Stage 8 MAS `audit_trail.jsonl`
 * records (when present on disk) so the extension & dashboard expose real system telemetry.
 */
export function readAuditEntries(limit = 30): AuditLogEntry[] {
  const merged: AuditLogEntry[] = [...inMemoryAuditEntries];
  const jsonlPath = findPythonAuditTrailPath();

  if (jsonlPath) {
    try {
      const lines = fs
        .readFileSync(jsonlPath, "utf8")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(-20)
        .reverse();

      for (const line of lines) {
        try {
          const parsed = JSON.parse(line) as Record<string, unknown>;
          const timestamp =
            typeof parsed["timestamp"] === "string"
              ? parsed["timestamp"]
              : typeof parsed["ts"] === "string"
                ? parsed["ts"]
                : new Date().toISOString();
          const event =
            typeof parsed["event"] === "string"
              ? parsed["event"]
              : typeof parsed["action"] === "string"
                ? parsed["action"]
                : typeof parsed["tool"] === "string"
                  ? parsed["tool"]
                  : "mas_execution";
          const actor =
            typeof parsed["agent"] === "string"
              ? parsed["agent"]
              : typeof parsed["actor"] === "string"
                ? parsed["actor"]
                : "mas-pipeline";
          const status =
            typeof parsed["status"] === "string"
              ? parsed["status"]
              : typeof parsed["verdict"] === "string"
                ? parsed["verdict"]
                : "recorded";
          const detail =
            typeof parsed["summary"] === "string"
              ? parsed["summary"]
              : typeof parsed["detail"] === "string"
                ? parsed["detail"]
                : typeof parsed["goal"] === "string"
                  ? parsed["goal"]
                  : line.slice(0, 180);

          merged.push({ timestamp, event, actor, status, detail });
        } catch {
          /* skip malformed jsonl line */
        }
      }
    } catch {
      /* ignore file read issue */
    }
  }

  return merged.slice(0, limit);
}

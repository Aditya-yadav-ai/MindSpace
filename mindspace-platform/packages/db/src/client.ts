import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import * as schema from "./schema.js";

function loadMonorepoEnvIfPresent() {
  if (process.env["MINDSPACE_INMEMORY_ONLY"] === "1" || process.env["DATABASE_URL"]) return;
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(__dirname, "../../../.env"),
    path.resolve(__dirname, "../../.env"),
  ];
  for (const envPath of candidates) {
    if (fs.existsSync(envPath) && typeof process.loadEnvFile === "function") {
      try {
        process.loadEnvFile(envPath);
        break;
      } catch {
        /* ignore malformed optional local env */
      }
    }
  }
}

loadMonorepoEnvIfPresent();

const connectionString =
  process.env["DATABASE_URL"] ||
  "postgres://mindspace:mindspace_dev_pass@localhost:5432/mindspace";

export const pool = new Pool({
  connectionString,
  max: 20,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});

export const db = drizzle(pool, { schema });

export async function checkDatabaseHealth(): Promise<{ ok: boolean; pgvector: boolean; error?: string }> {
  try {
    const res = await pool.query<{ has_vector: boolean }>(
      "SELECT EXISTS(SELECT 1 FROM pg_extension WHERE extname = 'vector') AS has_vector",
    );
    return { ok: true, pgvector: Boolean(res.rows[0]?.has_vector) };
  } catch (err) {
    const code =
      err && typeof err === "object" && "code" in err ? String((err as { code?: unknown }).code) : "";
    const msg = err instanceof Error && err.message ? err.message : err instanceof Error ? err.name : String(err);
    return {
      ok: false,
      pgvector: false,
      error: code ? `${msg} (${code})` : msg,
    };
  }
}

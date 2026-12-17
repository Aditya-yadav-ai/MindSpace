import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { pool } from "./client.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function runMigrations() {
  const sqlPath = path.resolve(__dirname, "../sql/0001_init.sql");
  const ddl = fs.readFileSync(sqlPath, "utf8");
  await pool.query(ddl);
  console.log("[db] Applied 0001_init.sql cleanly (PostgreSQL + pgvector).");
  await pool.end();
}

runMigrations().catch((err) => {
  console.error("[db] Migration failed:", err);
  process.exit(1);
});

import { buildApiServer } from "./server.js";

const PORT = Number(process.env["PORT"] || process.env["API_PORT"] || 4000);
const HOST = process.env["HOST"] || "0.0.0.0";

async function main() {
  const { app } = await buildApiServer();
  await app.listen({ port: PORT, host: HOST });
  console.log(`[mindspace-api] Listening on http://${HOST}:${PORT}`);
}

main().catch((err) => {
  console.error("[mindspace-api] Fatal startup error:", err);
  process.exit(1);
});

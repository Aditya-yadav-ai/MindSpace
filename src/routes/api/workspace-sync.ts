/**
 * Real-time synchronization API bridging the Chrome Extension Side-Panel
 * and the Web Dashboard across custom domains and local ports.
 */
import { createFileRoute } from "@tanstack/react-router";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type,Authorization",
};

export const Route = createFileRoute("/api/workspace-sync")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: CORS_HEADERS }),
      GET: async ({ request }) => {
        try {
          const url = new URL(request.url);
          const userId = url.searchParams.get("userId") || "local-user";
          const { listWorkspaceSyncState } = await import("@/lib/workspace-sync.server");
          const data = listWorkspaceSyncState(userId, 25);
          return new Response(JSON.stringify({ ok: true, ...data }), {
            status: 200,
            headers: { "Content-Type": "application/json", ...CORS_HEADERS },
          });
        } catch (err) {
          return new Response(
            JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }),
            { status: 500, headers: { "Content-Type": "application/json", ...CORS_HEADERS } },
          );
        }
      },
      POST: async ({ request }) => {
        try {
          const body = (await request.json()) as {
            type?: "capture" | "action";
            userId?: string;
            capture?: Record<string, unknown>;
            action?: Record<string, unknown>;
          };
          const userId = body.userId || "local-user";
          const { saveSyncedCapture, saveSyncedAction } =
            await import("@/lib/workspace-sync.server");

          if (body.type === "capture" && body.capture) {
            const c = body.capture;
            const saved = saveSyncedCapture({
              id: String(c["id"] || `cap-${Date.now()}`),
              userId,
              url: String(c["url"] || ""),
              title: String(c["title"] || "Captured Screen"),
              domain: String(c["domain"] || ""),
              text: String(c["text"] || ""),
              emails: Array.isArray(c["emails"]) ? (c["emails"] as string[]) : [],
              screenshot: typeof c["screenshot"] === "string" ? c["screenshot"] : null,
              capturedVia: String(c["capturedVia"] || "alt+b"),
              capturedAt: String(c["capturedAt"] || new Date().toISOString()),
              analysis:
                c["analysis"] && typeof c["analysis"] === "object"
                  ? (c["analysis"] as Record<string, unknown>)
                  : null,
            });
            return new Response(JSON.stringify({ ok: true, capture: saved }), {
              status: 200,
              headers: { "Content-Type": "application/json", ...CORS_HEADERS },
            });
          }

          if (body.type === "action" && body.action) {
            const a = body.action;
            const saved = saveSyncedAction({
              id: String(a["id"] || `act-${Date.now()}`),
              userId,
              service: String(a["service"] || "ai"),
              action: String(a["action"] || ""),
              title: String(a["title"] || "Workspace Action"),
              summary: String(a["summary"] || ""),
              status: a["status"] === "simulated" ? "simulated" : "completed",
              webUrl: typeof a["webUrl"] === "string" ? a["webUrl"] : null,
              payload:
                a["payload"] && typeof a["payload"] === "object"
                  ? (a["payload"] as Record<string, unknown>)
                  : undefined,
              createdAt: String(a["createdAt"] || new Date().toISOString()),
            });
            return new Response(JSON.stringify({ ok: true, action: saved }), {
              status: 200,
              headers: { "Content-Type": "application/json", ...CORS_HEADERS },
            });
          }

          return new Response(JSON.stringify({ ok: false, error: "Invalid sync payload" }), {
            status: 400,
            headers: { "Content-Type": "application/json", ...CORS_HEADERS },
          });
        } catch (err) {
          return new Response(
            JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }),
            { status: 500, headers: { "Content-Type": "application/json", ...CORS_HEADERS } },
          );
        }
      },
    },
  },
});

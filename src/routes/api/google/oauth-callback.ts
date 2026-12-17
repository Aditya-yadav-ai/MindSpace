/**
 * Stage 5 & 8 — Google's OAuth redirect target and extension coordination endpoint.
 *
 * Handles:
 * 1. GET with ?action=url: returns server PKCE-backed Google consent URL.
 * 2. GET with ?action=status: returns current Google connection status.
 * 3. GET with ?action=disconnect: disconnects Google and revokes tokens.
 * 4. GET with ?code=&state=: completes OAuth authorization code exchange.
 * 5. OPTIONS: responds with CORS headers for extension client access.
 */
import { createFileRoute } from "@tanstack/react-router";

function redirectToApp(status: "connected" | "error", detail?: string) {
  const params = new URLSearchParams({ view: "accounts", google: status });
  if (detail) params.set("detail", detail.slice(0, 300));
  return new Response(null, { status: 302, headers: { Location: `/?${params.toString()}` } });
}

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type,Authorization",
};

export const Route = createFileRoute("/api/google/oauth-callback")({
  server: {
    handlers: {
      OPTIONS: async () => {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      },
      POST: async ({ request }) => {
        try {
          const body = (await request.json()) as {
            action: string;
            input: Record<string, unknown>;
            userId?: string;
          };
          const { action, input, userId = "local-user" } = body;
          const { createGoogleServices } = await import("@/lib/google/adapter.server");
          const { getConnectionStatus, isGoogleOAuthConfigured } =
            await import("@/lib/google/oauth.server");
          const { executeSimulatedGoogleAction } = await import("@/lib/google/simulation.server");

          const oauthReady = isGoogleOAuthConfigured();
          const connStatus = await getConnectionStatus(userId).catch(() => ({
            connected: false,
          }));

          // Graceful Local Simulation Mode whenever Google OAuth credentials aren't configured or user isn't linked
          if (!oauthReady || !connStatus.connected) {
            const simResult = executeSimulatedGoogleAction(action, input || {});
            return new Response(JSON.stringify({ ok: true, simulated: true, result: simResult }), {
              status: 200,
              headers: { "Content-Type": "application/json", ...CORS_HEADERS },
            });
          }

          const services = createGoogleServices(userId);
          type ServiceMethod = (arg: never) => Promise<unknown>;
          const dynamicServices = services as unknown as Record<string, ServiceMethod | undefined>;

          let result: unknown;
          switch (action) {
            case "gmail.create_draft":
              result = await services.createEmailDraft(
                input as Parameters<typeof services.createEmailDraft>[0],
              );
              break;
            case "gmail.list_recent":
              result = await services.listRecentEmails(
                input as Parameters<typeof services.listRecentEmails>[0],
              );
              break;
            case "calendar.create_event":
              result = await services.createCalendarEvent(
                input as Parameters<typeof services.createCalendarEvent>[0],
              );
              break;
            case "calendar.list_events":
              result = await services.listUpcomingEvents(
                input as Parameters<typeof services.listUpcomingEvents>[0],
              );
              break;
            case "drive.save_file":
              result = await services.saveDriveFile(
                input as Parameters<typeof services.saveDriveFile>[0],
              );
              break;
            case "drive.search":
              result = await services.searchDriveFiles(
                input as Parameters<typeof services.searchDriveFiles>[0],
              );
              break;
            case "docs.create":
              result = await services.createDocument(
                input as Parameters<typeof services.createDocument>[0],
              );
              break;
            case "docs.read":
              result = await services.readDocument(
                input as Parameters<typeof services.readDocument>[0],
              );
              break;
            case "sheets.create":
              result = await services.createSpreadsheet(
                input as Parameters<typeof services.createSpreadsheet>[0],
              );
              break;
            case "sheets.read":
              result = await services.readSheetRange(
                input as Parameters<typeof services.readSheetRange>[0],
              );
              break;
            case "sheets.append":
              result = await services.appendSheetValues(
                input as Parameters<typeof services.appendSheetValues>[0],
              );
              break;
            case "tasks.create":
              result = await services.createTask(
                input as Parameters<typeof services.createTask>[0],
              );
              break;
            case "tasks.list":
              result = await services.listTasks(input as Parameters<typeof services.listTasks>[0]);
              break;
            case "tasks.mark_done":
              result = await services.markTaskDone(
                input as Parameters<typeof services.markTaskDone>[0],
              );
              break;
            case "contacts.search":
              result = await services.searchContacts(
                input as Parameters<typeof services.searchContacts>[0],
              );
              break;
            case "contacts.create":
              result = await services.createContact(
                input as Parameters<typeof services.createContact>[0],
              );
              break;
            case "meet.create_space":
              result = await services.createMeetingSpace(
                input as Parameters<typeof services.createMeetingSpace>[0],
              );
              break;
            case "maps.directions":
              result = await services.getDirections(
                input as Parameters<typeof services.getDirections>[0],
              );
              break;
            case "maps.places":
              result = await services.searchPlaces(
                input as Parameters<typeof services.searchPlaces>[0],
              );
              break;
            case "youtube.search":
              result = await services.searchVideos(
                input as Parameters<typeof services.searchVideos>[0],
              );
              break;
            default: {
              const fn = dynamicServices[action];
              if (typeof fn === "function") {
                result = await fn(input as never);
              } else {
                throw new Error(`Unsupported tool action: ${action}`);
              }
            }
          }
          return new Response(JSON.stringify({ ok: true, result }), {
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
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const action = url.searchParams.get("action");

        // Action 1: Extension or client requests a Google Auth URL
        if (action === "url") {
          try {
            const userId = url.searchParams.get("userId") || "local-user";
            const email = url.searchParams.get("email") || undefined;
            const scopesParam = url.searchParams.get("scopes");
            const scopes = scopesParam ? scopesParam.split(",").filter(Boolean) : undefined;
            const { createAuthorizationUrl, isGoogleOAuthConfigured } =
              await import("@/lib/google/oauth.server");
            if (!isGoogleOAuthConfigured()) {
              return new Response(
                JSON.stringify({
                  url: null,
                  simulationMode: true,
                  message:
                    "Running in Local Simulation Mode — configure valid GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET for live Google OAuth.",
                }),
                { status: 200, headers: { "Content-Type": "application/json", ...CORS_HEADERS } },
              );
            }
            const authUrl = await createAuthorizationUrl(userId, scopes, email);
            return new Response(JSON.stringify({ url: authUrl, simulationMode: false }), {
              status: 200,
              headers: { "Content-Type": "application/json", ...CORS_HEADERS },
            });
          } catch (err) {
            return new Response(
              JSON.stringify({
                url: null,
                simulationMode: true,
                error: err instanceof Error ? err.message : String(err),
              }),
              { status: 200, headers: { "Content-Type": "application/json", ...CORS_HEADERS } },
            );
          }
        }

        // Action 2: Extension or client requests connection status
        if (action === "status") {
          try {
            const userId = url.searchParams.get("userId") || "local-user";
            const { getConnectionStatus, isGoogleOAuthConfigured } =
              await import("@/lib/google/oauth.server");
            const status = await getConnectionStatus(userId);
            const configured = isGoogleOAuthConfigured();
            return new Response(
              JSON.stringify({
                ...status,
                configured,
                simulationMode: !configured || !status.connected,
              }),
              {
                status: 200,
                headers: { "Content-Type": "application/json", ...CORS_HEADERS },
              },
            );
          } catch (err) {
            return new Response(
              JSON.stringify({
                connected: false,
                configured: false,
                simulationMode: true,
                error: err instanceof Error ? err.message : String(err),
              }),
              { status: 200, headers: { "Content-Type": "application/json", ...CORS_HEADERS } },
            );
          }
        }

        // Action 3: Extension or client requests disconnect
        if (action === "disconnect") {
          try {
            const userId = url.searchParams.get("userId") || "local-user";
            const { disconnectGoogle } = await import("@/lib/google/oauth.server");
            await disconnectGoogle(userId);
            return new Response(JSON.stringify({ ok: true }), {
              status: 200,
              headers: { "Content-Type": "application/json", ...CORS_HEADERS },
            });
          } catch (err) {
            return new Response(
              JSON.stringify({ error: err instanceof Error ? err.message : String(err) }),
              { status: 500, headers: { "Content-Type": "application/json", ...CORS_HEADERS } },
            );
          }
        }

        // Standard Google OAuth Callback:
        const error = url.searchParams.get("error");
        if (error) return redirectToApp("error", error);

        const code = url.searchParams.get("code");
        const state = url.searchParams.get("state");
        if (!code || !state) return redirectToApp("error", "missing_code_or_state");

        try {
          const { completeAuthorization } = await import("@/lib/google/oauth.server");
          await completeAuthorization(code, state);
          return redirectToApp("connected");
        } catch (cause) {
          const message = cause instanceof Error ? cause.message : "unknown_error";
          return redirectToApp("error", message);
        }
      },
    },
  },
});

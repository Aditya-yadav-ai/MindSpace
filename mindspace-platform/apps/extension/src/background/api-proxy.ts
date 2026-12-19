import { ApiProxyRequestSchema } from "@mindspace/shared";

export const DEFAULT_PROXY_API_BASE = "http://127.0.0.1:3001";

const ALLOWED_PROXY_PATHS = [
  "/health",
  "/v1/captures",
  "/v1/captures/stream",
  "/v1/summarize",
  "/v1/rag/synthesize",
  "/v1/rag/synthesize/stream",
  "/v1/rag/search",
  "/v1/calendar",
  "/v1/agent/plan",
  "/v1/agent/audit",
  "/v1/google/status",
  "/v1/google/oauth/start",
  "/v1/google/gmail/draft",
  "/v1/google/disconnect",
  "/v1/metrics",
];

export interface ApiProxyRequest {
  type?: "MINDSPACE_API_PROXY";
  path: string;
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  headers?: Record<string, string> | undefined;
  body?: string | undefined;
}

export interface ApiProxyResponse {
  ok: boolean;
  status: number;
  headers: Record<string, string>;
  bodyText: string;
  error?: string | undefined;
}

export function resolveSafeBaseUrl(raw?: string): string {
  const candidate = (raw || DEFAULT_PROXY_API_BASE).trim().replace(/\/+$/, "");
  try {
    const parsed = new URL(candidate);
    if (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost")
    ) {
      return candidate;
    }
  } catch {
    /* fallback */
  }
  return DEFAULT_PROXY_API_BASE;
}

export function isAllowedProxyPath(rawPath: string): boolean {
  const pathOnly = rawPath.split("?")[0] || "";
  return ALLOWED_PROXY_PATHS.some(
    (allowed) => pathOnly === allowed || pathOnly.startsWith(`${allowed}/`),
  );
}

/**
 * Executes extension HTTP requests inside the MV3 Service Worker context,
 * bypassing page-level Chrome Private Network Access (PNA) & CORS restrictions.
 */
export async function executeApiProxyRequest(
  request: ApiProxyRequest,
  opts?: {
    baseUrl?: string | undefined;
    fetchImpl?: typeof fetch | undefined;
  },
): Promise<ApiProxyResponse> {
  const validated = ApiProxyRequestSchema.safeParse(request);
  if (!validated.success || !isAllowedProxyPath(validated.data.path)) {
    return {
      ok: false,
      status: 400,
      headers: {},
      bodyText: JSON.stringify({ error: "Disallowed or invalid API proxy request" }),
      error: "Disallowed or invalid API proxy request",
    };
  }

  const baseUrl = resolveSafeBaseUrl(opts?.baseUrl);
  const fetchFn = opts?.fetchImpl ?? fetch;

  try {
    const res = await fetchFn(`${baseUrl}${validated.data.path}`, {
      method: validated.data.method,
      headers: validated.data.headers ?? {},
      ...(validated.data.body !== undefined && validated.data.method !== "GET"
        ? { body: validated.data.body }
        : {}),
    });

    const bodyText = await res.text();
    const outHeaders: Record<string, string> = {};
    const xCache = res.headers.get("X-Cache");
    if (xCache) outHeaders["x-cache"] = xCache;
    const contentType = res.headers.get("Content-Type");
    if (contentType) outHeaders["content-type"] = contentType;
    const rlRem = res.headers.get("X-RateLimit-Remaining");
    if (rlRem) outHeaders["x-ratelimit-remaining"] = rlRem;

    return {
      ok: res.ok,
      status: res.status,
      headers: outHeaders,
      bodyText,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      headers: {},
      bodyText: "",
      error: err instanceof Error ? err.message : "Service worker fetch failed",
    };
  }
}

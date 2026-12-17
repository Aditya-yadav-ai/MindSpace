/**
 * Centralized environment & URL configuration for multi-user deployment readiness.
 * Avoids hardcoded localhost URLs when VITE_API_URL / VITE_APP_URL are provided.
 */

const FALLBACK_API_URL = "http://127.0.0.1:8010";
const FALLBACK_APP_URL = "http://localhost:8080";

function cleanUrl(value: string | undefined | null, fallback: string): string {
  const trimmed = (value || "").trim().replace(/\/+$/, "");
  return trimmed || fallback;
}

function readEnv(key: "VITE_API_URL" | "VITE_APP_URL"): string | undefined {
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    if (metaEnv && metaEnv[key]) return metaEnv[key];
  } catch {
    /* ignore */
  }
  if (typeof process !== "undefined" && process.env) {
    return process.env[key];
  }
  return undefined;
}

/** Synchronous FastAPI base URL (`VITE_API_URL`). */
export function getApiBaseUrl(): string {
  if (typeof window !== "undefined") {
    try {
      const override = window.localStorage.getItem("mindspace.apiBase");
      if (override) return cleanUrl(override, FALLBACK_API_URL);
    } catch {
      /* ignore */
    }
  }
  return cleanUrl(readEnv("VITE_API_URL"), FALLBACK_API_URL);
}

/** Synchronous Web App base URL (`VITE_APP_URL` or active HTTP origin). */
export function getAppBaseUrl(): string {
  const configured = readEnv("VITE_APP_URL");
  if (configured) return cleanUrl(configured, FALLBACK_APP_URL);
  if (typeof window !== "undefined") {
    try {
      const override = window.localStorage.getItem("mindspace.appBase");
      if (override) return cleanUrl(override, FALLBACK_APP_URL);
      if (window.location?.origin && /^https?:\/\//i.test(window.location.origin)) {
        return cleanUrl(window.location.origin, FALLBACK_APP_URL);
      }
    } catch {
      /* ignore */
    }
  }
  return FALLBACK_APP_URL;
}

/** Asynchronous resolver supporting chrome.storage.local overrides in extension context. */
export async function resolveRuntimeUrls(): Promise<{ apiUrl: string; appUrl: string }> {
  const defaults = { apiUrl: getApiBaseUrl(), appUrl: getAppBaseUrl() };
  if (typeof chrome !== "undefined" && chrome.storage?.local?.get) {
    try {
      const stored = await chrome.storage.local.get({
        apiBase: defaults.apiUrl,
        appBase: defaults.appUrl,
      });
      return {
        apiUrl: cleanUrl(String(stored["apiBase"] || ""), defaults.apiUrl),
        appUrl: cleanUrl(String(stored["appBase"] || ""), defaults.appUrl),
      };
    } catch {
      /* ignore */
    }
  }
  return defaults;
}

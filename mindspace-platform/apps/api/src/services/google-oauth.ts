import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import type { GmailDraftResponse, GoogleAuthStatus } from "@mindspace/shared";

import { appendAuditEntry } from "./audit-log.js";
import { extractGmailDraftFields } from "./llm.js";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";
const GMAIL_API_BASE = "https://gmail.googleapis.com/gmail/v1/users/me";

export const GOOGLE_INITIAL_SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/gmail.compose",
  "https://www.googleapis.com/auth/gmail.readonly",
] as const;

export interface StoredGoogleConnection {
  email: string;
  accessToken: string;
  refreshToken?: string | undefined;
  expiresAtMs: number;
  scopes: string[];
}

interface PendingPkceState {
  userId: string;
  codeVerifier: string;
  createdAtMs: number;
}

const inMemoryConnections = new Map<string, StoredGoogleConnection>();
const pendingOAuthStates = new Map<string, PendingPkceState>();

function getTokenStoreFilePath(): string {
  return path.resolve(process.cwd(), ".mindspace-google-tokens.json");
}

function getEncryptionKey(): Buffer {
  const configured = (
    process.env["GOOGLE_TOKEN_ENCRYPTION_KEY"] ||
    process.env["MINDSPACE_TOKEN_SECRET"] ||
    "mindspace-local-dev-google-encryption-key"
  ).trim();
  return crypto.createHash("sha256").update(configured).digest();
}

function encryptJson(payload: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getEncryptionKey(), iv);
  const enc = Buffer.concat([cipher.update(payload, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${enc.toString("base64url")}`;
}

function decryptJson(blob: string): string | null {
  const parts = blob.split(".");
  if (parts.length !== 3) return null;
  try {
    const iv = Buffer.from(parts[0]!, "base64url");
    const tag = Buffer.from(parts[1]!, "base64url");
    const data = Buffer.from(parts[2]!, "base64url");
    const decipher = crypto.createDecipheriv("aes-256-gcm", getEncryptionKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

function persistConnectionsToDisk(): void {
  if (process.env["MINDSPACE_INMEMORY_ONLY"] === "1") return;
  try {
    const obj: Record<string, string> = {};
    for (const [uid, conn] of inMemoryConnections.entries()) {
      obj[uid] = encryptJson(JSON.stringify(conn));
    }
    fs.writeFileSync(getTokenStoreFilePath(), JSON.stringify(obj, null, 2), "utf8");
  } catch {
    /* ignore disk write failure */
  }
}

function loadConnectionFromDisk(userId: string): StoredGoogleConnection | null {
  if (inMemoryConnections.has(userId)) {
    return inMemoryConnections.get(userId) ?? null;
  }
  if (process.env["MINDSPACE_INMEMORY_ONLY"] === "1") return null;
  try {
    const p = getTokenStoreFilePath();
    if (!fs.existsSync(p)) return null;
    const raw = JSON.parse(fs.readFileSync(p, "utf8")) as Record<string, string>;
    const encrypted = raw[userId];
    if (!encrypted) return null;
    const dec = decryptJson(encrypted);
    if (!dec) return null;
    const parsed = JSON.parse(dec) as StoredGoogleConnection;
    inMemoryConnections.set(userId, parsed);
    return parsed;
  } catch {
    return null;
  }
}

function readCleanEnv(name: string): string {
  const val = (process.env[name] || "").trim().replace(/^["']|["']$/g, "");
  if (!val || /PASTE_YOUR|YOUR_.*_KEY|PLACEHOLDER|REPLACE_ME|your_client_/i.test(val)) {
    return "";
  }
  return val;
}

export function getGoogleOAuthConfig(): {
  configured: boolean;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
} {
  const clientId = readCleanEnv("GOOGLE_CLIENT_ID");
  const clientSecret = readCleanEnv("GOOGLE_CLIENT_SECRET");
  const redirectUri =
    readCleanEnv("GOOGLE_REDIRECT_URI") || "http://127.0.0.1:3001/v1/google/oauth/callback";
  return {
    configured: Boolean(clientId && clientSecret),
    clientId,
    clientSecret,
    redirectUri,
  };
}

export function resetInMemoryGoogleStoreForTests(): void {
  inMemoryConnections.clear();
  pendingOAuthStates.clear();
}

export function saveGoogleConnectionForTests(userId: string, conn: StoredGoogleConnection): void {
  inMemoryConnections.set(userId, conn);
}

export function disconnectGoogleAccount(userId: string): void {
  inMemoryConnections.delete(userId);
  persistConnectionsToDisk();
  appendAuditEntry({
    event: "google_disconnected",
    actor: "google-oauth",
    status: "completed",
    detail: `Disconnected Google credentials for user ${userId}`,
  });
}

export function getGoogleAuthStatus(userId: string, apiBaseUrl = "http://127.0.0.1:3001"): GoogleAuthStatus {
  const cfg = getGoogleOAuthConfig();
  const conn = loadConnectionFromDisk(userId);
  const hasGmailCompose = Boolean(
    conn?.scopes.some((s) => s.includes("gmail.compose") || s.includes("mail.google.com")),
  );
  const connected = Boolean(cfg.configured && conn && hasGmailCompose);

  return {
    configured: cfg.configured,
    connected,
    ...(connected && conn?.email ? { email: conn.email } : {}),
    scopes: connected && conn ? conn.scopes : [],
    ...(cfg.configured ? { connectUrl: `${apiBaseUrl}/v1/google/oauth/start` } : {}),
    services: [
      { id: "gmail", name: "Gmail Drafts", connected },
      {
        id: "calendar",
        name: "Google Calendar",
        connected: Boolean(connected && conn?.scopes.some((s) => s.includes("calendar"))),
      },
    ],
  };
}

export function createGoogleAuthorizationUrl(userId: string): {
  ok: true;
  authUrl: string;
} | {
  ok: false;
  error: string;
} {
  const cfg = getGoogleOAuthConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      error:
        "Google OAuth credentials are not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in mindspace-platform/.env.",
    };
  }

  const state = crypto.randomBytes(24).toString("base64url");
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto.createHash("sha256").update(codeVerifier).digest("base64url");

  pendingOAuthStates.set(state, {
    userId,
    codeVerifier,
    createdAtMs: Date.now(),
  });

  const url = new URL(AUTH_URL);
  url.searchParams.set("client_id", cfg.clientId);
  url.searchParams.set("redirect_uri", cfg.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", GOOGLE_INITIAL_SCOPES.join(" "));
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("include_granted_scopes", "true");
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");

  return { ok: true, authUrl: url.toString() };
}

export async function handleGoogleOAuthCallback(params: {
  code: string;
  state: string;
}): Promise<{ ok: true; email: string } | { ok: false; error: string }> {
  const cfg = getGoogleOAuthConfig();
  if (!cfg.configured) {
    return { ok: false, error: "Google OAuth credentials are not configured." };
  }

  const pending = pendingOAuthStates.get(params.state);
  pendingOAuthStates.delete(params.state);
  if (!pending || Date.now() - pending.createdAtMs > 10 * 60_000) {
    return { ok: false, error: "Invalid or expired OAuth state. Please retry Connect Google." };
  }

  const tokenRes = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code: params.code,
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      redirect_uri: cfg.redirectUri,
      grant_type: "authorization_code",
      code_verifier: pending.codeVerifier,
    }).toString(),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text();
    return { ok: false, error: `Google token exchange failed: HTTP ${tokenRes.status} ${errText.slice(0, 140)}` };
  }

  const tokens = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
  };
  if (!tokens.access_token) {
    return { ok: false, error: "Google did not return an access_token." };
  }

  const userRes = await fetch(USERINFO_URL, {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  const profile = userRes.ok
    ? ((await userRes.json()) as { email?: string; email_verified?: boolean })
    : {};
  const email = profile.email || "connected-google-user";

  const conn: StoredGoogleConnection = {
    email,
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiresAtMs: Date.now() + (tokens.expires_in ?? 3600) * 1000,
    scopes: (tokens.scope || GOOGLE_INITIAL_SCOPES.join(" ")).split(/\s+/).filter(Boolean),
  };
  inMemoryConnections.set(pending.userId, conn);
  persistConnectionsToDisk();

  appendAuditEntry({
    event: "google_oauth_connected",
    actor: "google-oauth",
    status: "completed",
    detail: `Connected Google account ${email}`,
  });

  return { ok: true, email };
}

async function getValidAccessToken(userId: string): Promise<string | null> {
  const conn = loadConnectionFromDisk(userId);
  if (!conn) return null;

  if (conn.expiresAtMs > Date.now() + 60_000) {
    return conn.accessToken;
  }

  const cfg = getGoogleOAuthConfig();
  if (!cfg.configured || !conn.refreshToken) {
    return null;
  }

  const refreshRes = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      refresh_token: conn.refreshToken,
      grant_type: "refresh_token",
    }).toString(),
  });
  if (!refreshRes.ok) return null;

  const refreshed = (await refreshRes.json()) as { access_token?: string; expires_in?: number };
  if (!refreshed.access_token) return null;

  conn.accessToken = refreshed.access_token;
  conn.expiresAtMs = Date.now() + (refreshed.expires_in ?? 3600) * 1000;
  inMemoryConnections.set(userId, conn);
  persistConnectionsToDisk();
  return conn.accessToken;
}

export async function createGmailDraft(
  accessToken: string,
  input: { to: string; subject: string; body: string },
  fetchFn: typeof fetch = fetch,
): Promise<{ draftId: string; messageId: string; webUrl: string }> {
  const safeTo = input.to.replace(/[\r\n]/g, "").trim();
  const safeSubject = input.subject.replace(/[\r\n]/g, "").trim() || "MindSpace Draft";
  const mime = [
    ...(safeTo ? [`To: ${safeTo}`] : []),
    `Subject: ${safeSubject}`,
    "Content-Type: text/plain; charset=utf-8",
    "",
    input.body,
  ].join("\r\n");

  const encoded = Buffer.from(mime, "utf8").toString("base64url");
  const res = await fetchFn(`${GMAIL_API_BASE}/drafts`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ message: { raw: encoded } }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gmail API error (${res.status}): ${errText.slice(0, 180)}`);
  }

  const created = (await res.json()) as { id?: string; message?: { id?: string } };
  if (!created.id) {
    throw new Error("Gmail API did not return a valid draft ID.");
  }

  const messageId = created.message?.id || created.id;
  return {
    draftId: created.id,
    messageId,
    webUrl: `https://mail.google.com/mail/u/0/#drafts/${messageId}`,
  };
}

export async function executeUserGmailDraft(params: {
  userId: string;
  to?: string | undefined;
  subject?: string | undefined;
  body?: string | undefined;
  prompt?: string | undefined;
  activePage?:
    | {
        title?: string | undefined;
        text?: string | undefined;
        url?: string | undefined;
      }
    | undefined;
  apiBaseUrl?: string | undefined;
}): Promise<GmailDraftResponse> {
  const apiBase = params.apiBaseUrl ?? "http://127.0.0.1:3001";
  const cfg = getGoogleOAuthConfig();

  if (!cfg.configured) {
    appendAuditEntry({
      event: "gmail_draft_blocked",
      actor: "gmail-agent",
      status: "oauth_not_configured",
      detail: "Gmail draft requested, but GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are missing in .env.",
    });
    return {
      status: "oauth_not_configured",
      message:
        "Connect Google OAuth first: set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in mindspace-platform/.env so MindSpace can save real drafts in your Gmail account.",
    };
  }

  const accessToken = await getValidAccessToken(params.userId);
  if (!accessToken) {
    const start = createGoogleAuthorizationUrl(params.userId);
    const connectUrl = start.ok ? start.authUrl : `${apiBase}/v1/google/oauth/start`;
    appendAuditEntry({
      event: "gmail_draft_blocked",
      actor: "gmail-agent",
      status: "auth_required",
      detail: "Google OAuth account connection required before calling Gmail drafts.create.",
    });
    return {
      status: "auth_required",
      connectUrl,
      message: "Connect your Google Account to save this email directly to Gmail Drafts.",
    };
  }

  const extracted = await extractGmailDraftFields({
    query: params.prompt || `Draft email: ${params.subject || params.activePage?.title || "Update"}`,
    activePage: params.activePage,
  });

  const to = params.to?.trim() || extracted.to;
  const subject = params.subject?.trim() || extracted.subject;
  const body = params.body?.trim() || extracted.body;

  try {
    const created = await createGmailDraft(accessToken, { to, subject, body });
    appendAuditEntry({
      event: "gmail_draft_created",
      actor: "gmail-agent",
      status: "completed",
      detail: `Saved Gmail draft ${created.draftId} (${subject})${to ? ` for ${to}` : ""}`,
    });

    return {
      status: "draft_created",
      draftId: created.draftId,
      messageId: created.messageId,
      webUrl: created.webUrl,
      to,
      subject,
      bodyPreview: body.slice(0, 280),
      message: `Saved email draft in Gmail (Draft ID: ${created.draftId}).`,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "Failed to create Gmail draft";
    appendAuditEntry({
      event: "gmail_draft_failed",
      actor: "gmail-agent",
      status: "failed",
      detail: errMsg,
    });
    return {
      status: "error",
      message: errMsg,
    };
  }
}

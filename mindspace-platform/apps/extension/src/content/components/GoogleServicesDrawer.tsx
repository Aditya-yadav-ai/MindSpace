import { useEffect, useState } from "react";
import { CheckCircle2, ExternalLink, LoaderCircle, LogOut, Mail, ShieldAlert, X } from "lucide-react";

import type { GmailDraftResponse, GoogleAuthStatus } from "@mindspace/shared";

import {
  createGmailDraftViaExtension,
  disconnectGoogleViaExtension,
  getGoogleStatusViaExtension,
  startGoogleOAuthViaExtension,
} from "../../lib/api-client.js";
import { GmailActionCard } from "./GmailActionCard.js";

export function GoogleServicesDrawer({
  pageTitle,
  pageText,
  pageUrl,
  onClose,
}: {
  pageTitle: string;
  pageText: string;
  pageUrl: string;
  onClose: () => void;
}) {
  const [status, setStatus] = useState<GoogleAuthStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [to, setTo] = useState("");
  const [subject, setSubject] = useState(pageTitle ? `Notes: ${pageTitle.slice(0, 90)}` : "MindSpace Draft");
  const [body, setBody] = useState(pageText.slice(0, 500));
  const [submitting, setSubmitting] = useState(false);
  const [draftResult, setDraftResult] = useState<GmailDraftResponse | null>(null);
  const [oauthNotice, setOauthNotice] = useState<string | null>(null);

  async function refreshStatus() {
    setLoading(true);
    const next = await getGoogleStatusViaExtension();
    setStatus(next);
    setLoading(false);
  }

  useEffect(() => {
    void refreshStatus();
  }, []);

  async function handleConnectGoogle() {
    setOauthNotice(null);
    const res = await startGoogleOAuthViaExtension();
    if (res.ok && res.authUrl) {
      window.open(res.authUrl, "_blank", "noopener,noreferrer");
      setOauthNotice("Complete Google Sign-In in the new tab, then click Refresh.");
      return;
    }
    setOauthNotice(
      res.error ||
        "Google OAuth credentials are not configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in mindspace-platform/.env.",
    );
  }

  async function handleCreateDraft() {
    setSubmitting(true);
    const res = await createGmailDraftViaExtension({
      to,
      subject,
      body,
      activeCapture: { title: pageTitle, url: pageUrl, text: pageText },
    });
    setDraftResult(res);
    setSubmitting(false);
  }

  return (
    <div
      data-testid="google-services-drawer"
      className="mindspace-bubble-wrap space-y-3 rounded-xl border border-indigo-400/30 bg-[#111625] p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Mail className="size-4 text-rose-400" />
          <span className="text-[13px] font-semibold text-white">Google Services · Gmail Drafts</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Google Services"
          className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
        >
          <X className="size-3.5" />
        </button>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-[12px] text-slate-400">
          <LoaderCircle className="size-3.5 animate-spin" />
          <span>Checking Google OAuth connection...</span>
        </div>
      ) : status?.connected ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[12px] text-emerald-200">
          <div className="flex min-w-0 items-center gap-2">
            <CheckCircle2 className="size-3.5 shrink-0 text-emerald-400" />
            <span className="truncate">Connected as {status.email || "Google Account"}</span>
          </div>
          <button
            type="button"
            onClick={async () => {
              await disconnectGoogleViaExtension();
              await refreshStatus();
            }}
            className="inline-flex shrink-0 items-center gap-1 rounded border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] text-slate-200 hover:bg-white/10"
          >
            <LogOut className="size-3" />
            <span>Disconnect</span>
          </button>
        </div>
      ) : (
        <div className="space-y-2 rounded-lg border border-amber-400/30 bg-amber-500/10 p-2.5 text-[12px] text-amber-100">
          <div className="flex items-center gap-2 font-medium text-amber-200">
            <ShieldAlert className="size-3.5 shrink-0" />
            <span>
              {status?.configured === false
                ? "Google OAuth Not Configured in .env"
                : "No Google Account Connected"}
            </span>
          </div>
          <p className="text-[11.5px] text-amber-100/85">
            {status?.configured === false
              ? "Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to mindspace-platform/.env and restart API to enable live Gmail drafts."
              : "Connect your Google account with gmail.compose scope to save real drafts directly to Gmail."}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleConnectGoogle()}
              className="inline-flex items-center gap-1 rounded-md bg-amber-400 px-2.5 py-1 text-[11.5px] font-semibold text-slate-950 hover:bg-amber-300"
            >
              <ExternalLink className="size-3" />
              <span>Connect Google Account</span>
            </button>
            <button
              type="button"
              onClick={() => void refreshStatus()}
              className="rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[11px] text-slate-200 hover:bg-white/10"
            >
              Refresh
            </button>
          </div>
          {oauthNotice && <p className="text-[11px] text-amber-200">{oauthNotice}</p>}
        </div>
      )}

      <div className="space-y-2 rounded-lg border border-white/10 bg-[#090d16] p-2.5">
        <input
          type="email"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          placeholder="Recipient email (optional)"
          className="w-full rounded-md border border-white/10 bg-[#111625] px-2.5 py-1.5 text-[12px] text-white placeholder:text-slate-500 focus:outline-none"
        />
        <input
          type="text"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="Email subject"
          className="w-full rounded-md border border-white/10 bg-[#111625] px-2.5 py-1.5 text-[12px] text-white placeholder:text-slate-500 focus:outline-none"
        />
        <textarea
          rows={3}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Email draft body..."
          className="w-full resize-none rounded-md border border-white/10 bg-[#111625] px-2.5 py-1.5 text-[12px] text-white placeholder:text-slate-500 focus:outline-none"
        />
        <button
          type="button"
          disabled={submitting}
          onClick={() => void handleCreateDraft()}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-500 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-indigo-400 disabled:opacity-50"
        >
          {submitting ? <LoaderCircle className="size-3.5 animate-spin" /> : <Mail className="size-3.5" />}
          <span>Save Real Draft in Gmail</span>
        </button>
      </div>

      {draftResult && <GmailActionCard result={draftResult} onOpenGooglePanel={() => {}} />}
    </div>
  );
}

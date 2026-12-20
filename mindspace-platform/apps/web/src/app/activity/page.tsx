"use client";

import { useEffect, useState } from "react";
import {
  Activity,
  CheckCircle2,
  ExternalLink,
  LoaderCircle,
  LogOut,
  Mail,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";

import { WorkspaceShell } from "@/components/layout/WorkspaceShell";
import {
  createGmailDraftWeb,
  disconnectGoogleWeb,
  fetchAgentAuditEntries,
  fetchGoogleAuthStatus,
  startGoogleOAuthWeb,
  type WebAuditEntry,
  type WebGmailDraftResult,
  type WebGoogleAuthStatus,
} from "@/lib/api";

export default function ActivityAndGooglePage() {
  const [googleStatus, setGoogleStatus] = useState<WebGoogleAuthStatus | null>(null);
  const [auditEntries, setAuditEntries] = useState<WebAuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [to, setTo] = useState("");
  const [subject, setSubject] = useState("MindSpace Project Update");
  const [body, setBody] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [draftResult, setDraftResult] = useState<WebGmailDraftResult | null>(null);
  const [oauthMessage, setOauthMessage] = useState<string | null>(null);

  async function refreshAll() {
    setLoading(true);
    const [status, entries] = await Promise.all([
      fetchGoogleAuthStatus(),
      fetchAgentAuditEntries(),
    ]);
    setGoogleStatus(status);
    setAuditEntries(entries);
    setLoading(false);
  }

  useEffect(() => {
    void refreshAll();
  }, []);

  async function handleConnectGoogle() {
    setOauthMessage(null);
    const res = await startGoogleOAuthWeb();
    if (res.ok && res.authUrl) {
      window.open(res.authUrl, "_blank", "noopener,noreferrer");
      setOauthMessage("Finish Google consent in the new tab, then click Refresh.");
      return;
    }
    setOauthMessage(
      res.error ||
        "Configure GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in mindspace-platform/.env first.",
    );
  }

  async function handleCreateDraft(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    const res = await createGmailDraftWeb({ to, subject, body });
    setDraftResult(res);
    setSubmitting(false);
    const nextAudit = await fetchAgentAuditEntries();
    setAuditEntries(nextAudit);
  }

  return (
    <WorkspaceShell subtitle="Google Services & Agent Audit Trail">
      <div className="mx-auto max-w-6xl space-y-6 px-5 py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-[#1C1917]">
              Google Services & Agent Activity
            </h1>
            <p className="mt-1 text-sm text-[#57534E]">
              Connect Google OAuth for live Gmail draft creation and inspect execution audit logs.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void refreshAll()}
            className="inline-flex items-center gap-2 rounded-xl border border-[#E8E4DD] bg-white px-3.5 py-2 text-xs font-medium text-[#1C1917] shadow-xs hover:bg-[#F4F0E8]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh Status</span>
          </button>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <section className="space-y-4 rounded-2xl border border-[#E8E4DD] bg-white p-5 shadow-xs">
            <div className="flex items-center gap-2">
              <Mail className="h-4 w-4 text-rose-600" />
              <h2 className="text-base font-semibold text-[#1C1917]">Gmail Drafts & Google OAuth</h2>
            </div>

            {googleStatus?.connected ? (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  <span>Connected as {googleStatus.email || "Google User"}</span>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await disconnectGoogleWeb();
                    await refreshAll();
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-medium text-emerald-900 hover:bg-emerald-100"
                >
                  <LogOut className="h-3 w-3" />
                  <span>Disconnect</span>
                </button>
              </div>
            ) : (
              <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950">
                <div className="flex items-center gap-2 font-semibold">
                  <ShieldAlert className="h-4 w-4 text-amber-600" />
                  <span>
                    {googleStatus?.configured === false
                      ? "Google OAuth Credentials Missing in .env"
                      : "Google Account Not Connected"}
                  </span>
                </div>
                <p>
                  {googleStatus?.configured === false ? (
                    <>
                      Set <code>GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_SECRET</code> in{" "}
                      <code>mindspace-platform/.env</code> to enable real Gmail draft creation.
                    </>
                  ) : (
                    <>
                      Sign in with Google (<code>gmail.compose</code>) so MindSpace can save drafts
                      directly to Gmail.
                    </>
                  )}
                </p>
                <button
                  type="button"
                  onClick={() => void handleConnectGoogle()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1C1917] px-3 py-1.5 text-xs font-medium text-[#FAF8F5] hover:opacity-90"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Connect Google Account</span>
                </button>
                {oauthMessage && <p className="text-[11px] text-amber-800">{oauthMessage}</p>}
              </div>
            )}

            <form onSubmit={(e) => void handleCreateDraft(e)} className="space-y-3">
              <input
                type="email"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                placeholder="Recipient email (optional)"
                className="w-full rounded-xl border border-[#E8E4DD] bg-[#FAF8F5] px-3 py-2 text-sm text-[#1C1917] outline-none focus:border-[#1C1917]"
              />
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Subject"
                className="w-full rounded-xl border border-[#E8E4DD] bg-[#FAF8F5] px-3 py-2 text-sm text-[#1C1917] outline-none focus:border-[#1C1917]"
              />
              <textarea
                rows={4}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Email body content..."
                className="w-full rounded-xl border border-[#E8E4DD] bg-[#FAF8F5] px-3 py-2 text-sm text-[#1C1917] outline-none focus:border-[#1C1917]"
              />
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 rounded-xl bg-[#1C1917] px-4 py-2 text-xs font-semibold text-[#FAF8F5] hover:opacity-90 disabled:opacity-50"
              >
                {submitting ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5" />}
                <span>Create Gmail Draft</span>
              </button>
            </form>

            {draftResult && (
              <div
                className={`rounded-xl border p-3 text-xs ${
                  draftResult.status === "draft_created"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-950"
                    : "border-amber-200 bg-amber-50 text-amber-950"
                }`}
              >
                <p className="font-semibold">{draftResult.message}</p>
                {draftResult.webUrl && (
                  <a
                    href={draftResult.webUrl}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="mt-2 inline-flex items-center gap-1 font-medium text-emerald-700 underline"
                  >
                    <span>Open Draft in Gmail</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            )}
          </section>

          <section className="space-y-4 rounded-2xl border border-[#E8E4DD] bg-white p-5 shadow-xs">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-indigo-600" />
              <h2 className="text-base font-semibold text-[#1C1917]">
                Agent Activity & Audit Trail (<code>audit_trail.jsonl</code>)
              </h2>
            </div>

            {auditEntries.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[#E8E4DD] p-4 text-xs text-[#78716C]">
                No agent or Gmail execution entries recorded yet.
              </p>
            ) : (
              <ul className="max-h-[460px] space-y-2 overflow-y-auto pr-1">
                {auditEntries.map((entry, idx) => (
                  <li
                    key={`${entry.timestamp}-${idx}`}
                    className="rounded-xl border border-[#E8E4DD] bg-[#FAF8F5] p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-[#1C1917]">{entry.event}</span>
                      <span className="rounded-full border border-[#E8E4DD] bg-white px-2 py-0.5 text-[10px] uppercase text-[#57534E]">
                        {entry.status}
                      </span>
                    </div>
                    <p className="mt-1 text-[#44403C]">{entry.detail}</p>
                    <p className="mt-1 text-[10px] text-[#78716C]">
                      {entry.actor} · {entry.timestamp}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </WorkspaceShell>
  );
}

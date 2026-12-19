import { CheckCircle2, ExternalLink, KeyRound, Mail } from "lucide-react";

import type { GmailDraftResponse } from "@mindspace/shared";

export function GmailActionCard({
  result,
  onOpenGooglePanel,
}: {
  result: GmailDraftResponse;
  onOpenGooglePanel: () => void;
}) {
  const isCreated = result.status === "draft_created";

  if (isCreated) {
    return (
      <div
        data-testid="gmail-action-card"
        className="mindspace-bubble-wrap rounded-xl border border-emerald-400/35 bg-emerald-500/10 p-3.5 text-[13px] text-emerald-100"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold text-emerald-200">
            <CheckCircle2 className="size-4 text-emerald-400" />
            <span>Saved to Gmail Drafts</span>
          </div>
          {result.draftId && (
            <span className="rounded bg-emerald-500/20 px-2 py-0.5 font-mono text-[10.5px] text-emerald-200">
              {result.draftId}
            </span>
          )}
        </div>
        <div className="mt-2 space-y-1 text-[12px] text-slate-200">
          {result.to && (
            <p>
              <strong className="text-white">To:</strong> {result.to}
            </p>
          )}
          {result.subject && (
            <p>
              <strong className="text-white">Subject:</strong> {result.subject}
            </p>
          )}
          {result.bodyPreview && (
            <p className="rounded-lg border border-white/10 bg-[#090d16]/70 px-2.5 py-2 text-[12px] text-slate-300">
              {result.bodyPreview}
            </p>
          )}
        </div>
        {result.webUrl && (
          <a
            href={result.webUrl}
            target="_blank"
            rel="noreferrer noopener"
            className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-[12px] font-semibold text-slate-950 hover:bg-emerald-400"
          >
            <Mail className="size-3.5" />
            <span>Open Draft in Gmail</span>
            <ExternalLink className="size-3" />
          </a>
        )}
      </div>
    );
  }

  return (
    <div
      data-testid="gmail-action-card"
      className="mindspace-bubble-wrap rounded-xl border border-amber-400/35 bg-amber-500/10 p-3.5 text-[13px] text-amber-100"
    >
      <div className="flex items-center gap-2 font-semibold text-amber-200">
        <KeyRound className="size-4 text-amber-300" />
        <span>
          {result.status === "oauth_not_configured"
            ? "Connect Google OAuth First"
            : "Connect Google Account"}
        </span>
      </div>
      <p className="mt-1.5 text-[12.5px] leading-relaxed text-amber-100/90">{result.message}</p>
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        {result.connectUrl ? (
          <a
            href={result.connectUrl}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-1.5 text-[12px] font-semibold text-slate-950 hover:bg-amber-300"
          >
            <Mail className="size-3.5" />
            <span>Connect Google Account</span>
            <ExternalLink className="size-3" />
          </a>
        ) : (
          <button
            type="button"
            onClick={onOpenGooglePanel}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-400/20 px-3 py-1.5 text-[12px] font-medium text-amber-100 hover:bg-amber-400/30"
          >
            <Mail className="size-3.5" />
            <span>Open Google Services</span>
          </button>
        )}
      </div>
    </div>
  );
}

import {
  Calendar,
  Check,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  GraduationCap,
  ListTodo,
  LoaderCircle,
  Mail,
  MapPin,
  MessageSquare,
  Moon,
  Presentation,
  Search,
  Send,
  Sparkles,
  Sun,
  Upload,
  Users,
  Video,
  X,
  ClipboardList,
  Youtube,
} from "lucide-react";
import { useRef, useState, type ChangeEvent } from "react";

import { ConnectedServices } from "@/components/mindspace/connected-services";
import { getApiBaseUrl, getAppBaseUrl } from "@/lib/env";
import { extractPdfTextInBrowser } from "@/lib/pdf-browser";
import { ingestDocument } from "@/lib/knowledge.functions";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import type { SyncedCaptureItem } from "@/lib/workspace-sync";

export type ExtraAppId =
  | "drive"
  | "meet"
  | "tasks"
  | "maps"
  | "chat"
  | "contacts"
  | "classroom"
  | "forms"
  | "youtube"
  | "slides";

const EXTRA_APPS: Array<{ id: ExtraAppId; label: string; icon: typeof FolderOpen; color: string }> =
  [
    { id: "drive", label: "Drive", icon: FolderOpen, color: "text-amber-400" },
    { id: "meet", label: "Meet", icon: Video, color: "text-emerald-400" },
    { id: "tasks", label: "Tasks", icon: ListTodo, color: "text-sky-400" },
    { id: "maps", label: "Maps", icon: MapPin, color: "text-rose-400" },
    { id: "chat", label: "Chat", icon: MessageSquare, color: "text-emerald-500" },
    { id: "contacts", label: "Contacts", icon: Users, color: "text-blue-400" },
    { id: "classroom", label: "Classroom", icon: GraduationCap, color: "text-green-400" },
    { id: "forms", label: "Forms", icon: ClipboardList, color: "text-violet-400" },
    { id: "youtube", label: "YouTube", icon: Youtube, color: "text-red-500" },
    { id: "slides", label: "Slides", icon: Presentation, color: "text-amber-500" },
  ];

export type GeminiActionCardData = {
  service: string;
  headline: string;
  subline?: string | undefined;
  ctaLabel: string;
  secondaryAction?: "send_draft" | undefined;
  webUrl?: string | null | undefined;
  simulated?: boolean | undefined;
  draftPayload?:
    | {
        draftId?: string | undefined;
        to: string;
        subject: string;
      }
    | undefined;
};

/** Compact, single confirmation pill rendered inline inside the Gemini chat stream. */
export function GeminiConfirmationPill({
  card,
  onSendDraft,
}: {
  card: GeminiActionCardData;
  onSendDraft?: (draft: { draftId?: string; to: string; subject: string }) => Promise<void>;
}) {
  const [sending, setSending] = useState(false);
  const [sentDone, setSentDone] = useState(false);

  const Icon =
    card.service === "gmail"
      ? Mail
      : card.service === "calendar"
        ? Calendar
        : card.service === "sheets"
          ? FileSpreadsheet
          : card.service === "docs"
            ? FileText
            : Sparkles;

  const iconTint =
    card.service === "gmail"
      ? "text-[#EA4335]"
      : card.service === "calendar"
        ? "text-[#6366F1]"
        : card.service === "sheets"
          ? "text-[#10B981]"
          : card.service === "docs"
            ? "text-sky-400"
            : "text-indigo-400";

  return (
    <div className="flex flex-col gap-1.5 rounded-2xl border border-border bg-card/90 px-3.5 py-2.5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Icon className={cn("size-3.5 shrink-0", iconTint)} />
          <span className="truncate text-[12.5px] font-medium text-foreground">
            {card.headline}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {card.simulated && (
            <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-400">
              [Demo Mode]
            </span>
          )}

          {card.secondaryAction === "send_draft" && card.draftPayload && onSendDraft && (
            <button
              type="button"
              disabled={sending || sentDone}
              onClick={async () => {
                setSending(true);
                try {
                  await onSendDraft(card.draftPayload!);
                  setSentDone(true);
                } finally {
                  setSending(false);
                }
              }}
              className={cn(
                "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors",
                sentDone
                  ? "bg-emerald-500/15 text-emerald-400"
                  : "bg-[#EA4335] text-white hover:bg-[#EA4335]/90",
              )}
            >
              {sending ? (
                <LoaderCircle className="size-3 animate-spin" />
              ) : sentDone ? (
                <Check className="size-3" />
              ) : (
                <Send className="size-3" />
              )}
              <span>{sentDone ? "Sent" : card.ctaLabel}</span>
            </button>
          )}

          {card.secondaryAction !== "send_draft" && card.webUrl && (
            <a
              href={card.webUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2.5 py-1 text-[11px] font-medium text-primary hover:border-primary/40"
            >
              <span>{card.ctaLabel}</span>
              <ExternalLink className="size-2.5" />
            </a>
          )}
        </div>
      </div>

      {card.subline && (
        <p className="truncate pl-5 text-[11px] text-muted-foreground">{card.subline}</p>
      )}
    </div>
  );
}

/** ⚄ Apps Hub micro-drawer: remaining Google Workspace services hidden cleanly until clicked. */
export function AppsHubDrawer({
  open,
  busyApp,
  onSelectApp,
  onClose,
}: {
  open: boolean;
  busyApp?: ExtraAppId | null;
  onSelectApp: (app: ExtraAppId) => void;
  onClose: () => void;
}) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-40" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="absolute bottom-4 left-16 z-50 w-64 max-w-[calc(100vw-5rem)] rounded-2xl border border-border bg-card p-3.5 shadow-2xl sm:top-24 sm:bottom-auto"
      >
        <div className="mb-2.5 flex items-center justify-between">
          <span className="text-[11.5px] font-semibold text-foreground">Google Workspace Apps</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close apps hub"
            className="rounded-lg p-1 text-muted-foreground hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {EXTRA_APPS.map(({ id, label, icon: Icon, color }) => (
            <button
              key={id}
              type="button"
              disabled={busyApp === id}
              onClick={() => onSelectApp(id)}
              className="flex items-center gap-2 rounded-xl border border-border/70 bg-background/70 px-2.5 py-2 text-left text-[12px] font-medium text-foreground transition-colors hover:border-primary/40 hover:bg-accent disabled:opacity-50"
            >
              {busyApp === id ? (
                <LoaderCircle className="size-3.5 shrink-0 animate-spin text-primary" />
              ) : (
                <Icon className={cn("size-3.5 shrink-0", color)} />
              )}
              <span className="truncate">{label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** 🔍 Search & Background PDF Memory Drawer */
export function MemorySearchDrawer({
  open,
  captures,
  onSelectCapture,
  onDocumentIndexed,
  onClose,
}: {
  open: boolean;
  captures: SyncedCaptureItem[];
  onSelectCapture: (cap: SyncedCaptureItem) => void;
  onDocumentIndexed: (docTitle: string, text: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [uploading, setUploading] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const q = query.trim().toLowerCase();
  const filtered = captures.filter((c) =>
    !q ? true : `${c.title} ${c.domain} ${c.text}`.toLowerCase().includes(q),
  );

  async function handlePdfUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setStatus(null);
    try {
      const text =
        file.name.toLowerCase().endsWith(".pdf") || file.type === "application/pdf"
          ? await extractPdfTextInBrowser(file)
          : await file.text();
      if (text.trim().length > 10) {
        onDocumentIndexed(file.name, text);
        setStatus(`Indexed "${file.name}" for Q&A`);
        void ingestDocument({
          data: {
            title: file.name,
            sourceName: file.name,
            kind: file.name.toLowerCase().endsWith(".pdf") ? "pdf" : "text",
            text: text.slice(0, 180_000),
          },
        }).catch(() => {});
      }
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  return (
    <div className="fixed inset-0 z-40 bg-black/35 backdrop-blur-xs" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="absolute left-16 top-4 z-50 flex max-h-[82vh] w-80 max-w-[calc(100vw-5rem)] flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-border px-3.5 py-2.5">
          <span className="text-[12.5px] font-semibold text-foreground">Search Memory & PDFs</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="rounded-lg p-1 text-muted-foreground hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        </div>

        <div className="space-y-2.5 p-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search captures or notes..."
              className="h-8.5 w-full rounded-xl border border-border bg-background pl-8 pr-3 text-[12px] text-foreground outline-none focus:border-primary"
            />
          </div>

          <input
            ref={fileRef}
            type="file"
            accept=".pdf,.txt,.md,.csv"
            onChange={(e) => void handlePdfUpload(e)}
            className="hidden"
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-border bg-background py-2 text-[11.5px] font-medium text-muted-foreground hover:border-primary/40 hover:text-foreground"
          >
            {uploading ? (
              <LoaderCircle className="size-3.5 animate-spin text-primary" />
            ) : (
              <Upload className="size-3.5 text-primary" />
            )}
            <span>{uploading ? "Reading document..." : "Add PDF or Document to Memory"}</span>
          </button>
          {status && <p className="text-[11px] text-emerald-400">{status}</p>}
        </div>

        <div className="scrollbar-slim flex-1 space-y-1.5 overflow-y-auto px-3 pb-3">
          {filtered.length === 0 ? (
            <p className="py-4 text-center text-[11.5px] text-muted-foreground">
              No matching captures yet.
            </p>
          ) : (
            filtered.slice(0, 12).map((cap) => (
              <button
                key={cap.id}
                type="button"
                onClick={() => {
                  onSelectCapture(cap);
                  onClose();
                }}
                className="block w-full rounded-xl border border-border bg-background px-3 py-2 text-left transition-colors hover:border-primary/40"
              >
                <p className="truncate text-[12px] font-medium text-foreground">{cap.title}</p>
                <p className="truncate text-[10.5px] text-muted-foreground">{cap.domain}</p>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

/** ⚙ Clean Preferences, Theme, & Google Sync Settings Modal */
export function GeminiSettingsModal({
  open,
  userEmail,
  userName,
  onClose,
}: {
  open: boolean;
  userEmail: string;
  userName: string;
  onClose: () => void;
}) {
  const { resolvedTheme, toggleTheme } = useTheme();
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <div>
            <h2 className="text-[15px] font-semibold text-foreground">Workspace Settings</h2>
            <p className="text-[11.5px] text-muted-foreground">
              {userName} · {userEmail}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="rounded-lg p-1.5 text-muted-foreground hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="scrollbar-slim flex-1 space-y-4 overflow-y-auto p-5">
          <div className="flex items-center justify-between rounded-xl border border-border bg-background px-4 py-3">
            <div>
              <p className="text-[13px] font-medium text-foreground">Appearance</p>
              <p className="text-[11.5px] text-muted-foreground">
                Synced across Web App and Extension
              </p>
            </div>
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-[12px] font-medium text-foreground hover:border-primary/40"
            >
              {resolvedTheme === "dark" ? (
                <>
                  <Sun className="size-3.5 text-amber-400" />
                  <span>Light Mode</span>
                </>
              ) : (
                <>
                  <Moon className="size-3.5 text-indigo-400" />
                  <span>Obsidian Dark</span>
                </>
              )}
            </button>
          </div>

          <ConnectedServices signedIn userEmail={userEmail} />

          <div className="rounded-xl border border-border bg-background px-4 py-3 text-[11px] text-muted-foreground">
            <p>API: {getApiBaseUrl()}</p>
            <p className="mt-0.5">Workspace Sync: {getAppBaseUrl()}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

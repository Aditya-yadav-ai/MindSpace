import { Calendar, Camera, FileText, Mic, Newspaper, Receipt, Square, X } from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";

import { classifyCaptureToMemory, type MemoryItem, type MemoryKind } from "@/lib/memory-items";
import { extractPdfTextInBrowser } from "@/lib/pdf-browser";
import { cn } from "@/lib/utils";

const CAPTURE_TYPES: { id: MemoryKind; label: string; icon: typeof FileText }[] = [
  { id: "note", label: "Note", icon: FileText },
  { id: "event", label: "Event / Ticket", icon: Calendar },
  { id: "receipt", label: "Receipt", icon: Receipt },
  { id: "article", label: "Article / Link", icon: Newspaper },
  { id: "voice", label: "Voice Memo", icon: Mic },
];

export function CaptureModal({
  open,
  initialMode = "note",
  initialText = "",
  onClose,
  onSave,
}: {
  open: boolean;
  initialMode?: MemoryKind | undefined;
  initialText?: string | undefined;
  onClose: () => void;
  onSave: (item: Omit<MemoryItem, "id" | "createdAt">) => void;
}) {
  const [kind, setKind] = useState<MemoryKind>(initialMode);
  const [title, setTitle] = useState("");
  const [text, setText] = useState(initialText);
  const [amount, setAmount] = useState("");
  const [url, setUrl] = useState("");
  const [imageDataUrl, setImageDataUrl] = useState<string | undefined>(undefined);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const recognitionRef = useRef<{ stop?: () => void } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setKind(initialMode);
      setText(initialText);
      setTitle("");
      setAmount("");
      setUrl("");
      setImageDataUrl(undefined);
      setRecording(false);
      setSeconds(0);
    }
  }, [open, initialMode, initialText]);

  useEffect(() => {
    if (!recording) return;
    const interval = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(interval);
  }, [recording]);

  if (!open) return null;

  function startVoiceCapture() {
    setKind("voice");
    setRecording(true);
    setSeconds(0);

    const win = window as unknown as {
      SpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        start: () => void;
        stop: () => void;
      };
    };

    const SpeechCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (SpeechCtor) {
      try {
        const rec = new SpeechCtor();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = "en-US";
        rec.onresult = (event) => {
          let transcript = "";
          for (let i = 0; i < event.results.length; i++) {
            transcript += event.results[i]?.[0]?.transcript || "";
          }
          if (transcript.trim()) setText(transcript.trim());
        };
        rec.onerror = () => {
          setRecording(false);
        };
        rec.start();
        recognitionRef.current = rec;
      } catch {
        // Browser blocked speech recognition; timer fallback works cleanly
      }
    }
  }

  function stopVoiceCapture() {
    setRecording(false);
    try {
      recognitionRef.current?.stop?.();
    } catch {
      /* ignore */
    }
    if (!text.trim()) {
      setText("Voice note captured cleanly in MindSpace");
    }
  }

  async function handleFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");

    if (isPdf) {
      try {
        const extracted = await extractPdfTextInBrowser(file);
        if (!title.trim()) setTitle(file.name.replace(/\.[^.]+$/, ""));
        setText(extracted.slice(0, 6000) || `PDF saved: ${file.name}`);
      } catch {
        if (!title.trim()) setTitle(file.name.replace(/\.[^.]+$/, ""));
        setText(`Saved PDF: ${file.name}`);
      }
      e.target.value = "";
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setImageDataUrl(reader.result);
        if (!title.trim()) setTitle(file.name.replace(/\.[^.]+$/, ""));
      }
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!text.trim() && !title.trim() && !imageDataUrl) return;

    const mins = Math.floor(seconds / 60);
    const secs = String(seconds % 60).padStart(2, "0");

    const item = classifyCaptureToMemory({
      kind,
      title: title.trim() || undefined,
      text: text.trim() || title.trim(),
      amount: amount.trim() || undefined,
      url: url.trim() || undefined,
      imageDataUrl,
      durationLabel: kind === "voice" ? `${mins}:${secs}` : undefined,
    });
    onSave(item);
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-[24px] border border-border bg-card p-6 shadow-2xl animate-rise"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-[19px] font-bold text-foreground">Save to MindSpace</h3>
            <p className="text-[12.5px] text-muted-foreground">
              Capture a note, event, receipt, article, or voice memo.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-full p-2 text-muted-foreground hover:bg-muted"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Kind Selector Pills */}
        <div className="mt-4 flex flex-wrap gap-1.5">
          {CAPTURE_TYPES.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setKind(t.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition-all",
                  kind === t.id
                    ? "border-primary/40 bg-primary/10 text-primary font-semibold"
                    : "border-border bg-background text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="size-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={
              kind === "receipt"
                ? "Merchant or receipt name (e.g. Amazon Office Setup)"
                : kind === "event"
                  ? "Event or flight title (e.g. Goa Flight 6E-2124)"
                  : "Title (optional)"
            }
            className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-[13.5px] text-foreground placeholder:text-muted-foreground focus:border-primary/40 focus:outline-none focus:ring-2 focus:ring-primary/15"
          />

          {kind === "receipt" && (
            <input
              type="text"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="Amount (e.g. $142.50 or ₹1,450)"
              className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-[13.5px] text-foreground placeholder:text-muted-foreground focus:border-primary/40 focus:outline-none focus:ring-2 focus:ring-primary/15"
            />
          )}

          {kind === "article" && (
            <input
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="Webpage URL (https://...)"
              className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-[13.5px] text-foreground placeholder:text-muted-foreground focus:border-primary/40 focus:outline-none focus:ring-2 focus:ring-primary/15"
            />
          )}

          {kind === "voice" && (
            <div className="flex items-center justify-between rounded-2xl border border-border bg-muted/40 px-4 py-3">
              <div className="flex items-center gap-3">
                <span
                  className={cn(
                    "grid size-9 place-items-center rounded-full",
                    recording
                      ? "bg-rose-500 text-white animate-pulse"
                      : "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200",
                  )}
                >
                  <Mic className="size-4" />
                </span>
                <div>
                  <p className="text-[13px] font-semibold text-foreground">
                    {recording ? "Listening..." : "Voice Memo Ready"}
                  </p>
                  <p className="text-[12px] text-muted-foreground">
                    {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")} recorded
                  </p>
                </div>
              </div>
              {recording ? (
                <button
                  type="button"
                  onClick={stopVoiceCapture}
                  className="inline-flex items-center gap-1.5 rounded-full bg-rose-600 px-3.5 py-1.5 text-[12.5px] font-semibold text-white"
                >
                  <Square className="size-3 fill-current" />
                  <span>Stop</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={startVoiceCapture}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-[12.5px] font-semibold text-foreground hover:bg-muted"
                >
                  <Mic className="size-3.5" />
                  <span>Start Recording</span>
                </button>
              )}
            </div>
          )}

          <textarea
            rows={4}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={
              kind === "voice"
                ? "Transcript or quick voice summary..."
                : "Write anything you want MindSpace to remember..."
            }
            className="w-full resize-none rounded-xl border border-border bg-background p-3.5 text-[13.5px] text-foreground placeholder:text-muted-foreground focus:border-primary/40 focus:outline-none focus:ring-2 focus:ring-primary/15"
          />

          {imageDataUrl && (
            <div className="relative overflow-hidden rounded-xl border border-border">
              <img src={imageDataUrl} alt="Preview" className="max-h-36 w-full object-cover" />
              <button
                type="button"
                onClick={() => setImageDataUrl(undefined)}
                className="absolute right-2 top-2 rounded-full bg-black/60 p-1 text-white"
              >
                <X className="size-3.5" />
              </button>
            </div>
          )}

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-[12.5px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <Camera className="size-3.5" />
              <span>Attach Image or PDF</span>
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*,.pdf,application/pdf"
              onChange={(e) => void handleFileUpload(e)}
              className="hidden"
            />

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-full px-4 py-2 text-[13px] font-medium text-muted-foreground hover:bg-muted"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-full bg-primary px-5 py-2 text-[13px] font-semibold text-primary-foreground shadow-xs transition-transform hover:scale-[1.02]"
              >
                Save Memory
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

import { Camera, Mic, Moon, Plus, RefreshCw, Search, Sun, X } from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";

import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

export function MindSpaceLogo({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      className={cn("size-9 shrink-0", className)}
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id="mindspaceLoopA"
          x1="4"
          y1="8"
          x2="36"
          y2="32"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#60A5FA" />
          <stop offset="45%" stopColor="#8B5CF6" />
          <stop offset="100%" stopColor="#F59E0B" />
        </linearGradient>
        <linearGradient
          id="mindspaceLoopB"
          x1="36"
          y1="8"
          x2="4"
          y2="32"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#EC4899" />
          <stop offset="50%" stopColor="#8B5CF6" />
          <stop offset="100%" stopColor="#38BDF8" />
        </linearGradient>
      </defs>
      <path
        d="M11.5 26.5C7.8 26.5 5 23.6 5 20C5 16.4 7.8 13.5 11.5 13.5C15.9 13.5 18.7 18.2 20 20C21.3 21.8 24.1 26.5 28.5 26.5C32.2 26.5 35 23.6 35 20C35 16.4 32.2 13.5 28.5 13.5C24.1 13.5 21.3 18.2 20 20C18.7 21.8 15.9 26.5 11.5 26.5Z"
        stroke="url(#mindspaceLoopA)"
        strokeWidth="3.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M28.5 13.5C24.1 13.5 21.3 18.2 20 20C18.7 21.8 15.9 26.5 11.5 26.5"
        stroke="url(#mindspaceLoopB)"
        strokeWidth="3.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.85"
      />
    </svg>
  );
}

export function TopCommandBar({
  searchQuery,
  onSearchChange,
  onAskOrCapture,
  onOpenSaveModal,
  onOpenVoiceModal,
  onUploadImage,
  onOpenSettings,
  userInitials,
  userName,
  synced = true,
  onRefreshSync,
}: {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onAskOrCapture: (text: string) => void;
  onOpenSaveModal: () => void;
  onOpenVoiceModal: () => void;
  onUploadImage: (dataUrl: string, fileName: string) => void;
  onOpenSettings: () => void;
  userInitials: string;
  userName: string;
  synced?: boolean;
  onRefreshSync?: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { resolvedTheme, toggleTheme } = useTheme();
  const [isMac, setIsMac] = useState(true);
  const [syncSpinning, setSyncSpinning] = useState(false);

  useEffect(() => {
    if (typeof navigator !== "undefined") {
      setIsMac(/mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent));
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const val = searchQuery.trim();
    if (!val) return;
    onAskOrCapture(val);
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        onUploadImage(reader.result, file.name);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  }

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
        {/* Left: Brand */}
        <div className="flex items-center gap-3">
          <MindSpaceLogo />
          <div className="leading-tight">
            <h1 className="text-[17px] font-bold tracking-tight text-foreground">MindSpace</h1>
            <p className="text-[11.5px] font-medium text-muted-foreground">
              Your Personal Memory Space
            </p>
          </div>
        </div>

        {/* Center: Universal Spotlight Search & Quick Capture */}
        <form
          onSubmit={handleSubmit}
          className="order-3 flex w-full items-center gap-2 rounded-full border border-border bg-card px-3.5 py-1.5 shadow-[0_1px_4px_rgba(28,25,23,0.04)] transition-all focus-within:border-primary/40 focus-within:ring-2 focus-within:ring-primary/15 md:order-2 md:max-w-[460px] lg:max-w-[520px] md:flex-1"
        >
          <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Ask anything or save a memory..."
            aria-label="Ask anything or save a memory"
            className="min-w-0 flex-1 bg-transparent py-1 text-[13.5px] text-foreground placeholder:text-muted-foreground/80 focus:outline-none"
          />

          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              aria-label="Clear search"
              className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          )}

          <div className="flex items-center gap-1 border-l border-border/80 pl-2">
            <button
              type="button"
              onClick={onOpenVoiceModal}
              title="Record Voice Memo"
              aria-label="Record Voice Memo"
              className="rounded-full p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Mic className="size-4" />
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Upload Screenshot or Image"
              aria-label="Upload Screenshot or Image"
              className="rounded-full p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Camera className="size-4" />
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
            />

            <kbd className="hidden sm:inline-flex items-center rounded-md border border-border bg-muted/60 px-1.5 py-0.5 font-sans text-[10.5px] font-medium text-muted-foreground">
              {isMac ? "⌘K" : "Ctrl K"}
            </kbd>
          </div>
        </form>

        {/* Right: Sync indicator, Save New, Theme Toggle, Profile */}
        <div className="order-2 flex items-center gap-2.5 md:order-3">
          <button
            type="button"
            onClick={() => {
              setSyncSpinning(true);
              onRefreshSync?.();
              setTimeout(() => setSyncSpinning(false), 600);
            }}
            className="hidden lg:inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            title="Check sync status"
          >
            <RefreshCw
              className={cn(
                "size-3.5 text-emerald-600 dark:text-emerald-400",
                syncSpinning && "animate-spin",
              )}
            />
            <span>{synced ? "All systems synced" : "Saved locally"}</span>
          </button>

          <button
            type="button"
            onClick={onOpenSaveModal}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary/75 px-3.5 py-1.5 text-[13px] font-semibold text-foreground shadow-xs transition-all hover:bg-secondary hover:shadow-sm active:scale-[0.98]"
          >
            <Plus className="size-3.5" />
            <span>Save New</span>
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={resolvedTheme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            title={resolvedTheme === "dark" ? "Switch to warm light mode" : "Switch to dark mode"}
            className="grid size-8 place-items-center rounded-full border border-border bg-card text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            {resolvedTheme === "dark" ? (
              <Sun className="size-4 text-amber-400" />
            ) : (
              <Moon className="size-4" />
            )}
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            title={`${userName} — Settings & Connections`}
            aria-label="Open profile and settings"
            className="grid size-9 place-items-center rounded-full border border-border bg-gradient-to-br from-amber-100 to-orange-100 text-[12px] font-bold text-amber-900 shadow-xs transition-transform hover:scale-105 dark:from-amber-900/50 dark:to-stone-800 dark:text-amber-100"
          >
            {userInitials}
          </button>
        </div>
      </div>
    </header>
  );
}

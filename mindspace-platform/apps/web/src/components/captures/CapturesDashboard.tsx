"use client";

import * as React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  CalendarClock,
  Download,
  ExternalLink,
  GitFork,
  Globe,
  MessageSquareQuote,
  ShieldCheck,
  X,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { fetchCaptures, type DataSourceMode } from "@/lib/api";
import type { CaptureRecord } from "@/lib/demo-fallback";
import { buildMarkdownStudyNote, downloadMarkdownFile } from "@/lib/markdown-export";
import { cn, safeExternalHref } from "@/lib/utils";
import { WorkspaceShell } from "@/components/layout/WorkspaceShell";

function isTypingElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select" || target.isContentEditable;
}

export function CapturesDashboard() {
  const [sourceMode, setSourceMode] = React.useState<DataSourceMode>("live");
  const [selectedIndex, setSelectedIndex] = React.useState<number>(0);
  const [openCapture, setOpenCapture] = React.useState<CaptureRecord | null>(null);

  const capturesQuery = useQuery({
    queryKey: ["captures-list"],
    queryFn: async () => {
      const res = await fetchCaptures();
      setSourceMode(res.sourceMode);
      return res.captures;
    },
  });

  const captures = capturesQuery.data ?? [];

  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (openCapture && !document.querySelector('[data-testid="command-palette"]')) {
          e.preventDefault();
          setOpenCapture(null);
        }
        return;
      }

      if (isTypingElement(e.target) || document.querySelector('[role="dialog"]')) return;
      if (captures.length === 0) return;

      if (e.key === "j" || e.key === "J") {
        e.preventDefault();
        setSelectedIndex((prev) => Math.min(captures.length - 1, prev + 1));
      } else if (e.key === "k" || e.key === "K") {
        e.preventDefault();
        setSelectedIndex((prev) => Math.max(0, prev - 1));
      } else if (e.key === "Enter" && !openCapture) {
        const active = captures[selectedIndex];
        if (active) {
          e.preventDefault();
          setOpenCapture(active);
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [captures, selectedIndex, openCapture]);

  return (
    <WorkspaceShell sourceMode={sourceMode} subtitle="Captured Context & Knowledge Workspace">
      <div className="flex flex-col gap-6">
        {/* Quick Entry Cards into Core Views */}
        <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Link href="/chat" className="group">
            <Card className="h-full transition-all group-hover:border-amber-500 group-hover:shadow-sm">
              <CardHeader>
                <div className="flex items-center justify-between">
                  <MessageSquareQuote className="h-5 w-5 text-amber-600" />
                  <ArrowRight className="h-4 w-4 text-[#A8A29E] transition-transform group-hover:translate-x-1" />
                </div>
                <CardTitle className="pt-2">Citation-Backed RAG Chat</CardTitle>
                <CardDescription>
                  Ask questions with inline [1]/[2] citation badges linked to evidence snapshots.
                </CardDescription>
              </CardHeader>
            </Card>
          </Link>

          <Link href="/graph" className="group">
            <Card className="h-full transition-all group-hover:border-indigo-500 group-hover:shadow-sm">
              <CardHeader>
                <div className="flex items-center justify-between">
                  <GitFork className="h-5 w-5 text-indigo-600" />
                  <ArrowRight className="h-4 w-4 text-[#A8A29E] transition-transform group-hover:translate-x-1" />
                </div>
                <CardTitle className="pt-2">Semantic Knowledge Graph</CardTitle>
                <CardDescription>
                  Explore dynamic topic clusters and capture relationships on an interactive canvas.
                </CardDescription>
              </CardHeader>
            </Card>
          </Link>

          <Link href="/calendar" className="group">
            <Card className="h-full transition-all group-hover:border-emerald-600 group-hover:shadow-sm">
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CalendarClock className="h-5 w-5 text-emerald-600" />
                  <ArrowRight className="h-4 w-4 text-[#A8A29E] transition-transform group-hover:translate-x-1" />
                </div>
                <CardTitle className="pt-2">Calendar & Conflict Resolver</CardTitle>
                <CardDescription>
                  Approve extracted reminders, spot overlapping blocks, and auto-resolve free slots.
                </CardDescription>
              </CardHeader>
            </Card>
          </Link>
        </section>

        {/* Keyboard-First Capture Stream */}
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-[#1C1917]">
                Recent Captures ({captures.length})
              </h1>
              <p className="text-xs text-[#78716C]">
                Use <code>J</code> / <code>K</code> to move focus, <code>Enter</code> to inspect,{" "}
                <code>Esc</code> to close.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {captures.map((cap, idx) => {
              const isSelected = idx === selectedIndex;
              return (
                <Card
                  key={cap.id}
                  tabIndex={0}
                  onClick={() => {
                    setSelectedIndex(idx);
                    setOpenCapture(cap);
                  }}
                  className={cn(
                    "cursor-pointer transition-all",
                    isSelected
                      ? "border-amber-600 ring-2 ring-amber-500/25 shadow-sm"
                      : "hover:border-[#D6D0C4]",
                  )}
                >
                  <CardHeader>
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#78716C]">
                        <Globe className="h-3.5 w-3.5" />
                        <span>{cap.domain}</span>
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Badge variant={cap.captureType === "region_snip" ? "indigo" : "default"}>
                          {cap.captureType === "region_snip" ? "Region Snip" : "Full Page"}
                        </Badge>
                        {cap.redactionCount > 0 && (
                          <Badge variant="success">
                            <ShieldCheck className="h-3 w-3" />
                            <span>{cap.redactionCount} PII masked</span>
                          </Badge>
                        )}
                      </div>
                    </div>
                    <CardTitle className="pt-1 text-base">{cap.title}</CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-3">
                    <p className="line-clamp-3 text-xs leading-relaxed text-[#57534E]">
                      {cap.summaryMarkdown || cap.scrubbedText}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {(cap.topics ?? []).map((t) => (
                        <Badge key={t} variant="warning">
                          #{t}
                        </Badge>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </section>
      </div>

      {/* Capture Inspection Modal (Enter to Open / Esc to Close) */}
      {openCapture && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={openCapture.title}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-xs"
          onClick={() => setOpenCapture(null)}
        >
          <Card
            className="max-h-[85vh] w-full max-w-2xl overflow-y-auto shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <CardHeader>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <Badge variant="indigo" className="mb-2">
                    {openCapture.domain}
                  </Badge>
                  <CardTitle className="text-lg">{openCapture.title}</CardTitle>
                  <CardDescription>{openCapture.url}</CardDescription>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Close capture modal"
                  onClick={() => setOpenCapture(null)}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </CardHeader>

            <CardContent className="flex flex-col gap-4">
              {openCapture.screenshotDataUrl && (
                <div className="overflow-hidden rounded-xl border border-[#E8E4DD] bg-[#FAF8F5]">
                  <img
                    src={openCapture.screenshotDataUrl}
                    alt={openCapture.title}
                    className="max-h-64 w-full object-contain"
                  />
                </div>
              )}

              <div>
                <div className="mb-1 text-xs font-semibold text-[#78716C]">Fast-Path Summary</div>
                <p className="text-sm leading-relaxed text-[#1C1917]">
                  {openCapture.summaryMarkdown}
                </p>
              </div>

              <div>
                <div className="mb-1 text-xs font-semibold text-[#78716C]">Scrubbed Excerpt</div>
                <pre className="whitespace-pre-wrap rounded-xl border border-[#E8E4DD] bg-[#FAF8F5] p-3 text-xs text-[#44403C]">
                  {openCapture.scrubbedText}
                </pre>
              </div>

              <div className="flex items-center justify-between pt-2">
                {safeExternalHref(openCapture.url) ? (
                  <a
                    href={safeExternalHref(openCapture.url) || "#"}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 hover:underline"
                  >
                    <span>Visit Source</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                ) : (
                  <span className="text-xs text-[#78716C]">Unsafe URL blocked</span>
                )}
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    data-testid="export-markdown-btn"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      const md = buildMarkdownStudyNote({
                        title: openCapture.title,
                        answer: openCapture.summaryMarkdown || openCapture.scrubbedText,
                        citations: [
                          {
                            title: openCapture.title,
                            url: openCapture.url,
                            domain: openCapture.domain,
                            excerpt: openCapture.scrubbedText,
                          },
                        ],
                      });
                      downloadMarkdownFile(`${openCapture.title}.md`, md);
                    }}
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Export .md</span>
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => setOpenCapture(null)}>
                    Close (Esc)
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </WorkspaceShell>
  );
}

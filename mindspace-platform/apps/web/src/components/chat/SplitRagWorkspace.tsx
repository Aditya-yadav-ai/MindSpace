"use client";

import * as React from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Download, ExternalLink, FileSearch, Globe, Loader2, RotateCcw, Search, Sparkles } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { fetchCaptures, searchRag, type DataSourceMode } from "@/lib/api";
import { parseCitationSegments } from "@/lib/citations";
import type { CaptureRecord, RagCitation } from "@/lib/demo-fallback";
import { buildMarkdownStudyNote, downloadMarkdownFile } from "@/lib/markdown-export";
import { cn, safeExternalHref } from "@/lib/utils";

interface StarterPrompt {
  id: string;
  label: string;
  sourceTitle: string;
  query: string;
}

function buildTailoredStarterPrompts(captures: CaptureRecord[]): StarterPrompt[] {
  const clean = captures.filter((c) => c.title && c.title.trim().length > 0);
  if (clean.length === 0) {
    return [
      {
        id: "starter-1",
        label: "Hybrid Retrieval Ranking",
        sourceTitle: "Saved Engineering Notes",
        query: "How does pgvector hybrid search rank citations?",
      },
      {
        id: "starter-2",
        label: "Semantic Caching & Rate Limits",
        sourceTitle: "API Architecture",
        query: "Explain Redis token bucket and semantic caching",
      },
      {
        id: "starter-3",
        label: "Knowledge Graph Clustering",
        sourceTitle: "Workspace Notes",
        query: "How does React Flow render semantic knowledge nodes?",
      },
    ];
  }

  const first = clean[0]!;
  const second = clean[1] ?? first;
  const third = clean[2] ?? second;

  return [
    {
      id: `starter-${first.id}-1`,
      label: `Summarize ${first.title}`,
      sourceTitle: first.domain || "Saved Capture",
      query: `Summarize key engineering takeaways from ${first.title}`,
    },
    {
      id: `starter-${second.id}-2`,
      label: `Deep dive: ${second.title}`,
      sourceTitle: second.domain || "Saved Capture",
      query: `Explain the architecture and core concepts in ${second.title}`,
    },
    {
      id: `starter-${third.id}-3`,
      label: `Review ${third.title}`,
      sourceTitle: third.domain || "Saved Capture",
      query: `What notable details or takeaways were saved from ${third.title}?`,
    },
  ];
}

export function SplitRagWorkspace({
  initialQuery = "How does pgvector hybrid search rank citations?",
  onSourceModeChange,
}: {
  initialQuery?: string;
  onSourceModeChange?: (mode: DataSourceMode) => void;
}) {
  const [query, setQuery] = React.useState(initialQuery);
  const [hoveredIndex, setHoveredIndex] = React.useState<number | null>(null);
  const [selectedIndex, setSelectedIndex] = React.useState<number | null>(1);
  const [hasActiveResult, setHasActiveResult] = React.useState(true);
  const evidenceRefs = React.useRef<Record<number, HTMLDivElement | null>>({});
  const initialSearchDoneRef = React.useRef(false);

  const capturesQuery = useQuery({
    queryKey: ["starter-captures"],
    queryFn: fetchCaptures,
    staleTime: 60_000,
  });

  const starterPrompts = React.useMemo(
    () => buildTailoredStarterPrompts(capturesQuery.data?.captures ?? []),
    [capturesQuery.data?.captures],
  );

  const ragMutation = useMutation({
    mutationFn: (q: string) => searchRag(q, 6),
    onSuccess: (res) => {
      setHasActiveResult(true);
      onSourceModeChange?.(res.sourceMode);
      setSelectedIndex(res.citations.length > 0 ? 1 : null);
    },
  });

  const citations: RagCitation[] = hasActiveResult ? (ragMutation.data?.citations ?? []) : [];
  const answerText = hasActiveResult ? (ragMutation.data?.answer ?? "") : "";

  const handleExportMarkdown = React.useCallback(() => {
    const md = buildMarkdownStudyNote({
      title: query.trim() || "MindSpace RAG Session",
      answer: answerText,
      citations: citations.map((c) => ({
        title: c.captureTitle,
        url: c.captureUrl,
        domain: c.captureDomain,
        excerpt: c.content,
      })),
    });
    downloadMarkdownFile(`${query.trim() || "mindspace-study-note"}.md`, md);
  }, [query, answerText, citations]);

  React.useEffect(() => {
    const captureId =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("captureId")
        : null;
    if (captureId && capturesQuery.data?.captures && !initialSearchDoneRef.current) {
      const targetCap = capturesQuery.data.captures.find((c) => c.id === captureId);
      if (targetCap) {
        initialSearchDoneRef.current = true;
        const q = `Summarize key concepts and takeaways from ${targetCap.title}`;
        setQuery(q);
        ragMutation.mutate(q);
        return;
      }
    }
    if (!captureId && !initialSearchDoneRef.current) {
      initialSearchDoneRef.current = true;
      ragMutation.mutate(initialQuery);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [capturesQuery.data?.captures]);

  React.useEffect(() => {
    const onExport = () => handleExportMarkdown();
    const onClear = () => handleClear();
    window.addEventListener("mindspace:export-markdown", onExport);
    window.addEventListener("mindspace:clear-chat", onClear);
    return () => {
      window.removeEventListener("mindspace:export-markdown", onExport);
      window.removeEventListener("mindspace:clear-chat", onClear);
    };
  }, [handleExportMarkdown]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim().length < 2) return;
    setHasActiveResult(true);
    ragMutation.mutate(query.trim());
  };

  const handleClear = () => {
    ragMutation.reset();
    setHasActiveResult(false);
    setQuery("");
    setHoveredIndex(null);
    setSelectedIndex(null);
  };

  const focusCitation = (idx: number, shouldScroll: boolean) => {
    setSelectedIndex(idx);
    if (shouldScroll) {
      const target = evidenceRefs.current[idx];
      target?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  const segments = React.useMemo(
    () => parseCitationSegments(answerText, citations.length),
    [answerText, citations.length],
  );

  const activeIndex = hoveredIndex ?? selectedIndex;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Left Pane: Query, Compact Horizontal Source Cards & Synthesized Answer */}
      <Card className="lg:col-span-6 flex flex-col">
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-amber-600" />
                <span>Hybrid RAG Workspace</span>
              </CardTitle>
              <CardDescription>
                Hybrid keyword + semantic retrieval across your saved memory stream.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              {hasActiveResult && ragMutation.data?.mode && (
                <Badge variant="indigo">{ragMutation.data.mode}</Badge>
              )}
              {hasActiveResult && answerText && (
                <Button
                  type="button"
                  data-testid="export-markdown-btn"
                  variant="secondary"
                  size="sm"
                  onClick={handleExportMarkdown}
                  className="h-8 gap-1.5 text-xs"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export .md</span>
                </Button>
              )}
              {hasActiveResult && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleClear}
                  className="h-8 gap-1.5 text-xs text-[#57534E]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Clear</span>
                </Button>
              )}
            </div>
          </div>
        </CardHeader>

        <CardContent className="flex flex-1 flex-col gap-4">
          <form onSubmit={handleSubmit} className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-[#A8A29E]" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Ask anything across your captured pages and snips..."
                className="pl-9"
                aria-label="RAG Search Query"
              />
            </div>
            <Button type="submit" disabled={ragMutation.isPending}>
              {ragMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                "Search"
              )}
            </Button>
          </form>

          {/* Compact Horizontal Source Cards above Synthesized Answer */}
          {citations.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-[#78716C]">Sources</div>
              <div
                data-testid="rag-source-strip"
                className="flex gap-2 overflow-x-auto pb-1"
              >
                {citations.map((cit, idx) => {
                  const citNumber = idx + 1;
                  const highlighted = activeIndex === citNumber;
                  const relevancePct = Math.min(99, Math.max(40, Math.round(cit.rrfScore * 1000)));
                  return (
                    <button
                      key={`strip-${cit.chunkId}`}
                      type="button"
                      onMouseEnter={() => setHoveredIndex(citNumber)}
                      onMouseLeave={() => setHoveredIndex(null)}
                      onClick={() => focusCitation(citNumber, true)}
                      className={cn(
                        "flex min-w-[180px] max-w-[220px] shrink-0 flex-col gap-1 rounded-xl border p-2.5 text-left transition-all cursor-pointer",
                        highlighted
                          ? "border-amber-500 bg-amber-50 shadow-xs"
                          : "border-[#E8E4DD] bg-white hover:border-[#D6D0C4]",
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] text-[#78716C] truncate">
                          <Globe className="h-3 w-3 shrink-0" />
                          <span className="truncate">{cit.captureDomain}</span>
                        </span>
                        <span className="rounded bg-[#F2EFE9] px-1.5 py-0.5 text-[10px] font-semibold text-[#1C1917]">
                          {relevancePct}% match
                        </span>
                      </div>
                      <div className="truncate text-xs font-semibold text-[#1C1917]">
                        [{citNumber}] {cit.captureTitle}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Synthesized Answer or Empty-State Tailored Starter Prompt Cards */}
          <div className="flex-1 rounded-2xl border border-[#E8E4DD] bg-[#FAF8F5] p-5">
            {ragMutation.isPending ? (
              <div className="flex items-center gap-2 py-8 text-sm text-[#78716C]">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Retrieving answers from your saved memories...</span>
              </div>
            ) : hasActiveResult && segments.length > 0 ? (
              <>
                <div className="mb-3 flex items-center justify-between text-xs font-medium text-[#78716C]">
                  <span>Synthesized Answer</span>
                  <span>Hover or click any [n] badge to inspect source</span>
                </div>
                <div className="whitespace-pre-wrap text-sm leading-relaxed text-[#1C1917]">
                  {segments.map((seg, i) => {
                    if (seg.kind === "text") {
                      return <span key={i}>{seg.value}</span>;
                    }
                    const isHighlighted = activeIndex === seg.index;
                    return (
                      <button
                        key={i}
                        type="button"
                        disabled={!seg.valid}
                        onMouseEnter={() => seg.valid && setHoveredIndex(seg.index)}
                        onMouseLeave={() => setHoveredIndex(null)}
                        onClick={() => seg.valid && focusCitation(seg.index, true)}
                        className={cn(
                          "mx-0.5 inline-flex items-center rounded-md px-1.5 py-0.5 text-xs font-semibold transition-all cursor-pointer",
                          seg.valid
                            ? isHighlighted
                              ? "bg-amber-600 text-white shadow-xs scale-105"
                              : "bg-amber-100 text-amber-900 hover:bg-amber-200"
                            : "bg-stone-200 text-stone-500 cursor-not-allowed",
                        )}
                        aria-label={`Jump to citation ${seg.index}`}
                      >
                        [{seg.index}]
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="space-y-3">
                <div>
                  <div className="text-xs font-semibold text-[#1C1917]">
                    Start from your saved memories
                  </div>
                  <p className="text-xs text-[#78716C]">
                    Pick a suggested question tailored to your recent Neon captures:
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  {starterPrompts.map((item) => (
                    <button
                      key={item.id}
                      data-testid="starter-prompt-card"
                      type="button"
                      onClick={() => {
                        setQuery(item.query);
                        setHasActiveResult(true);
                        ragMutation.mutate(item.query);
                      }}
                      className="flex flex-col justify-between gap-2 rounded-xl border border-[#E8E4DD] bg-white p-3 text-left transition-all hover:border-amber-500 hover:shadow-xs cursor-pointer"
                    >
                      <span className="line-clamp-2 text-xs font-semibold text-[#1C1917]">
                        {item.label}
                      </span>
                      <span className="truncate text-[11px] text-[#78716C]">{item.sourceTitle}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Right Pane: Highlighted Evidence Cards + Screenshot/Snip Previews */}
      <Card className="lg:col-span-6 flex flex-col">
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <FileSearch className="h-4 w-4 text-emerald-700" />
                <span>Source Evidence & Screenshots</span>
              </CardTitle>
              <CardDescription>
                {citations.length} matched capture chunk{citations.length === 1 ? "" : "s"}
              </CardDescription>
            </div>
            {activeIndex != null && (
              <Badge variant="warning">Focused Citation [{activeIndex}]</Badge>
            )}
          </div>
        </CardHeader>

        <CardContent className="flex max-h-[640px] flex-col gap-3 overflow-y-auto pr-2">
          {citations.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#E8E4DD] p-8 text-center text-sm text-[#78716C]">
              Ask a question or pick a starter card to inspect matched sources.
            </div>
          ) : (
            citations.map((cit, idx) => {
              const citNumber = idx + 1;
              const highlighted = activeIndex === citNumber;
              return (
                <div
                  key={cit.chunkId}
                  ref={(el) => {
                    evidenceRefs.current[citNumber] = el;
                  }}
                  onMouseEnter={() => setHoveredIndex(citNumber)}
                  onMouseLeave={() => setHoveredIndex(null)}
                  onClick={() => focusCitation(citNumber, false)}
                  className={cn(
                    "rounded-2xl border p-4 transition-all cursor-pointer",
                    highlighted
                      ? "border-amber-500 bg-amber-50/70 ring-2 ring-amber-400/30 shadow-sm"
                      : "border-[#E8E4DD] bg-white hover:border-[#D6D0C4]",
                  )}
                >
                  <div className="mb-2 flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          "inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1.5 text-xs font-bold",
                          highlighted
                            ? "bg-amber-600 text-white"
                            : "bg-[#F2EFE9] text-[#1C1917]",
                        )}
                      >
                        [{citNumber}]
                      </span>
                      <div>
                        <div className="text-sm font-semibold text-[#1C1917]">
                          {cit.captureTitle}
                        </div>
                        <div className="text-xs text-[#78716C]">{cit.captureDomain}</div>
                      </div>
                    </div>

                    {safeExternalHref(cit.captureUrl) && (
                      <a
                        href={safeExternalHref(cit.captureUrl) || "#"}
                        target="_blank"
                        rel="noreferrer noopener"
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E8E4DD] px-2 py-1 text-[11px] font-medium text-[#57534E] hover:bg-[#FAF8F5]"
                      >
                        <span>Open</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>

                  <p className="mb-3 text-xs leading-relaxed text-[#44403C]">{cit.content}</p>

                  {cit.screenshotDataUrl && (
                    <div className="mb-3 overflow-hidden rounded-xl border border-[#E8E4DD] bg-[#FAF8F5]">
                      <img
                        src={cit.screenshotDataUrl}
                        alt={`Captured visual preview for ${cit.captureTitle}`}
                        className="h-36 w-full object-cover object-top"
                      />
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#78716C]">
                    <Badge variant="default">BM25 {cit.bm25Score.toFixed(2)}</Badge>
                    <Badge variant="default">Cosine {cit.vectorScore.toFixed(2)}</Badge>
                    <Badge variant="indigo">RRF {cit.rrfScore.toFixed(3)}</Badge>
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>
    </div>
  );
}

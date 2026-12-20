import { BookmarkCheck, BookmarkPlus, Check, ChevronDown, Copy, Play } from "lucide-react";
import { useState, type ReactNode } from "react";

import { splitTextByTimestamps } from "../timestamp-parser.js";

function renderTextWithTimestamps(
  text: string,
  onSeekVideo?: (seconds: number) => void,
): ReactNode[] {
  return splitTextByTimestamps(text).map((seg, idx) =>
    seg.kind === "timestamp" ? (
      <button
        key={`ts-${idx}-${seg.seconds}`}
        type="button"
        data-testid="timestamp-chip"
        data-seconds={seg.seconds}
        onClick={() => onSeekVideo?.(seg.seconds)}
        title={`Jump video to ${seg.label}`}
        className="mx-0.5 inline-flex items-center gap-1 rounded-md border border-indigo-400/40 bg-indigo-500/20 px-1.5 py-0.5 text-[12px] font-semibold text-indigo-200 transition-colors hover:bg-indigo-500/35 hover:text-white"
      >
        <Play className="size-2.5 fill-current" />
        <span>{seg.label}</span>
      </button>
    ) : (
      <span key={`txt-${idx}`}>{seg.value}</span>
    ),
  );
}

function renderInlineTokens(text: string, onSeekVideo?: (seconds: number) => void) {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g);
  return tokens.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-white">
          {renderTextWithTimestamps(part.slice(2, -2), onSeekVideo)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[12px] text-indigo-200"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    const linkMatch = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(part);
    if (linkMatch) {
      return (
        <a
          key={idx}
          href={linkMatch[2]}
          target="_blank"
          rel="noreferrer noopener"
          className="font-medium text-indigo-300 underline decoration-indigo-400/50 underline-offset-2 hover:text-indigo-200"
        >
          {linkMatch[1]}
        </a>
      );
    }
    return <span key={idx}>{renderTextWithTimestamps(part, onSeekVideo)}</span>;
  });
}

function renderInlineRichText(text: string, onSeekVideo?: (seconds: number) => void) {
  return renderInlineTokens(text, onSeekVideo);
}

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function isMarkdownTableSeparator(line: string): boolean {
  return /^\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?$/.test(line.trim());
}

function renderMarkdownLines(markdown: string, onSeekVideo?: (seconds: number) => void) {
  const rawLines = markdown
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !/^[=_\-*~─═]{4,}$/.test(l));

  if (rawLines.length === 0) {
    return <p className="text-[15px] text-slate-300">Ready when you are.</p>;
  }

  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < rawLines.length) {
    const line = rawLines[i]!;
    // Detect Markdown comparison tables (`| col | col |` followed by `| --- | --- |`)
    if (
      line.includes("|") &&
      i + 1 < rawLines.length &&
      isMarkdownTableSeparator(rawLines[i + 1]!)
    ) {
      const headers = parseTableRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < rawLines.length && rawLines[i]!.includes("|")) {
        rows.push(parseTableRow(rawLines[i]!));
        i += 1;
      }
      blocks.push(
        <div key={`tbl-${i}`} className="overflow-x-auto rounded-lg border border-white/10 bg-[#090d16]/70">
          <table className="w-full border-collapse text-left text-[12.5px]">
            <thead>
              <tr className="border-b border-white/10 bg-white/5 text-indigo-200">
                {headers.map((h, hIdx) => (
                  <th key={hIdx} className="px-2.5 py-1.5 font-semibold">
                    {renderInlineRichText(h, onSeekVideo)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rIdx) => (
                <tr key={rIdx} className="border-b border-white/5 last:border-0">
                  {headers.map((_, cIdx) => (
                    <td key={cIdx} className="px-2.5 py-1.5 text-slate-200">
                      {renderInlineRichText(row[cIdx] ?? "", onSeekVideo)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    if (line.startsWith("### ") || line.startsWith("## ") || line.startsWith("# ")) {
      blocks.push(
        <div key={i} className="text-[15px] font-semibold text-indigo-300">
          {renderInlineRichText(line.replace(/^#{1,3}\s+/, ""), onSeekVideo)}
        </div>,
      );
    } else if (/^[-*•]\s+/.test(line)) {
      blocks.push(
        <div key={i} className="flex items-start gap-2.5 pl-0.5">
          <span className="mt-2 size-1.5 shrink-0 rounded-full bg-indigo-400" />
          <span className="mindspace-bubble-wrap flex-1">
            {renderInlineRichText(line.replace(/^[-*•]\s+/, ""), onSeekVideo)}
          </span>
        </div>,
      );
    } else {
      blocks.push(
        <p key={i} className="mindspace-bubble-wrap">
          {renderInlineRichText(line, onSeekVideo)}
        </p>,
      );
    }
    i += 1;
  }

  return (
    <div className="mindspace-bubble-wrap space-y-2.5 text-[15px] leading-relaxed text-slate-100">
      {blocks}
    </div>
  );
}

export function renderCleanMarkdown(
  markdown: string,
  onSeekVideo?: (seconds: number) => void,
) {
  const answerMarker = /\n+\s*(?:#{1,3}\s*Answer Key|\*\*Show Answers\*\*)\s*\n+/i;
  const match = answerMarker.exec(markdown);
  if (!match) {
    return renderMarkdownLines(markdown, onSeekVideo);
  }

  const mainSection = markdown.slice(0, match.index).trim();
  const answersSection = markdown.slice(match.index + match[0].length).trim();

  return (
    <div className="space-y-3">
      {renderMarkdownLines(mainSection, onSeekVideo)}
      {answersSection && (
        <details className="rounded-xl border border-indigo-400/25 bg-[#090d16]/70 px-3 py-2">
          <summary className="flex cursor-pointer list-none items-center justify-between text-[13.5px] font-semibold text-indigo-300 select-none">
            <span>Answer Key</span>
            <ChevronDown className="size-4 text-indigo-300" />
          </summary>
          <div className="mt-2.5 border-t border-white/10 pt-2.5">
            {renderMarkdownLines(answersSection, onSeekVideo)}
          </div>
        </details>
      )}
    </div>
  );
}

export function AssistantMessageCard({
  content,
  topics,
  saved,
  onSaveNote,
  onSeekVideo,
}: {
  content: string;
  topics?: string[] | undefined;
  saved?: boolean | undefined;
  onSaveNote: (content: string) => Promise<void> | void;
  onSeekVideo?: ((seconds: number) => void) | undefined;
}) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard may be blocked in headless */
    }
  }

  return (
    <div className="group mindspace-bubble-wrap rounded-xl border border-white/10 bg-[#111625] p-4 transition-colors hover:border-white/20">
      {renderCleanMarkdown(content, onSeekVideo)}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2.5">
        <div className="flex flex-wrap gap-1.5">
          {(topics ?? []).map((tag) => (
            <span
              key={tag}
              className="rounded-full bg-white/5 px-2 py-0.5 text-[11px] font-medium text-slate-300"
            >
              #{tag}
            </span>
          ))}
        </div>

        <div className="flex items-center gap-1 opacity-85 transition-opacity group-hover:opacity-100">
          <button
            type="button"
            onClick={() => void handleCopy()}
            aria-label="Copy"
            title="Copy response"
            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:bg-white/10 hover:text-white"
          >
            {copied ? <Check className="size-3 text-emerald-400" /> : <Copy className="size-3" />}
            <span>{copied ? "Copied" : "Copy"}</span>
          </button>

          <button
            type="button"
            onClick={() => void onSaveNote(content)}
            aria-label="Save Note"
            title="Save to Memory"
            className={
              saved
                ? "inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-emerald-300"
                : "inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:border-indigo-400/40 hover:bg-indigo-500/15 hover:text-white"
            }
          >
            {saved ? (
              <BookmarkCheck className="size-3 text-emerald-400" />
            ) : (
              <BookmarkPlus className="size-3" />
            )}
            <span>{saved ? "Saved" : "Save Note"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

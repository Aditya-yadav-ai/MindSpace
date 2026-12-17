import { Readability } from "@mozilla/readability";

import type { CaptureKind, CapturePayload } from "@mindspace/shared";

import { scrubClientPii } from "../lib/pii-scrubber.js";

const BLOCK_TAGS = new Set([
  "ADDRESS",
  "ARTICLE",
  "ASIDE",
  "BLOCKQUOTE",
  "DD",
  "DIV",
  "DL",
  "DT",
  "FIGCAPTION",
  "FIGURE",
  "FOOTER",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "HEADER",
  "HR",
  "LI",
  "MAIN",
  "OL",
  "P",
  "PRE",
  "SECTION",
  "TABLE",
  "TD",
  "TH",
  "TR",
  "UL",
]);

const CLUTTER_SELECTOR =
  'nav, aside, header, footer, script, style, noscript, svg, template, [role="navigation"], [role="banner"], [role="complementary"], [aria-hidden="true"], #mindspace-shadow-host';

export const MAX_EXTRACTED_CHARS = 12_000;

/** Removes ASCII dividers, noisy log prefixes, and YouTube player chrome while keeping paragraph breaks. */
export function cleanCapturedText(raw: string): string {
  const cleaned = raw
    .replace(/[=_\-*~─═|]{4,}/g, " ")
    .replace(/(?:^|\n)\s*\[\d{1,3}\]\s*(?:MATCH|MISS|DEBUG|INFO|PASS|FAIL)\b[:\s-]*/gi, "\n")
    .replace(/(?:^|\s)GT\s*:\s*/gi, " ")
    .replace(/\bTap to unmute(?:\s*\d*x)?\b/gi, " ")
    .replace(/\bInfoShopping\b/gi, " ")
    .replace(/\bIf playback doesn't begin shortly(?:,\s*try restarting your device)?\.?/gi, " ")
    .replace(/\bYou're signed out\b[^.\n]*\.?/gi, " ")
    .replace(/\bVideos you watch may be added to the TV's watch history[^.\n]*\.?/gi, " ")
    .replace(/[ \t\r]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return cleaned.length > MAX_EXTRACTED_CHARS ? cleaned.slice(0, MAX_EXTRACTED_CHARS).trim() : cleaned;
}

function formatSecondsTimestamp(secondsRaw: number): string {
  const totalSec = Math.max(0, Math.floor(secondsRaw));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function normalizeTimestampLabel(raw: string): string | null {
  const cleaned = raw.trim();
  const match = /^(\d{1,2}:)?\d{1,2}:\d{2}$/.exec(cleaned);
  if (!match) return null;
  if (cleaned.split(":").length === 2) {
    const [m = "0", s = "0"] = cleaned.split(":");
    return `${m.padStart(2, "0")}:${s.padStart(2, "0")}`;
  }
  return cleaned;
}

/** Extracts structured YouTube metadata (title, channel, description, timestamped transcript) without player chrome. */
export function extractYouTubeContext(doc: Document): { title: string; text: string } | null {
  const host = doc.location?.hostname?.toLowerCase() || "";
  if (!host.includes("youtube.com") && !host.includes("youtu.be")) {
    return null;
  }

  const pickText = (selectors: string[]): string => {
    for (const sel of selectors) {
      const el = doc.querySelector(sel);
      const t = el?.textContent?.trim();
      if (t) return cleanCapturedText(t);
    }
    return "";
  };

  const videoTitle =
    pickText(["ytd-watch-metadata h1 yt-formatted-string", "#title h1", "meta[name='title']"]) ||
    doc.title.replace(/\s*-\s*YouTube$/i, "").trim();
  const channel = pickText(["#owner ytd-channel-name yt-formatted-string", "#channel-name a"]);
  const description = pickText([
    "#description-inline-expander #snippet-text",
    "ytd-text-inline-expander",
    "#description",
  ]);

  const transcriptLines: string[] = [];

  // 1. Primary: Structured transcript drawer segments (`ytd-transcript-segment-renderer`)
  const rendererNodes = Array.from(doc.querySelectorAll("ytd-transcript-segment-renderer"));
  for (const seg of rendererNodes) {
    const tsEl = seg.querySelector?.(".segment-timestamp");
    const txtEl = seg.querySelector?.(".segment-text");
    const rawTs = tsEl?.textContent?.trim() || "";
    const ts = normalizeTimestampLabel(rawTs);
    const body = cleanCapturedText(txtEl?.textContent || seg.textContent || "").replace(
      /^(?:\d{1,2}:)?\d{1,2}:\d{2}\s*/,
      "",
    );
    if (!body) continue;
    transcriptLines.push(ts ? `[${ts}] ${body}` : body);
  }

  // 2. Fallback: Live visible captions when transcript drawer is closed
  if (transcriptLines.length === 0) {
    const liveNodes = Array.from(doc.querySelectorAll(".ytp-caption-segment"));
    for (const node of liveNodes) {
      const line = cleanCapturedText(node.textContent || "");
      if (line) transcriptLines.push(line);
    }
  }

  // 3. Fallback: Embedded ytInitialPlayerResponse caption metadata / inline events if present in scripts
  if (transcriptLines.length === 0) {
    const scripts = Array.from(doc.querySelectorAll("script"));
    for (const sc of scripts) {
      const raw = sc.textContent || "";
      if (!raw.includes("captionTracks") && !raw.includes("wireMagic")) continue;
      const trackMatch = /"captionTracks"\s*:\s*(\[[\s\S]*?\])/.exec(raw);
      if (trackMatch?.[1]) {
        try {
          const parsed = JSON.parse(trackMatch[1]) as Array<{
            languageCode?: string;
            name?: { simpleText?: string };
          }>;
          if (Array.isArray(parsed) && parsed.length > 0) {
            const langs = parsed
              .map((t) => t.name?.simpleText || t.languageCode)
              .filter(Boolean)
              .slice(0, 3)
              .join(", ");
            if (langs) transcriptLines.push(`Available Caption Tracks: ${langs}`);
          }
        } catch {
          /* skip malformed script JSON */
        }
      }
      const eventMatches = raw.matchAll(/"tStartMs"\s*:\s*(\d+)[^}]*"utf8"\s*:\s*"([^"]+)"/g);
      for (const m of eventMatches) {
        const ms = Number(m[1] || 0);
        const snippet = cleanCapturedText(m[2] || "");
        if (snippet) {
          transcriptLines.push(`[${formatSecondsTimestamp(ms / 1000)}] ${snippet}`);
        }
        if (transcriptLines.length >= 250) break;
      }
      if (transcriptLines.length > 0) break;
    }
  }

  const transcriptBlock = transcriptLines.join("\n").slice(0, 12_000);

  const sections = [
    videoTitle ? `Video Title: ${videoTitle}` : "",
    channel ? `Channel: ${channel}` : "",
    description ? `Description:\n${description}` : "",
    transcriptBlock ? `Transcript / Captions:\n${transcriptBlock}` : "",
  ].filter(Boolean);

  if (sections.length === 0) return null;
  return {
    title: videoTitle || "YouTube Video",
    text: cleanCapturedText(sections.join("\n\n")),
  };
}

/**
 * Extracts text from a cloned DOM node with explicit block boundaries (`\n\n`) so SPA
 * components (e.g. `<span>Gemini</span><h1>Hydrogen</h1>`) never merge into `GeminiHydrogen`.
 */
export function extractReadableBlocks(root: ParentNode): string {
  const parts: string[] = [];

  function walk(node: Node) {
    if (node.nodeType === 3) {
      const txt = (node.textContent || "").replace(/\s+/g, " ");
      if (txt.trim()) {
        parts.push(txt.trim(), " ");
      }
      return;
    }

    if (node.nodeType !== 1) return;
    const el = node as Element;
    if (el.matches?.(CLUTTER_SELECTOR)) return;

    const isBlock = BLOCK_TAGS.has(el.tagName);
    if (isBlock) parts.push("\n\n");

    for (const child of Array.from(el.childNodes)) {
      walk(child);
    }

    if (isBlock) parts.push("\n\n");
  }

  walk(root);
  return cleanCapturedText(parts.join(""));
}

function stripClutterFromDocument(doc: Document): void {
  for (const el of Array.from(doc.querySelectorAll(CLUTTER_SELECTOR))) {
    el.remove();
  }
}

export function extractSanitizedPageCapture(params: {
  captureType: CaptureKind;
  screenshotDataUrl?: string | undefined;
  regionClipMeta?: CapturePayload["regionClipMeta"];
  selectionOverride?: string | undefined;
  docOverride?: Document | undefined;
  urlOverride?: string | undefined;
}): CapturePayload {
  const doc = params.docOverride ?? document;
  const url = params.urlOverride ?? (typeof window !== "undefined" ? window.location.href : "https://example.com");
  let domain = "web";
  try {
    domain = new URL(url).hostname.replace(/^www\./, "") || "web";
  } catch {
    /* keep default */
  }
  let title = doc.title || domain;
  let rawText = "";

  if (params.selectionOverride?.trim()) {
    rawText = cleanCapturedText(params.selectionOverride);
  } else {
    const ytContext = extractYouTubeContext(doc);
    if (ytContext) {
      title = ytContext.title;
      rawText = ytContext.text;
    }

    if (!rawText) {
      try {
      const cloned = typeof doc.cloneNode === "function" ? (doc.cloneNode(true) as Document) : doc;
      if (typeof cloned.querySelectorAll === "function") {
        stripClutterFromDocument(cloned);
      }

      if (typeof doc.createElement === "function") {
        const readabilityDoc = typeof cloned.cloneNode === "function" ? (cloned.cloneNode(true) as Document) : cloned;
        const article = new Readability(readabilityDoc).parse();
        if (article?.content) {
          const container = cloned.createElement("div");
          container.innerHTML = article.content;
          rawText = extractReadableBlocks(container);
          title = article.title || title;
        } else if (article?.textContent?.trim()) {
          title = article.title || title;
          rawText = cleanCapturedText(article.textContent);
        }
      }
    } catch {
      /* fallback to semantic container */
    }

    if (!rawText) {
      const targetRoot =
        (doc.querySelector?.("article") as HTMLElement | null) ||
        (doc.querySelector?.("main") as HTMLElement | null) ||
        doc.body;
      if (targetRoot) {
        if (typeof targetRoot.cloneNode === "function") {
          const clonedRoot = targetRoot.cloneNode(true) as HTMLElement;
          for (const el of Array.from(clonedRoot.querySelectorAll?.(CLUTTER_SELECTOR) ?? [])) {
            el.remove();
          }
          rawText = extractReadableBlocks(clonedRoot);
        } else {
          rawText = extractReadableBlocks(targetRoot);
        }
      }
    }
    }
  }

  if (!rawText) {
    rawText = `${title} (${url})`;
  }

  const scrubbed = scrubClientPii(cleanCapturedText(rawText).slice(0, MAX_EXTRACTED_CHARS));
  const idempotencyKey =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `ms-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  return {
    idempotencyKey,
    url,
    domain,
    title: title.slice(0, 260),
    captureType: params.captureType,
    scrubbedText: scrubbed.scrubbedText,
    redactionCount: scrubbed.redactionCount,
    screenshotDataUrl: params.screenshotDataUrl,
    regionClipMeta: params.regionClipMeta,
  };
}

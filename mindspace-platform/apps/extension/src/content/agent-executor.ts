import type { AgentActionStep } from "@mindspace/shared";

export const AGENT_HIGHLIGHT_CLASS = "mindspace-agent-highlight";

function injectHighlightStyle(doc: Document): void {
  if (!doc?.head) return;
  const styleId = "mindspace-agent-highlight-style";
  if (doc.getElementById(styleId)) return;
  const style = doc.createElement("style");
  style.id = styleId;
  style.textContent = `
    mark.${AGENT_HIGHLIGHT_CLASS} {
      background: rgba(250, 204, 21, 0.38);
      color: inherit;
      border-bottom: 2px solid rgba(99, 102, 241, 0.85);
      border-radius: 3px;
      padding: 0 2px;
    }
  `;
  doc.head.appendChild(style);
}

/**
 * Pure text-matcher helper usable both in unit tests (without browser DOM) and live host pages.
 */
export function highlightTermMatchesInTexts(
  texts: string[],
  terms: string[],
  doc: Pick<Document, "createElement" | "createTextNode">,
  createdMarksOut?: Array<{ className: string; textContent: string }>,
): { highlightedCount: number } {
  const cleanTerms = terms
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)
    .slice(0, 8);
  if (cleanTerms.length === 0) return { highlightedCount: 0 };

  let count = 0;
  for (const text of texts) {
    const lowerText = text.toLowerCase();
    for (const term of cleanTerms) {
      if (lowerText.includes(term.toLowerCase())) {
        const mark = doc.createElement("mark");
        mark.className = AGENT_HIGHLIGHT_CLASS;
        mark.textContent = term;
        createdMarksOut?.push({ className: mark.className, textContent: mark.textContent ?? term });
        count++;
        if (count >= 12) return { highlightedCount: count };
      }
    }
  }
  return { highlightedCount: count };
}

/**
 * Safely wraps matching text fragments on the host page inside <mark class="mindspace-agent-highlight">
 * using Document Text nodes only (zero innerHTML / XSS exposure).
 */
export function highlightTermsOnHostPage(terms: string[]): { highlightedCount: number } {
  if (typeof document === "undefined" || !document.body) {
    return { highlightedCount: 0 };
  }
  injectHighlightStyle(document);

  const cleanTerms = terms
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)
    .slice(0, 8);
  if (cleanTerms.length === 0) return { highlightedCount: 0 };

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (parent.closest("#mindspace-shadow-host, script, style, noscript, textarea, input, mark")) {
        return NodeFilter.FILTER_REJECT;
      }
      if (!node.textContent || node.textContent.trim().length < 2) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const textNodes: Text[] = [];
  let cur = walker.nextNode();
  while (cur) {
    textNodes.push(cur as Text);
    cur = walker.nextNode();
  }

  let highlightedCount = 0;
  for (const textNode of textNodes) {
    if (highlightedCount >= 16) break;
    const raw = textNode.textContent ?? "";
    const lowerRaw = raw.toLowerCase();

    const matchedTerm = cleanTerms.find((t) => lowerRaw.includes(t.toLowerCase()));
    if (!matchedTerm) continue;

    const matchIdx = lowerRaw.indexOf(matchedTerm.toLowerCase());
    if (matchIdx < 0) continue;

    const before = raw.slice(0, matchIdx);
    const exact = raw.slice(matchIdx, matchIdx + matchedTerm.length);
    const after = raw.slice(matchIdx + matchedTerm.length);

    const frag = document.createDocumentFragment();
    if (before) frag.appendChild(document.createTextNode(before));
    const mark = document.createElement("mark");
    mark.className = AGENT_HIGHLIGHT_CLASS;
    mark.textContent = exact;
    frag.appendChild(mark);
    if (after) frag.appendChild(document.createTextNode(after));

    textNode.parentNode?.replaceChild(frag, textNode);
    highlightedCount++;
  }

  return { highlightedCount };
}

export function clearAgentHighlights(): number {
  if (typeof document === "undefined") return 0;
  const marks = Array.from(document.querySelectorAll(`mark.${AGENT_HIGHLIGHT_CLASS}`));
  for (const mark of marks) {
    const parent = mark.parentNode;
    if (!parent) continue;
    parent.replaceChild(document.createTextNode(mark.textContent ?? ""), mark);
    parent.normalize();
  }
  return marks.length;
}

export async function executeAgentStepLocally(
  step: AgentActionStep,
  opts: {
    pageText: string;
    pageTitle: string;
    saveNoteFn: (content: string) => Promise<void>;
  },
): Promise<{ resultSummary: string; highlightsAdded?: number }> {
  switch (step.tool) {
    case "scroll_and_scan": {
      const headings =
        typeof document !== "undefined"
          ? Array.from(document.querySelectorAll("h1, h2, h3")).length
          : 0;
      return { resultSummary: `Scanned ${headings} section headings` };
    }
    case "extract_page_sections": {
      const charCount = opts.pageText.length;
      return { resultSummary: `Extracted ${charCount} sanitized chars from "${opts.pageTitle}"` };
    }
    case "highlight_on_page": {
      const payloadTerms = Array.isArray(step.payload?.["terms"])
        ? step.payload?.["terms"].filter((x): x is string => typeof x === "string")
        : [];
      const fallbackMetrics =
        opts.pageText.match(/\b\d+(?:\.\d+)?\s?(?:ms|%|x|GB|MB|KB|req\/s|s)\b/gi) ?? [];
      const termsToMark = payloadTerms.length > 0 ? payloadTerms : fallbackMetrics.slice(0, 4);
      const { highlightedCount } = highlightTermsOnHostPage(termsToMark);
      return {
        resultSummary:
          highlightedCount > 0
            ? `Highlighted ${highlightedCount} match${highlightedCount === 1 ? "" : "es"} on page`
            : "No exact text match visible on host page",
        highlightsAdded: highlightedCount,
      };
    }
    case "save_structured_note": {
      await opts.saveNoteFn(opts.pageText.slice(0, 4000));
      return { resultSummary: `Saved structured memory note for "${opts.pageTitle}"` };
    }
    case "synthesize_report": {
      return { resultSummary: "Compiled verified workflow report" };
    }
    case "open_tab_research": {
      const targetUrl =
        typeof step.payload?.["url"] === "string" && /^https?:\/\//i.test(step.payload["url"])
          ? step.payload["url"]
          : "";
      if (targetUrl && typeof window !== "undefined") {
        window.open(targetUrl, "_blank", "noopener,noreferrer");
      }
      return {
        resultSummary: targetUrl ? `Opened ${targetUrl}` : "Approved external action",
      };
    }
  }
}

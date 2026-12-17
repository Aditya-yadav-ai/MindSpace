export type CitationSegment =
  | { kind: "text"; value: string }
  | { kind: "citation"; index: number; rawToken: string; valid: boolean };

const CITATION_REGEX = /\[(\d+)\]/g;

/**
 * Splits a synthesized RAG answer into text spans and 1-based inline citation badges (`[1]`, `[2]`).
 * Marks out-of-range markers as invalid so UI components never link to nonexistent evidence cards.
 */
export function parseCitationSegments(
  answer: string,
  totalCitations: number,
): CitationSegment[] {
  if (!answer) return [];

  const segments: CitationSegment[] = [];
  let cursor = 0;

  for (const match of answer.matchAll(CITATION_REGEX)) {
    const start = match.index ?? 0;
    if (start > cursor) {
      segments.push({ kind: "text", value: answer.slice(cursor, start) });
    }

    const index = Number.parseInt(match[1] ?? "0", 10);
    const valid = Number.isInteger(index) && index >= 1 && index <= totalCitations;
    segments.push({
      kind: "citation",
      index,
      rawToken: match[0],
      valid,
    });
    cursor = start + match[0].length;
  }

  if (cursor < answer.length) {
    segments.push({ kind: "text", value: answer.slice(cursor) });
  }

  return segments;
}

/**
 * Extracts unique 1-based citation numbers actually referenced in an answer in order of appearance.
 */
export function extractCitationIndices(answer: string, totalCitations: number): number[] {
  const seen = new Set<number>();
  for (const seg of parseCitationSegments(answer, totalCitations)) {
    if (seg.kind === "citation" && seg.valid) {
      seen.add(seg.index);
    }
  }
  return Array.from(seen);
}

export type TimestampSegment =
  | { kind: "text"; value: string }
  | { kind: "timestamp"; label: string; seconds: number };

export function parseTimestampToSeconds(label: string): number {
  const parts = label
    .trim()
    .split(":")
    .map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 0;
  if (parts.length === 2) {
    const [mins = 0, secs = 0] = parts;
    return mins * 60 + secs;
  }
  if (parts.length === 3) {
    const [hours = 0, mins = 0, secs = 0] = parts;
    return hours * 3600 + mins * 60 + secs;
  }
  return 0;
}

export function splitTextByTimestamps(text: string): TimestampSegment[] {
  const regex = /\[(\d{1,2}:\d{2}(?::\d{2})?)\]/g;
  const segments: TimestampSegment[] = [];
  let cursor = 0;

  for (const match of text.matchAll(regex)) {
    const idx = match.index ?? 0;
    if (idx > cursor) {
      segments.push({ kind: "text", value: text.slice(cursor, idx) });
    }
    const label = match[1] ?? "00:00";
    segments.push({
      kind: "timestamp",
      label,
      seconds: parseTimestampToSeconds(label),
    });
    cursor = idx + match[0].length;
  }

  if (cursor < text.length) {
    segments.push({ kind: "text", value: text.slice(cursor) });
  }
  return segments;
}

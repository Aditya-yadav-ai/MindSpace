import assert from "node:assert/strict";
import test from "node:test";

import {
  detectOverlappingEventIds,
  findConflictPairs,
  findNextFreeSlot,
} from "../src/lib/calendar-conflicts.ts";
import { extractCitationIndices, parseCitationSegments } from "../src/lib/citations.ts";
import { buildMarkdownStudyNote } from "../src/lib/markdown-export.ts";
import { resolveCommandPaletteKeyAction } from "../src/lib/palette-keys.ts";
import { safeExternalHref } from "../src/lib/utils.ts";

function makeEvent(id, title, startIso, endIso, status = "scheduled") {
  return {
    id,
    userId: "user-1",
    title,
    startAt: startIso,
    endAt: endIso,
    status,
    priority: "medium",
    reminderMinutesBefore: 15,
  };
}

test("parseCitationSegments parses inline [1] and [2] badges and flags out-of-range indices", () => {
  const answer = "HNSW speeds up lookup [1], while RRF blends scores [2][99].";
  const segments = parseCitationSegments(answer, 2);

  assert.deepEqual(
    segments.map((s) =>
      s.kind === "text" ? s.value : { index: s.index, valid: s.valid },
    ),
    [
      "HNSW speeds up lookup ",
      { index: 1, valid: true },
      ", while RRF blends scores ",
      { index: 2, valid: true },
      { index: 99, valid: false },
      ".",
    ],
  );

  assert.deepEqual(extractCitationIndices("Repeat [2] and [1] and [2] and [5]", 3), [2, 1]);
});

test("detectOverlappingEventIds and findConflictPairs ignore adjacent and dismissed events", () => {
  const events = [
    makeEvent("a", "Block A", "2026-12-13T10:00:00.000Z", "2026-12-13T11:00:00.000Z"),
    makeEvent("b", "Block B (overlaps A)", "2026-12-13T10:30:00.000Z", "2026-12-13T11:30:00.000Z", "pending_approval"),
    makeEvent("c", "Adjacent C (starts when B ends)", "2026-12-13T11:30:00.000Z", "2026-12-13T12:00:00.000Z"),
    makeEvent("d", "Dismissed overlap", "2026-12-13T10:15:00.000Z", "2026-12-13T10:45:00.000Z", "dismissed"),
  ];

  assert.deepEqual(detectOverlappingEventIds(events), ["a", "b"]);
  const pairs = findConflictPairs(events);
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0]?.firstId, "a");
  assert.equal(pairs[0]?.secondId, "b");
  assert.equal(pairs[0]?.overlapMinutes, 30);
});

test("findNextFreeSlot preserves duration and skips all blocking intervals cleanly", () => {
  const target = makeEvent("b", "Target 1h", "2026-12-13T10:30:00.000Z", "2026-12-13T11:30:00.000Z");
  const all = [
    makeEvent("a", "Blocker 1", "2026-12-13T10:00:00.000Z", "2026-12-13T11:00:00.000Z"),
    target,
    makeEvent("c", "Blocker 2", "2026-12-13T11:15:00.000Z", "2026-12-13T12:00:00.000Z"),
  ];

  const resolved = findNextFreeSlot(target, all, { paddingMinutes: 5, roundStepMinutes: 15 });
  assert.equal(resolved.startAt, "2026-12-13T12:15:00.000Z");
  assert.equal(resolved.endAt, "2026-12-13T13:15:00.000Z");

  // Confirm resolved event no longer collides with any remaining blocker
  const updated = all.map((e) => (e.id === "b" ? { ...e, ...resolved } : e));
  assert.deepEqual(detectOverlappingEventIds(updated), []);
});

test("safeExternalHref permits only http/https links and blocks javascript:/data: XSS", () => {
  assert.equal(safeExternalHref("https://nextjs.org/docs"), "https://nextjs.org/docs");
  assert.equal(safeExternalHref("http://localhost:3000/chat"), "http://localhost:3000/chat");
  assert.equal(safeExternalHref("javascript:alert(1)"), null);
  assert.equal(safeExternalHref("data:text/html,<script>alert(1)</script>"), null);
  assert.equal(safeExternalHref("vbscript:msgbox(1)"), null);
});

test("buildMarkdownStudyNote emits YAML frontmatter, synthesized body, and numbered citations", () => {
  const md = buildMarkdownStudyNote({
    title: "Hybrid RAG Architecture",
    exportedAt: "2026-12-13T15:30:00.000Z",
    answer: "Hybrid RRF combines BM25 and vector scores cleanly [1].",
    citations: [
      {
        title: "pgvector HNSW Guide",
        url: "https://neon.tech/docs/pgvector",
        domain: "neon.tech",
        excerpt: "Use cosine distance with HNSW index.",
      },
    ],
  });
  assert.ok(md.startsWith("---\ntitle: \"Hybrid RAG Architecture\""));
  assert.ok(md.includes('exported_at: "2026-12-13T15:30:00.000Z"'));
  assert.ok(md.includes("source_count: 1"));
  assert.ok(md.includes("## Sources"));
  assert.ok(md.includes("1. **pgvector HNSW Guide** (neon.tech) — [https://neon.tech/docs/pgvector](https://neon.tech/docs/pgvector)"));
});

test("resolveCommandPaletteKeyAction closes on Escape and navigates/selects deterministically", () => {
  assert.deepEqual(
    resolveCommandPaletteKeyAction({
      key: "k",
      ctrlKey: true,
      open: false,
      activeIndex: 0,
      itemCount: 5,
    }),
    { type: "toggle" },
  );
  assert.deepEqual(
    resolveCommandPaletteKeyAction({
      key: "Escape",
      open: true,
      activeIndex: 2,
      itemCount: 5,
    }),
    { type: "close" },
  );
  assert.deepEqual(
    resolveCommandPaletteKeyAction({
      key: "ArrowDown",
      open: true,
      activeIndex: 4,
      itemCount: 5,
    }),
    { type: "next", nextIndex: 0 },
  );
  assert.deepEqual(
    resolveCommandPaletteKeyAction({
      key: "ArrowUp",
      open: true,
      activeIndex: 0,
      itemCount: 5,
    }),
    { type: "prev", nextIndex: 4 },
  );
  assert.deepEqual(
    resolveCommandPaletteKeyAction({
      key: "Enter",
      open: true,
      activeIndex: 1,
      itemCount: 5,
    }),
    { type: "select" },
  );
  assert.deepEqual(
    resolveCommandPaletteKeyAction({
      key: "Escape",
      open: false,
      activeIndex: 0,
      itemCount: 5,
    }),
    { type: "noop" },
  );
});

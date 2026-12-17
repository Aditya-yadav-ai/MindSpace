import assert from "node:assert/strict";
import test from "node:test";

import {
  cleanCapturedText,
  extractReadableBlocks,
  extractYouTubeContext,
} from "../src/content/readability-extract.ts";

test("extractReadableBlocks separates adjacent block elements with newlines (never GeminiHydrogen)", () => {
  const dom = {
    nodeType: 1,
    tagName: "MAIN",
    matches: () => false,
    childNodes: [
      {
        nodeType: 1,
        tagName: "DIV",
        matches: () => false,
        childNodes: [{ nodeType: 3, textContent: "Gemini" }],
      },
      {
        nodeType: 1,
        tagName: "H1",
        matches: () => false,
        childNodes: [{ nodeType: 3, textContent: "Hydrogen" }],
      },
      {
        nodeType: 1,
        tagName: "P",
        matches: () => false,
        childNodes: [{ nodeType: 3, textContent: "First paragraph of the technical guide." }],
      },
      {
        nodeType: 1,
        tagName: "UL",
        matches: () => false,
        childNodes: [
          {
            nodeType: 1,
            tagName: "LI",
            matches: () => false,
            childNodes: [{ nodeType: 3, textContent: "Supports structured citations" }],
          },
          {
            nodeType: 1,
            tagName: "LI",
            matches: () => false,
            childNodes: [{ nodeType: 3, textContent: "Prevents CSS leakage via Shadow DOM" }],
          },
        ],
      },
    ],
  };

  const extracted = extractReadableBlocks(dom as unknown as ParentNode);
  assert.equal(extracted.includes("GeminiHydrogen"), false);
  assert.ok(extracted.includes("Gemini\n\nHydrogen"));
  assert.ok(extracted.includes("First paragraph of the technical guide."));
  assert.ok(extracted.includes("Supports structured citations\n\nPrevents CSS leakage via Shadow DOM"));
});

test("extractReadableBlocks strips navigation, aside, and [role=navigation] clutter", () => {
  const dom = {
    nodeType: 1,
    tagName: "BODY",
    matches: () => false,
    childNodes: [
      {
        nodeType: 1,
        tagName: "NAV",
        matches: (sel: string) => sel.includes("nav"),
        childNodes: [{ nodeType: 3, textContent: "Home Pricing SignIn" }],
      },
      {
        nodeType: 1,
        tagName: "ASIDE",
        matches: (sel: string) => sel.includes("aside"),
        childNodes: [{ nodeType: 3, textContent: "RelatedSidebarLinks" }],
      },
      {
        nodeType: 1,
        tagName: "DIV",
        matches: (sel: string) => sel.includes('[role="navigation"]'),
        childNodes: [{ nodeType: 3, textContent: "LeftDrawerMenu" }],
      },
      {
        nodeType: 1,
        tagName: "ARTICLE",
        matches: () => false,
        childNodes: [{ nodeType: 3, textContent: "Core article knowledge stays intact." }],
      },
    ],
  };

  const extracted = extractReadableBlocks(dom as unknown as ParentNode);
  assert.equal(extracted.includes("Home Pricing SignIn"), false);
  assert.equal(extracted.includes("RelatedSidebarLinks"), false);
  assert.equal(extracted.includes("LeftDrawerMenu"), false);
  assert.equal(extracted, "Core article knowledge stays intact.");
});

test("cleanCapturedText strips ASCII dividers and telemetry prefixes cleanly", () => {
  const raw = [
    "========================================",
    "[01] MATCH GT : Clean summary sentence one.",
    "----------------------------------------",
    "Clean summary sentence two.",
  ].join("\n");

  const cleaned = cleanCapturedText(raw);
  assert.equal(cleaned.includes("===="), false);
  assert.equal(cleaned.includes("----"), false);
  assert.equal(cleaned.includes("[01] MATCH"), false);
  assert.equal(cleaned.includes("GT :"), false);
  assert.ok(cleaned.includes("Clean summary sentence one."));
  assert.ok(cleaned.includes("Clean summary sentence two."));
});

test("cleanCapturedText strips YouTube player chrome noise cleanly", () => {
  const dirtyYoutube = [
    "Tap to unmute2x",
    "InfoShopping",
    "If playback doesn't begin shortly, try restarting your device.",
    "You're signed out",
    "Building Production Hybrid RAG Systems with PostgreSQL pgvector.",
    "Channel: Systems Engineering · Subtitles explaining HNSW index tuning.",
  ].join("\n");

  const cleaned = cleanCapturedText(dirtyYoutube);
  assert.equal(/tap to unmute/i.test(cleaned), false);
  assert.equal(/infoshopping/i.test(cleaned), false);
  assert.equal(/if playback doesn't begin shortly/i.test(cleaned), false);
  assert.equal(/you're signed out/i.test(cleaned), false);
  assert.ok(cleaned.includes("Building Production Hybrid RAG Systems with PostgreSQL pgvector."));
  assert.ok(cleaned.includes("Subtitles explaining HNSW index tuning."));
});

test("extractYouTubeContext extracts clean title, channel, description, and captions", () => {
  const fakeYoutubeDoc = {
    location: { hostname: "www.youtube.com" },
    title: "Hybrid RAG Deep Dive - YouTube",
    querySelector: (sel: string) => {
      if (sel.includes("h1")) return { textContent: "Hybrid RAG Deep Dive" };
      if (sel.includes("channel-name")) return { textContent: "Systems Lab" };
      if (sel.includes("description")) {
        return { textContent: "Tap to unmute2x Covers pgvector HNSW and Redis caching." };
      }
      return null;
    },
    querySelectorAll: () => [
      { textContent: "Welcome to this architecture walkthrough." },
      { textContent: "First we scale token buckets in Redis." },
    ],
  };

  const yt = extractYouTubeContext(fakeYoutubeDoc as unknown as Document);
  assert.ok(yt);
  assert.equal(yt.title, "Hybrid RAG Deep Dive");
  assert.equal(/tap to unmute/i.test(yt.text), false);
  assert.ok(yt.text.includes("Channel: Systems Lab"));
  assert.ok(yt.text.includes("Covers pgvector HNSW and Redis caching."));
  assert.ok(yt.text.includes("Welcome to this architecture walkthrough."));
});

test("extractYouTubeContext extracts timestamped transcript segments [MM:SS] from DOM & captionTracks", () => {
  const docWithTimestamps = {
    location: { hostname: "www.youtube.com" },
    title: "Redis Streams Architecture - YouTube",
    querySelector: (sel: string) => {
      if (sel.includes("h1")) return { textContent: "Redis Streams Architecture" };
      if (sel.includes("channel-name")) return { textContent: "Systems Lab" };
      return null;
    },
    querySelectorAll: (sel: string) => {
      if (sel.includes("ytd-transcript-segment-renderer")) {
        return [
          {
            querySelector: (c: string) =>
              c.includes("timestamp")
                ? { textContent: "00:15" }
                : c.includes("segment-text")
                  ? { textContent: "Introduction to Redis Streams consumer groups." }
                  : null,
            textContent: "00:15 Introduction to Redis Streams consumer groups.",
          },
          {
            querySelector: (c: string) =>
              c.includes("timestamp")
                ? { textContent: "02:40" }
                : c.includes("segment-text")
                  ? { textContent: "Handling poison-pill jobs with dead-letter queues." }
                  : null,
            textContent: "02:40 Handling poison-pill jobs with dead-letter queues.",
          },
        ];
      }
      return [];
    },
  };

  const extracted = extractYouTubeContext(docWithTimestamps as unknown as Document);
  assert.ok(extracted);
  assert.ok(extracted.text.includes("[00:15] Introduction to Redis Streams consumer groups."));
  assert.ok(extracted.text.includes("[02:40] Handling poison-pill jobs with dead-letter queues."));
});

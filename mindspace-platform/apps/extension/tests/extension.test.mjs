import assert from "node:assert/strict";
import test from "node:test";
import "fake-indexeddb/auto";

import { scrubClientPii } from "../src/lib/pii-scrubber.ts";
import { computeScaledCropRect } from "../src/lib/region-crop.ts";
import { cleanCapturedText, extractReadableBlocks } from "../src/content/readability-extract.ts";
import {
  MindSpaceOfflineDB,
  enqueueOfflineCapture,
  flushOfflineCaptures,
  getPendingCaptureCount,
  listOfflineCaptures,
} from "../src/lib/offline-queue.ts";

test("scrubClientPii masks emails, API keys, JWTs, passwords, SSNs, and Luhn-valid cards", () => {
  const raw = [
    "Contact alice@example.com for access.",
    "OpenAI key: sk-proj-abc12345678901234567890",
    "JWT: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U",
    "password=SuperSecretPass123!",
    "SSN 123-45-6789",
    "Card 4111 1111 1111 1111",
    "Not a card 1234-5678-9012-3456",
  ].join("\n");

  const result = scrubClientPii(raw);

  assert.equal(result.scrubbedText.includes("alice@example.com"), false);
  assert.equal(result.scrubbedText.includes("sk-proj-"), false);
  assert.equal(result.scrubbedText.includes("eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9"), false);
  assert.equal(result.scrubbedText.includes("SuperSecretPass123!"), false);
  assert.equal(result.scrubbedText.includes("123-45-6789"), false);
  assert.equal(result.scrubbedText.includes("4111 1111 1111 1111"), false);
  assert.equal(result.scrubbedText.includes("1234-5678-9012-3456"), true);
  assert.ok(result.redactionCount >= 6);
  assert.ok(result.maskedCategories.includes("email"));
  assert.ok(result.maskedCategories.includes("credit_card"));
});

test("computeScaledCropRect scales DOM coordinates by window.devicePixelRatio", () => {
  const scaledRetina = computeScaledCropRect({ x: 100.4, y: 50.6, width: 320, height: 180 }, 2);
  assert.deepEqual(scaledRetina, {
    sx: 201,
    sy: 101,
    sw: 640,
    sh: 360,
  });

  const clampedFloor = computeScaledCropRect({ x: -12, y: -4, width: 0, height: 0.2 }, 1.5);
  assert.deepEqual(clampedFloor, {
    sx: 0,
    sy: 0,
    sw: 1,
    sh: 1,
  });
});

test("MindSpaceOfflineDB queues SYNC_PENDING captures and replays them cleanly", async () => {
  const db = new MindSpaceOfflineDB(`mindspace-test-${Date.now()}-${Math.random()}`);

  const first = await enqueueOfflineCapture(
    {
      apiBaseUrl: "http://127.0.0.1:4010",
      payload: {
        url: "https://example.com/a",
        title: "Article A",
        content: "Body A",
        captureMode: "page",
      },
      lastError: "NetworkError",
    },
    db,
  );

  const second = await enqueueOfflineCapture(
    {
      apiBaseUrl: "http://127.0.0.1:4010",
      payload: {
        url: "https://example.com/b",
        title: "Article B",
        content: "Body B",
        captureMode: "snip",
      },
      lastError: "HTTP 503",
    },
    db,
  );

  assert.equal(first.status, "SYNC_PENDING");
  assert.equal(second.status, "SYNC_PENDING");
  assert.ok(first.idempotencyKey.length > 0);
  assert.ok(second.idempotencyKey.length > 0);
  assert.notEqual(first.idempotencyKey, second.idempotencyKey);
  assert.equal(await getPendingCaptureCount(db), 2);

  const replayedUrls = [];
  const summary1 = await flushOfflineCaptures(async (record) => {
    replayedUrls.push(record.payload.url);
    if (record.payload.url.endsWith("/b")) {
      return { ok: false, error: "Still offline" };
    }
    return { ok: true };
  }, db);

  assert.deepEqual(replayedUrls, ["https://example.com/a", "https://example.com/b"]);
  assert.deepEqual(summary1, { synced: 1, remaining: 1, failed: 0 });
  assert.equal(await getPendingCaptureCount(db), 1);

  const remainingList = await listOfflineCaptures(db);
  assert.equal(remainingList.length, 1);
  assert.equal(remainingList[0]?.payload.url, "https://example.com/b");
  assert.equal(remainingList[0]?.attempts, 1);
  assert.equal(remainingList[0]?.lastError, "Still offline");

  const summary2 = await flushOfflineCaptures(async () => ({ ok: true }), db);
  assert.deepEqual(summary2, { synced: 1, remaining: 0, failed: 0 });
  assert.equal(await getPendingCaptureCount(db), 0);

  // Verify permanent FAILED status after 5 consecutive failed attempts
  await enqueueOfflineCapture(
    {
      apiBaseUrl: "http://127.0.0.1:4010",
      payload: {
        url: "https://example.com/c",
        title: "Article C",
        content: "Body C",
        captureMode: "page",
      },
      lastError: "Init error",
    },
    db,
  );
  for (let i = 0; i < 4; i++) {
    const step = await flushOfflineCaptures(async () => ({ ok: false, error: "503" }), db);
    assert.deepEqual(step, { synced: 0, remaining: 1, failed: 0 });
  }
  const finalStep = await flushOfflineCaptures(async () => ({ ok: false, error: "503" }), db);
  assert.deepEqual(finalStep, { synced: 0, remaining: 0, failed: 1 });
  const allRows = await listOfflineCaptures(db);
  assert.equal(allRows[0]?.status, "FAILED");
  assert.equal(allRows[0]?.attempts, 5);

  await db.delete();
});

test("cleanCapturedText removes long ASCII divider bars and benchmark markers", () => {
  const dirty =
    "========================================\n[01] MATCH Real architecture note here.\n--------------------\nAnother useful sentence.";
  const cleaned = cleanCapturedText(dirty);
  assert.equal(cleaned.includes("===="), false);
  assert.equal(cleaned.includes("----"), false);
  assert.equal(cleaned.includes("[01] MATCH"), false);
  assert.ok(cleaned.includes("Real architecture note here."));
  assert.ok(cleaned.includes("Another useful sentence."));

  // Verify block-aware SPA boundary spacing avoids concatenating adjacent tags like Gemini + Hydrogen
  const fakeDom = {
    nodeType: 1,
    tagName: "DIV",
    matches: () => false,
    childNodes: [
      {
        nodeType: 1,
        tagName: "SPAN",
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
        tagName: "NAV",
        matches: (sel) => sel.includes("nav"),
        childNodes: [{ nodeType: 3, textContent: "SidebarNavNoise" }],
      },
    ],
  };
  const blocks = extractReadableBlocks(fakeDom);
  assert.equal(blocks.includes("GeminiHydrogen"), false);
  assert.equal(blocks.includes("SidebarNavNoise"), false);
  assert.ok(blocks.includes("Gemini\n\nHydrogen"));
});

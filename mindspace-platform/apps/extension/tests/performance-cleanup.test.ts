import assert from "node:assert/strict";
import test from "node:test";

import { cleanCapturedText, extractSanitizedPageCapture } from "../src/content/readability-extract.ts";

test("readability-extract strictly caps extracted page capture to <= 12,000 characters", () => {
  const hugeParagraph = "Distributed Redis token buckets and pgvector HNSW graphs scale cleanly. ".repeat(1200);
  assert.ok(hugeParagraph.length > 50_000);

  const cleaned = cleanCapturedText(hugeParagraph);
  assert.ok(cleaned.length <= 12_000, `Expected <= 12000 chars, got ${cleaned.length}`);

  const fakeDoc = {
    title: "Huge Benchmark Page",
    body: {
      nodeType: 1,
      tagName: "BODY",
      matches: () => false,
      childNodes: [{ nodeType: 3, textContent: hugeParagraph }],
    },
    querySelector: () => null,
    querySelectorAll: () => [],
  } as unknown as Document;

  const capture = extractSanitizedPageCapture({
    captureType: "page",
    docOverride: fakeDoc,
    urlOverride: "https://example.com/huge",
  });
  assert.ok(
    capture.scrubbedText.length <= 12_000,
    `Expected capture.scrubbedText <= 12000, got ${capture.scrubbedText.length}`,
  );
});

test("host teardown singleton invokes previous __mindspaceCleanup before mounting and keeps 1 active listener set", async () => {
  const lifecycleMod = await import("../src/content/lifecycle.ts");
  const fakeHost: { __mindspaceCleanup?: () => void } = {};
  let cleanups = 0;

  lifecycleMod.registerMindSpaceCleanup(fakeHost, () => {
    cleanups++;
  });
  // Second registration must automatically tear down the previous mount first
  lifecycleMod.registerMindSpaceCleanup(fakeHost, () => {
    cleanups++;
  });

  assert.equal(cleanups, 1);
  fakeHost.__mindspaceCleanup?.();
  assert.equal(cleanups, 2);
});

test("image-compress computes <= 1280px dimensions and returns compressed JPEG/safe fallback", async () => {
  const compressMod = await import("../src/lib/image-compress.ts");

  const dims = compressMod.computeCompressedDimensions(2560, 1440, 1280);
  assert.equal(dims.width, 1280);
  assert.equal(dims.height, 720);

  const small = compressMod.computeCompressedDimensions(800, 600, 1280);
  assert.equal(small.width, 800);
  assert.equal(small.height, 600);

  // Node environment without canvas returns input cleanly without throwing
  const out = await compressMod.compressScreenshotDataUrl("data:image/png;base64,iVBORw0KGgo=", {
    maxWidth: 1280,
    quality: 0.72,
  });
  assert.ok(typeof out === "string" && out.startsWith("data:image/"));
});

test("rAF stream batcher coalesces rapid token chunks and caps message history to 30", async () => {
  const perfMod = await import("../src/content/stream-batcher.ts");

  let scheduled: ((t: number) => void) | null = null;
  let cancelled = false;
  const flushed: string[] = [];

  const batcher = perfMod.createRafStreamBatcher(
    (accumulated: string) => {
      flushed.push(accumulated);
    },
    {
      requestFrame: (cb: (t: number) => void) => {
        scheduled = cb;
        return 7;
      },
      cancelFrame: () => {
        cancelled = true;
      },
    },
  );

  batcher.push("Hello");
  batcher.push(" ");
  batcher.push("World");
  assert.equal(flushed.length, 0);
  scheduled?.(16);
  assert.deepEqual(flushed, ["Hello World"]);

  batcher.push(" pending");
  batcher.dispose();
  assert.equal(cancelled, true);

  const items = Array.from({ length: 45 }, (_, i) => ({ id: String(i) }));
  const capped = perfMod.capMessageHistory(items, 30);
  assert.equal(capped.length, 30);
  assert.equal(capped[0]?.id, "15");
  assert.equal(capped[29]?.id, "44");
});

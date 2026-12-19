import assert from "node:assert/strict";
import test from "node:test";

// Imports expected from Phase 2 implementation modules
const shortcutMod = await import("../src/background/shortcut-handler.ts");
const chipsMod = await import("../src/content/smart-chips.ts");

test("dispatchToggleWithInjection sends MINDSPACE_TOGGLE_OVERLAY and injects script on rejection", async () => {
  const sent: Array<{ tabId: number; message: unknown }> = [];
  const executed: Array<{ target: { tabId: number }; files?: string[] }> = [];
  let attempt = 0;

  const fakeChrome = {
    runtime: {
      getManifest: () => ({
        content_scripts: [{ js: ["assets/content-loader.js"] }],
      }),
    },
    tabs: {
      sendMessage: async (tabId: number, message: unknown) => {
        attempt++;
        sent.push({ tabId, message });
        if (attempt === 1) {
          throw new Error("Could not establish connection. Receiving end does not exist.");
        }
        return { ok: true };
      },
    },
    scripting: {
      executeScript: async (details: { target: { tabId: number }; files?: string[] }) => {
        executed.push(details);
        return [];
      },
    },
  };

  const result = await shortcutMod.dispatchToggleWithInjection({
    tab: { id: 42, url: "https://example.com/article" },
    screenshotDataUrl: "data:image/png;base64,iVBORw0KGgo=",
    chromeApi: fakeChrome,
  });

  assert.equal(result.injected, true);
  assert.equal(executed.length, 1);
  assert.deepEqual(executed[0], {
    target: { tabId: 42 },
    files: ["assets/content-loader.js"],
  });
  assert.equal(sent.length, 2);
  assert.equal((sent[1]?.message as { type?: string }).type, "MINDSPACE_TOGGLE_OVERLAY");
});

test("shouldHandleAltBShortcut allows Alt+B on page body and ignores INPUT/TEXTAREA/contentEditable", () => {
  assert.equal(
    shortcutMod.shouldHandleAltBShortcut({
      altKey: true,
      shiftKey: false,
      key: "b",
      target: { tagName: "BUTTON", isContentEditable: false },
    }),
    true,
  );
  assert.equal(
    shortcutMod.shouldHandleAltBShortcut({
      altKey: true,
      shiftKey: false,
      key: "B",
      target: { tagName: "INPUT", isContentEditable: false },
    }),
    false,
  );
  assert.equal(
    shortcutMod.shouldHandleAltBShortcut({
      altKey: true,
      shiftKey: false,
      key: "b",
      target: { tagName: "TEXTAREA", isContentEditable: false },
    }),
    false,
  );
  assert.equal(
    shortcutMod.shouldHandleAltBShortcut({
      altKey: true,
      shiftKey: false,
      key: "b",
      target: { tagName: "DIV", isContentEditable: true },
    }),
    false,
  );
});

test("getSmartActionChips adapts to YouTube, Docs/GitHub, Email/Receipts, and General pages cleanly", () => {
  const yt = chipsMod.getSmartActionChips(
    "https://www.youtube.com/watch?v=abc123",
    "Distributed Systems Lecture",
  );
  assert.deepEqual(
    yt.map((c: { label: string }) => c.label),
    ["Summarize Video", "Key Takeaways", "Quiz Me"],
  );

  const docs = chipsMod.getSmartActionChips(
    "https://github.com/vercel/next.js/blob/main/README.md",
    "Next.js Documentation",
  );
  assert.deepEqual(
    docs.map((c: { label: string }) => c.label),
    ["TL;DR (3 Bullets)", "Explain Concepts", "Save to Memory"],
  );

  const mail = chipsMod.getSmartActionChips(
    "https://mail.google.com/mail/u/0/#inbox",
    "Q4 Invoice & Travel Receipt",
  );
  assert.deepEqual(
    mail.map((c: { label: string }) => c.label),
    ["Extract Action Items", "Draft Reply", "Save Note"],
  );

  const general = chipsMod.getSmartActionChips(
    "https://example.org/blog/post",
    "Architecture Overview",
  );
  assert.deepEqual(
    general.map((c: { label: string }) => c.label),
    ["Summarize Page", "Key Insights", "Save Note"],
  );

  const allLabels = [...yt, ...docs, ...mail, ...general].map((c: { label: string }) => c.label);
  assert.equal(allLabels.includes("Log Expense"), false);
  assert.equal(allLabels.includes("Send Receipt"), false);

  // Verify distinct promptMode routing for YouTube smart chips
  assert.equal((yt[0] as { promptMode?: string }).promptMode, "summarize");
  assert.equal((yt[1] as { promptMode?: string }).promptMode, "takeaways");
  assert.equal((yt[2] as { promptMode?: string }).promptMode, "quiz");
});

test("SW API proxy forwards extension requests to 127.0.0.1:3001 bypassing page PNA/CORS", async () => {
  const proxyMod = await import("../src/background/api-proxy.ts");
  const called: Array<{ url: string; method: string; body?: string }> = [];

  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    called.push({
      url: String(input),
      method: init?.method ?? "GET",
      body: init?.body ? String(init.body) : undefined,
    });
    return new Response(JSON.stringify({ ok: true, answer: "Proxied Groq answer" }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "X-Cache": "HIT",
      },
    });
  }) as typeof fetch;

  const res = await proxyMod.executeApiProxyRequest(
    {
      path: "/v1/rag/synthesize",
      method: "POST",
      body: JSON.stringify({ query: "Quiz me" }),
    },
    { fetchImpl: mockFetch },
  );

  assert.equal(res.ok, true);
  assert.equal(res.status, 200);
  assert.equal(res.headers["x-cache"], "HIT");
  assert.ok(res.bodyText.includes("Proxied Groq answer"));
  assert.equal(called[0]?.url, "http://127.0.0.1:3001/v1/rag/synthesize");
  assert.equal(called[0]?.method, "POST");
});

test("flushPendingCaptures replays SYNC_PENDING rows to /v1/captures/stream and marks them SYNCED", async () => {
  await import("fake-indexeddb/auto");
  const { MindSpaceOfflineDB, enqueueOfflineCapture, getPendingCaptureCount, listOfflineCaptures } =
    await import("../src/lib/offline-queue.ts");
  const { flushPendingCaptures } = await import("../src/lib/offline-sync.ts");

  const db = new MindSpaceOfflineDB(`mindspace-autosync-${Date.now()}`);
  await enqueueOfflineCapture(
    {
      apiBaseUrl: "http://127.0.0.1:3001",
      payload: {
        idempotencyKey: "sync-key-1",
        url: "https://www.youtube.com/watch?v=sync1",
        domain: "youtube.com",
        title: "Offline YouTube Video",
        captureType: "page",
        scrubbedText: "[00:15] Auto sync verification capture.",
        redactionCount: 0,
      },
      lastError: "Network disconnected",
    },
    db,
  );

  assert.equal(await getPendingCaptureCount(db), 1);

  const replayedPaths: string[] = [];
  const res = await flushPendingCaptures({
    db,
    dispatchFn: async (record) => {
      replayedPaths.push(`${record.apiBaseUrl}/v1/captures/stream:${record.idempotencyKey}`);
      return { ok: true };
    },
  });

  assert.equal(res.synced, 1);
  assert.equal(res.remaining, 0);
  assert.equal(await getPendingCaptureCount(db), 0);
  const rows = await listOfflineCaptures(db);
  assert.equal(rows[0]?.status, "SYNCED");
  assert.equal(replayedPaths[0], "http://127.0.0.1:3001/v1/captures/stream:sync-key-1");

  await db.delete();
});

test("timestamp-parser converts [MM:SS] & [HH:MM:SS] into seconds and tab-utils filters non-http tabs", async () => {
  const tsMod = await import("../src/content/timestamp-parser.ts");
  const tabUtils = await import("../src/background/tab-utils.ts");

  assert.equal(tsMod.parseTimestampToSeconds("04:12"), 252);
  assert.equal(tsMod.parseTimestampToSeconds("01:30"), 90);
  assert.equal(tsMod.parseTimestampToSeconds("1:02:05"), 3725);

  const segs = tsMod.splitTextByTimestamps("Jump to [04:12] for Redis Streams and [01:02:05] for Q&A.");
  assert.deepEqual(
    segs.filter((s: { kind: string }) => s.kind === "timestamp"),
    [
      { kind: "timestamp", label: "04:12", seconds: 252 },
      { kind: "timestamp", label: "01:02:05", seconds: 3725 },
    ],
  );

  const filtered = tabUtils.filterHttpTabs([
    { id: 1, title: "Extensions", url: "chrome://extensions", active: false },
    { id: 2, title: "Edge Settings", url: "edge://settings", active: false },
    { id: 3, title: "Blank", url: "about:blank", active: false },
    { id: 4, title: "Redis Docs", url: "https://redis.io/docs", active: false, favIconUrl: "https://redis.io/favicon.ico" },
    { id: 5, title: "Current Video", url: "https://www.youtube.com/watch?v=123", active: true },
  ]);
  assert.equal(filtered.length, 2);
  assert.equal(filtered[0]?.url, "https://redis.io/docs");
  assert.equal(filtered[1]?.active, true);
});

test("keyboard-guard isolates Spacebar and typing keys from host YouTube/document listeners while passing Esc and Alt+B", async () => {
  const guardMod = await import("../src/content/keyboard-guard.ts");

  const createMockEvent = (overrides: { key: string; code?: string; altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean }) => {
    let stopped = false;
    let stoppedImmediate = false;
    return {
      key: overrides.key,
      code: overrides.code ?? "",
      altKey: Boolean(overrides.altKey),
      ctrlKey: Boolean(overrides.ctrlKey),
      metaKey: Boolean(overrides.metaKey),
      stopPropagation: () => {
        stopped = true;
      },
      stopImmediatePropagation: () => {
        stoppedImmediate = true;
      },
      get stopped() {
        return stopped;
      },
      get stoppedImmediate() {
        return stoppedImmediate;
      },
    };
  };

  let closed = false;
  const onClose = () => {
    closed = true;
  };

  // Typing Space or 'k' (YouTube play/pause) inside overlay MUST stopPropagation + stopImmediatePropagation
  const spaceEvt = createMockEvent({ key: " ", code: "Space" });
  guardMod.handleOverlayKeyEvent(spaceEvt, { insideOverlay: true, onClose });
  assert.equal(spaceEvt.stopped, true);
  assert.equal(spaceEvt.stoppedImmediate, true);
  assert.equal(closed, false);

  const kEvt = createMockEvent({ key: "k", code: "KeyK" });
  guardMod.handleOverlayKeyEvent(kEvt, { insideOverlay: true, onClose });
  assert.equal(kEvt.stopped, true);
  assert.equal(kEvt.stoppedImmediate, true);

  // Alt+B must pass through to toggle handler without being swallowed
  const altBEvt = createMockEvent({ key: "b", code: "KeyB", altKey: true });
  guardMod.handleOverlayKeyEvent(altBEvt, { insideOverlay: true, onClose });
  assert.equal(altBEvt.stopped, false);

  // Escape invokes onClose and passes cleanly
  const escEvt = createMockEvent({ key: "Escape", code: "Escape" });
  guardMod.handleOverlayKeyEvent(escEvt, { insideOverlay: true, onClose });
  assert.equal(closed, true);
});

test("slash-commands helper matches /summarize, /takeaways, /quiz, /highlight, /agent, /gmail, /audit and agent-executor highlights/clears cleanly", async () => {
  const slashMod = await import("../src/content/slash-commands.ts");
  const execMod = await import("../src/content/agent-executor.ts");
  const proxyMod = await import("../src/background/api-proxy.ts");

  assert.equal(slashMod.filterSlashCommands("/").length, 7);
  const sumMatches = slashMod.filterSlashCommands("/sum");
  assert.equal(sumMatches[0]?.command, "/summarize");
  assert.equal(slashMod.filterSlashCommands("/agent")[0]?.command, "/agent");
  assert.equal(slashMod.filterSlashCommands("/gmail")[0]?.command, "/gmail");
  assert.equal(slashMod.filterSlashCommands("/audit")[0]?.command, "/audit");

  assert.equal(proxyMod.isAllowedProxyPath("/v1/google/status"), true);
  assert.equal(proxyMod.isAllowedProxyPath("/v1/google/gmail/draft"), true);
  assert.equal(proxyMod.isAllowedProxyPath("/v1/agent/audit"), true);

  // Minimal DOM node fake to verify safe <mark class="mindspace-agent-highlight"> creation without innerHTML
  const createdMarks: Array<{ className: string; textContent: string }> = [];
  const fakeDoc = {
    createElement: (tag: string) => ({
      tagName: tag.toUpperCase(),
      className: "",
      textContent: "",
    }),
    createTextNode: (t: string) => ({ nodeType: 3, textContent: t }),
  };

  const result = execMod.highlightTermMatchesInTexts(
    ["HorizontalPodAutoscaler scales replicas when p95 latency exceeds 200ms."],
    ["200ms", "HorizontalPodAutoscaler"],
    fakeDoc as unknown as Document,
    createdMarks,
  );
  assert.ok(result.highlightedCount >= 2);
  assert.equal(createdMarks.every((m) => m.className === "mindspace-agent-highlight"), true);
});

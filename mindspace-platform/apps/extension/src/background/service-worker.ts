import { replayRecordViaHttp, syncPendingQueue } from "../lib/api-client.js";
import { getPendingCaptureCount } from "../lib/offline-queue.js";
import { flushPendingCaptures } from "../lib/offline-sync.js";
import {
  DEFAULT_PROXY_API_BASE,
  executeApiProxyRequest,
  isAllowedProxyPath,
  resolveSafeBaseUrl,
  type ApiProxyRequest,
} from "./api-proxy.js";
import { dispatchToggleWithInjection } from "./shortcut-handler.js";
import { filterHttpTabs, isHttpOrHttpsUrl } from "./tab-utils.js";

const SYNC_ALARM_NAME = "mindspace-offline-sync";

function registerAlarms() {
  if (!chrome.alarms?.create) return;
  if (typeof chrome.alarms.get === "function") {
    chrome.alarms.get(SYNC_ALARM_NAME, (existing) => {
      if (!existing) {
        chrome.alarms.create(SYNC_ALARM_NAME, { periodInMinutes: 1 });
      }
    });
    return;
  }
  chrome.alarms.create(SYNC_ALARM_NAME, { periodInMinutes: 1 });
}

async function getSwApiBase(): Promise<string> {
  try {
    const stored = await chrome.storage?.local?.get?.({ apiBaseUrl: DEFAULT_PROXY_API_BASE });
    if (stored?.["apiBaseUrl"]) return resolveSafeBaseUrl(String(stored["apiBaseUrl"]));
  } catch {
    /* default base */
  }
  return DEFAULT_PROXY_API_BASE;
}

async function drainOfflineCaptures() {
  await flushPendingCaptures({ dispatchFn: replayRecordViaHttp });
}

chrome.runtime.onInstalled.addListener(() => {
  registerAlarms();
});

chrome.runtime.onStartup.addListener(() => {
  registerAlarms();
  void drainOfflineCaptures();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === SYNC_ALARM_NAME) {
    void drainOfflineCaptures();
  }
});

// Toolbar icon click toggles MindSpace Shadow DOM overlay directly (injecting into pre-existing tabs if needed)
chrome.action?.onClicked?.addListener(async (tab) => {
  const targetTab = tab.id != null ? tab : await getActiveTab();
  if (!targetTab || targetTab.id == null) return;
  const screenshotDataUrl = await captureActiveTabPng(targetTab.windowId);
  await dispatchToggleWithInjection({
    tab: targetTab,
    screenshotDataUrl,
    messageType: "MINDSPACE_TOGGLE_OVERLAY",
  });
});

async function captureActiveTabPng(windowId?: number): Promise<string | undefined> {
  try {
    return await Promise.race([
      chrome.tabs.captureVisibleTab(windowId ?? chrome.windows.WINDOW_ID_CURRENT, {
        format: "png",
      }),
      new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 800)),
    ]);
  } catch {
    return undefined;
  }
}

async function getActiveTab(): Promise<chrome.tabs.Tab | undefined> {
  const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tabs[0];
}

chrome.commands.onCommand.addListener(async (command) => {
  const tab = await getActiveTab();
  if (!tab || tab.id == null) return;

  const screenshotDataUrl = await captureActiveTabPng(tab.windowId);

  if (command === "toggle-mindspace-overlay") {
    await dispatchToggleWithInjection({
      tab,
      screenshotDataUrl,
      messageType: "MINDSPACE_TOGGLE_OVERLAY",
    });
  } else if (command === "start-region-snip") {
    await dispatchToggleWithInjection({
      tab,
      screenshotDataUrl,
      messageType: "MINDSPACE_START_SNIP",
    });
  }
});

// Real-time SSE Port streaming through SW context (preserves PNA/CORS bypass + progressive tokens)
chrome.runtime?.onConnect?.addListener((port) => {
  if (port.name !== "mindspace-sse-proxy") return;
  const abortController = new AbortController();
  let idleTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
    abortController.abort();
    try {
      port.disconnect();
    } catch {
      /* already closed */
    }
  }, 120_000);

  const clearIdleTimer = () => {
    if (idleTimer !== null) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  };

  port.onDisconnect.addListener(() => {
    clearIdleTimer();
    abortController.abort();
  });

  port.onMessage.addListener(async (msg: { path?: string; method?: string; headers?: Record<string, string>; body?: string }) => {
    clearIdleTimer();
    if (!msg?.path || !isAllowedProxyPath(msg.path)) {
      port.postMessage({ type: "error", status: 400, error: "Disallowed SSE proxy path" });
      return;
    }

    const baseUrl = await getSwApiBase();
    try {
      const res = await fetch(`${baseUrl}${msg.path}`, {
        method: msg.method || "POST",
        headers: msg.headers ?? { "Content-Type": "application/json" },
        ...(msg.body !== undefined ? { body: msg.body } : {}),
        signal: abortController.signal,
      });

      if (!res.ok || !res.body) {
        port.postMessage({ type: "error", status: res.status, error: `HTTP ${res.status}` });
        try {
          port.disconnect();
        } catch {
          /* ignore */
        }
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (!abortController.signal.aborted) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split("\n\n");
        buffer = blocks.pop() ?? "";
        for (const block of blocks) {
          const line = block.split("\n").find((l) => l.startsWith("data:"));
          if (!line) continue;
          try {
            const parsed = JSON.parse(line.slice(5).trim());
            port.postMessage({ type: "frame", frame: parsed });
          } catch {
            /* skip partial frame */
          }
        }
      }
      port.postMessage({ type: "end" });
      try {
        port.disconnect();
      } catch {
        /* ignore */
      }
    } catch (err) {
      if (!abortController.signal.aborted) {
        port.postMessage({
          type: "error",
          status: 0,
          error: err instanceof Error ? err.message : "Stream failed",
        });
      }
      try {
        port.disconnect();
      } catch {
        /* ignore */
      }
    }
  });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== "object") return undefined;
  const msg = message as { type?: string };

  if (msg.type === "MINDSPACE_API_PROXY") {
    void (async () => {
      const baseUrl = await getSwApiBase();
      const proxyRes = await executeApiProxyRequest(message as ApiProxyRequest, {
        baseUrl,
      });
      if (proxyRes.ok) {
        void drainOfflineCaptures();
      }
      sendResponse(proxyRes);
    })();
    return true;
  }

  if (msg.type === "MINDSPACE_LIST_TABS") {
    void (async () => {
      try {
        const tabs = await chrome.tabs.query({ currentWindow: true });
        sendResponse({ ok: true, tabs: filterHttpTabs(tabs) });
      } catch {
        sendResponse({ ok: false, tabs: [] });
      }
    })();
    return true;
  }

  if (msg.type === "MINDSPACE_EXTRACT_TAB_TEXT") {
    const targetTabId = (message as { tabId?: number }).tabId;
    if (typeof targetTabId !== "number") {
      sendResponse({ ok: false });
      return undefined;
    }
    void (async () => {
      try {
        const tabInfo = await chrome.tabs.get(targetTabId);
        if (!isHttpOrHttpsUrl(tabInfo.url)) {
          sendResponse({ ok: false, error: "Unsupported tab URL" });
          return;
        }
        const results = await chrome.scripting.executeScript({
          target: { tabId: targetTabId },
          func: () => ({
            title: document.title || window.location.hostname,
            url: window.location.href,
            excerpt: (document.body?.innerText || "").replace(/\s+/g, " ").trim().slice(0, 4000),
          }),
        });
        const extracted = results?.[0]?.result;
        if (extracted && isHttpOrHttpsUrl(extracted.url)) {
          sendResponse({ ok: true, tab: extracted });
        } else {
          sendResponse({ ok: false });
        }
      } catch {
        sendResponse({ ok: false });
      }
    })();
    return true;
  }

  if (msg.type === "MINDSPACE_CAPTURE_VISIBLE_TAB") {
    void captureActiveTabPng(sender.tab?.windowId).then((screenshotDataUrl) =>
      sendResponse({ ok: true, screenshotDataUrl }),
    );
    return true;
  }

  if (msg.type === "MINDSPACE_SYNC_NOW") {
    void syncPendingQueue().then((res) => sendResponse({ ok: true, ...res }));
    return true;
  }

  if (msg.type === "MINDSPACE_GET_QUEUE_COUNT") {
    void getPendingCaptureCount().then((pending) => sendResponse({ ok: true, pending }));
    return true;
  }

  if (msg.type === "MINDSPACE_POPUP_TRIGGER") {
    const mode = (message as { mode?: "page" | "snip" }).mode || "page";
    void (async () => {
      const tab = await getActiveTab();
      if (!tab) {
        sendResponse({ ok: false });
        return;
      }
      const screenshotDataUrl = await captureActiveTabPng(tab.windowId);
      const res = await dispatchToggleWithInjection({
        tab,
        screenshotDataUrl,
        messageType: mode === "snip" ? "MINDSPACE_START_SNIP" : "MINDSPACE_TOGGLE_OVERLAY",
      });
      sendResponse({ ok: res.dispatched });
    })();
    return true;
  }

  return undefined;
});

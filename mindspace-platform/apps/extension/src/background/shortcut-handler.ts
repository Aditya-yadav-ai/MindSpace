export interface ChromeLike {
  runtime?: {
    getManifest?: () => {
      content_scripts?: Array<{ js?: string[] }>;
    };
  };
  tabs?: {
    sendMessage: (tabId: number, message: unknown) => Promise<unknown>;
  };
  scripting?: {
    executeScript: (details: { target: { tabId: number }; files: string[] }) => Promise<unknown>;
  };
}

export interface ShortcutKeyLike {
  altKey: boolean;
  shiftKey: boolean;
  key: string;
  code?: string;
  target?: {
    tagName?: string;
    isContentEditable?: boolean;
  } | null;
}

export function isEditableEventTarget(
  target?: { tagName?: string; isContentEditable?: boolean } | null,
): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;
  const tag = (target.tagName || "").toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

export function shouldHandleAltBShortcut(e: ShortcutKeyLike): boolean {
  if (!e.altKey || e.shiftKey) return false;
  if ((e.key || "").toLowerCase() !== "b" && e.code !== "KeyB") return false;
  return !isEditableEventTarget(e.target);
}

export function shouldHandleAltShiftBShortcut(e: ShortcutKeyLike): boolean {
  if (!e.altKey || !e.shiftKey) return false;
  if ((e.key || "").toLowerCase() !== "b" && e.code !== "KeyB") return false;
  return !isEditableEventTarget(e.target);
}

export async function dispatchToggleWithInjection(params: {
  tab: { id?: number | undefined; url?: string | undefined; windowId?: number | undefined };
  screenshotDataUrl?: string | undefined;
  messageType?: "MINDSPACE_TOGGLE_OVERLAY" | "MINDSPACE_START_SNIP";
  chromeApi?: ChromeLike;
}): Promise<{ dispatched: boolean; injected: boolean }> {
  const tabId = params.tab.id;
  if (tabId == null) {
    return { dispatched: false, injected: false };
  }

  const chromeApi =
    params.chromeApi ?? (typeof chrome !== "undefined" ? (chrome as unknown as ChromeLike) : undefined);
  if (!chromeApi?.tabs?.sendMessage) {
    return { dispatched: false, injected: false };
  }

  const msgType = params.messageType ?? "MINDSPACE_TOGGLE_OVERLAY";
  const message =
    msgType === "MINDSPACE_START_SNIP"
      ? { type: "MINDSPACE_START_SNIP", screenshotDataUrl: params.screenshotDataUrl }
      : {
          type: "MINDSPACE_TOGGLE_OVERLAY",
          mode: "page",
          screenshotDataUrl: params.screenshotDataUrl,
        };

  try {
    await chromeApi.tabs.sendMessage(tabId, message);
    return { dispatched: true, injected: false };
  } catch {
    // Tab may have been open before extension load/reload; inject built content script dynamically
    if (!chromeApi.scripting?.executeScript) {
      return { dispatched: false, injected: false };
    }

    const manifestScripts =
      chromeApi.runtime?.getManifest?.()?.content_scripts?.flatMap((cs) => cs.js ?? []) ?? [];
    const files = manifestScripts.length > 0 ? manifestScripts : ["src/content/index.tsx"];

    try {
      await chromeApi.scripting.executeScript({
        target: { tabId },
        files,
      });
      await chromeApi.tabs.sendMessage(tabId, message);
      return { dispatched: true, injected: true };
    } catch {
      return { dispatched: false, injected: true };
    }
  }
}

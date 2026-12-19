import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";

import {
  shouldHandleAltBShortcut,
  shouldHandleAltShiftBShortcut,
} from "../background/shortcut-handler.js";
import { attachHostKeyboardGuard } from "./keyboard-guard.js";
import { registerMindSpaceCleanup, type MindSpaceCleanupHost } from "./lifecycle.js";
import overlayCss from "./overlay.css?inline";
import { ShadowOverlay, type OverlayOpenRequest } from "./ShadowOverlay.js";

const HOST_ID = "mindspace-shadow-host";

type ShadowMountState = { container: HTMLElement; root: Root; host: HTMLElement };

function getShadowRootSingletonHost(): MindSpaceCleanupHost & {
  __mindspaceShadowRoot?: ShadowMountState;
} {
  return window as unknown as MindSpaceCleanupHost & { __mindspaceShadowRoot?: ShadowMountState };
}

function mountShadowRoot(): { mountNode: HTMLElement; shadow: ShadowRoot; host: HTMLElement } {
  const singletonHost = getShadowRootSingletonHost();
  const existing = document.getElementById(HOST_ID);
  if (existing && existing.shadowRoot) {
    const existingMount = existing.shadowRoot.getElementById("mindspace-shadow-root");
    if (existingMount && singletonHost.__mindspaceShadowRoot?.container === existingMount) {
      return {
        mountNode: existingMount,
        shadow: existing.shadowRoot,
        host: existing,
      };
    }
    // Remove orphaned Shadow DOM container from a prior extension reload so createRoot stays pristine
    existing.remove();
  }

  const host = document.createElement("div");
  host.id = HOST_ID;
  document.documentElement.appendChild(host);

  const shadow = host.attachShadow({ mode: "open" });

  // Inject isolated Tailwind styles via Constructable Stylesheets so host CSS never collides
  if ("adoptedStyleSheets" in shadow && typeof CSSStyleSheet !== "undefined") {
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(overlayCss);
      shadow.adoptedStyleSheets = [sheet];
    } catch {
      const style = document.createElement("style");
      style.textContent = overlayCss;
      shadow.appendChild(style);
    }
  } else {
    const style = document.createElement("style");
    style.textContent = overlayCss;
    shadow.appendChild(style);
  }

  const mountNode = document.createElement("div");
  mountNode.id = "mindspace-shadow-root";
  shadow.appendChild(mountNode);

  return { mountNode, shadow, host };
}

function captureCurrentSelectionText(): string | undefined {
  try {
    const sel = window.getSelection()?.toString()?.trim();
    return sel && sel.length >= 2 ? sel.slice(0, 4000) : undefined;
  } catch {
    return undefined;
  }
}

function ContentController({ shadowHost }: { shadowHost: HTMLElement }) {
  const [request, setRequest] = useState<OverlayOpenRequest>({ kind: "closed" });
  const requestKindRef = useRef<OverlayOpenRequest["kind"]>("closed");
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const lastToggleAtRef = useRef<number>(0);

  useEffect(() => {
    requestKindRef.current = request.kind;
  }, [request.kind]);

  function openWithFocusSave(next: OverlayOpenRequest) {
    if (requestKindRef.current === "closed" && document.activeElement instanceof HTMLElement) {
      previousFocusRef.current = document.activeElement;
    }
    const enriched =
      next.kind === "overlay" && !next.selectedText
        ? { ...next, selectedText: captureCurrentSelectionText() }
        : next;
    requestKindRef.current = enriched.kind;
    setRequest(enriched);
  }

  function closeWithFocusRestore() {
    requestKindRef.current = "closed";
    setRequest({ kind: "closed" });
    previousFocusRef.current?.focus?.();
    previousFocusRef.current = null;
  }

  function toggleOverlay(screenshotDataUrl?: string) {
    const now = Date.now();
    if (now - lastToggleAtRef.current < 400) {
      return;
    }
    lastToggleAtRef.current = now;
    if (requestKindRef.current !== "closed") {
      closeWithFocusRestore();
      return;
    }
    openWithFocusSave({
      kind: "overlay",
      mode: "page",
      screenshotDataUrl,
      selectedText: captureCurrentSelectionText(),
    });
  }

  useEffect(() => {
    const listener = (message: unknown) => {
      if (!message || typeof message !== "object") return;
      const msg = message as {
        type?: string;
        mode?: "page" | "region_snip";
        screenshotDataUrl?: string;
      };
      if (msg.type === "MINDSPACE_TOGGLE_OVERLAY") {
        toggleOverlay(msg.screenshotDataUrl);
      } else if (msg.type === "MINDSPACE_OPEN_OVERLAY") {
        openWithFocusSave({
          kind: "overlay",
          mode: msg.mode || "page",
          screenshotDataUrl: msg.screenshotDataUrl,
        });
      } else if (msg.type === "MINDSPACE_START_SNIP") {
        openWithFocusSave({
          kind: "snip",
          rawScreenshot: msg.screenshotDataUrl,
        });
      }
    };

    chrome.runtime?.onMessage?.addListener(listener);

    const triggerCaptureAndToggle = () => {
      const now = Date.now();
      if (now - lastToggleAtRef.current < 400) {
        return;
      }
      lastToggleAtRef.current = now;

      if (requestKindRef.current !== "closed") {
        closeWithFocusRestore();
        return;
      }
      const capturedSelection = captureCurrentSelectionText();
      if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
        let settled = false;
        const fallbackTimer = setTimeout(() => {
          if (settled) return;
          settled = true;
          openWithFocusSave({
            kind: "overlay",
            mode: "page",
            selectedText: capturedSelection,
          });
        }, 700);
        try {
          chrome.runtime.sendMessage(
            { type: "MINDSPACE_CAPTURE_VISIBLE_TAB" },
            (res?: { screenshotDataUrl?: string }) => {
              void chrome.runtime.lastError;
              if (settled) return;
              settled = true;
              clearTimeout(fallbackTimer);
              openWithFocusSave({
                kind: "overlay",
                mode: "page",
                screenshotDataUrl: res?.screenshotDataUrl,
                selectedText: capturedSelection,
              });
            },
          );
        } catch {
          if (!settled) {
            settled = true;
            clearTimeout(fallbackTimer);
            openWithFocusSave({
              kind: "overlay",
              mode: "page",
              selectedText: capturedSelection,
            });
          }
        }
      } else {
        openWithFocusSave({
          kind: "overlay",
          mode: "page",
          selectedText: capturedSelection,
        });
      }
    };

    // Host keyboard guard isolates typing inside Shadow DOM (e.g. YouTube Space/k) while handling Esc & Alt+B
    const detachGuard = attachHostKeyboardGuard(
      shadowHost,
      () => requestKindRef.current !== "closed",
      (kind) => {
        if (kind === "escape") {
          closeWithFocusRestore();
        } else if (kind === "alt_b") {
          triggerCaptureAndToggle();
        }
      },
    );

    const onAltShiftKeyDown = (e: KeyboardEvent) => {
      const eventLike = {
        altKey: e.altKey,
        shiftKey: e.shiftKey,
        key: e.key,
        target:
          e.target instanceof HTMLElement
            ? { tagName: e.target.tagName, isContentEditable: e.target.isContentEditable }
            : null,
      };
      if (shouldHandleAltShiftBShortcut(eventLike)) {
        e.preventDefault();
        if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
          chrome.runtime.sendMessage(
            { type: "MINDSPACE_CAPTURE_VISIBLE_TAB" },
            (res?: { screenshotDataUrl?: string }) => {
              openWithFocusSave({ kind: "snip", rawScreenshot: res?.screenshotDataUrl });
            },
          );
        } else {
          openWithFocusSave({ kind: "snip" });
        }
      } else if (shouldHandleAltBShortcut(eventLike) && requestKindRef.current === "closed") {
        e.preventDefault();
        triggerCaptureAndToggle();
      }
    };

    window.addEventListener("keydown", onAltShiftKeyDown);
    shadowHost.dataset["mindspaceReady"] = "1";

    const teardown = () => {
      delete shadowHost.dataset["mindspaceReady"];
      chrome.runtime?.onMessage?.removeListener(listener);
      detachGuard();
      window.removeEventListener("keydown", onAltShiftKeyDown);
    };

    registerMindSpaceCleanup(getShadowRootSingletonHost(), teardown);
    return teardown;
  }, [shadowHost]);

  return (
    <ShadowOverlay
      request={request}
      onRequestChange={setRequest}
      onRestoreHostFocus={() => {
        previousFocusRef.current?.focus?.();
        previousFocusRef.current = null;
      }}
    />
  );
}

const rootHost = getShadowRootSingletonHost();
const { mountNode, host: shadowHostEl } = mountShadowRoot();
if (!rootHost.__mindspaceShadowRoot || rootHost.__mindspaceShadowRoot.container !== mountNode) {
  rootHost.__mindspaceCleanup?.();
  rootHost.__mindspaceShadowRoot = {
    container: mountNode,
    host: shadowHostEl,
    root: createRoot(mountNode),
  };
}
rootHost.__mindspaceShadowRoot.root.render(
  <StrictMode>
    <ContentController shadowHost={rootHost.__mindspaceShadowRoot.host} />
  </StrictMode>,
);

export interface GuardableKeyEvent {
  key: string;
  code?: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  preventDefault?: () => void;
  stopPropagation: () => void;
  stopImmediatePropagation?: () => void;
}

export function isAltBToggleEvent(e: Pick<GuardableKeyEvent, "altKey" | "ctrlKey" | "metaKey" | "key" | "code">): boolean {
  return (
    e.altKey &&
    !e.ctrlKey &&
    !e.metaKey &&
    (e.key.toLowerCase() === "b" || e.code === "KeyB")
  );
}

/**
 * Isolates typing inside the MindSpace Shadow DOM from host page keyboard shortcuts
 * (e.g. YouTube Space/k play-pause, GitHub shortcuts) while allowing Esc and Alt+B cleanly.
 */
export function handleOverlayKeyEvent(
  e: GuardableKeyEvent,
  opts: {
    insideOverlay: boolean;
    onClose?: (() => void) | undefined;
  },
): void {
  if (!opts.insideOverlay) return;

  if (isAltBToggleEvent(e)) {
    return;
  }

  if (e.key === "Escape") {
    e.preventDefault?.();
    e.stopPropagation();
    e.stopImmediatePropagation?.();
    opts.onClose?.();
    return;
  }

  // Stop bubbling outward to host document/window listeners while keeping target input intact
  e.stopPropagation();
  e.stopImmediatePropagation?.();
}

export function isFocusInsideMindSpaceHost(host: HTMLElement | null): boolean {
  if (!host || typeof document === "undefined") return false;
  const active = document.activeElement;
  if (!active) return false;
  return active === host || Boolean(host.shadowRoot?.activeElement);
}

/**
 * Attaches bubble-phase guards on #mindspace-shadow-host (stopping Spacebar / typing shortcuts
 * from reaching document/window) and capture-phase Esc / Alt+B handling on window.
 */
export function attachHostKeyboardGuard(
  host: HTMLElement,
  getIsOpen: () => boolean,
  onToggleOrClose: (kind: "escape" | "alt_b") => void,
): () => void {
  const events: Array<"keydown" | "keyup" | "keypress"> = ["keydown", "keyup", "keypress"];

  const onHostBubbleEvent = (e: KeyboardEvent) => {
    if (!getIsOpen()) return;
    handleOverlayKeyEvent(e, {
      insideOverlay: true,
      onClose: e.type === "keydown" ? () => onToggleOrClose("escape") : undefined,
    });
  };

  const onWindowCaptureKeyDown = (e: KeyboardEvent) => {
    if (!getIsOpen()) return;
    const inside = isFocusInsideMindSpaceHost(host);

    if (isAltBToggleEvent(e)) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      onToggleOrClose("alt_b");
      return;
    }

    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      onToggleOrClose("escape");
      return;
    }

    if (!inside) return;
  };

  for (const evt of events) {
    host.addEventListener(evt, onHostBubbleEvent, false);
    host.shadowRoot?.addEventListener(evt, onHostBubbleEvent as EventListener, false);
  }
  window.addEventListener("keydown", onWindowCaptureKeyDown, true);

  return () => {
    for (const evt of events) {
      host.removeEventListener(evt, onHostBubbleEvent, false);
      host.shadowRoot?.removeEventListener(evt, onHostBubbleEvent as EventListener, false);
    }
    window.removeEventListener("keydown", onWindowCaptureKeyDown, true);
  };
}

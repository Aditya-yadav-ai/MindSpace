export type PaletteKeyAction =
  | { type: "toggle" }
  | { type: "close" }
  | { type: "next"; nextIndex: number }
  | { type: "prev"; nextIndex: number }
  | { type: "select" }
  | { type: "noop" };

/**
 * Pure keyboard dispatcher for the global Command Palette so Escape, ArrowDown,
 * ArrowUp, and Enter behave deterministically regardless of focused element.
 */
export function resolveCommandPaletteKeyAction(params: {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  open: boolean;
  activeIndex: number;
  itemCount: number;
}): PaletteKeyAction {
  if ((params.metaKey || params.ctrlKey) && params.key.toLowerCase() === "k") {
    return { type: "toggle" };
  }
  if (!params.open) {
    return { type: "noop" };
  }
  if (params.key === "Escape") {
    return { type: "close" };
  }
  if (params.key === "ArrowDown") {
    const nextIndex = params.itemCount > 0 ? (params.activeIndex + 1) % params.itemCount : 0;
    return { type: "next", nextIndex };
  }
  if (params.key === "ArrowUp") {
    const nextIndex =
      params.itemCount > 0 ? (params.activeIndex - 1 + params.itemCount) % params.itemCount : 0;
    return { type: "prev", nextIndex };
  }
  if (params.key === "Enter") {
    return { type: "select" };
  }
  return { type: "noop" };
}

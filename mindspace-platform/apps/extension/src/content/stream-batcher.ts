export type RafFrameScheduler = {
  requestFrame: (cb: (timestamp: number) => void) => number;
  cancelFrame: (id: number) => void;
};

const defaultScheduler: RafFrameScheduler = {
  requestFrame: (cb) =>
    typeof requestAnimationFrame === "function"
      ? requestAnimationFrame(cb)
      : (setTimeout(() => cb(Date.now()), 16) as unknown as number),
  cancelFrame: (id) => {
    if (typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(id);
    } else {
      clearTimeout(id as unknown as ReturnType<typeof setTimeout>);
    }
  },
};

/** Coalesces rapid SSE token deltas into at most one React state update per animation frame. */
export function createRafStreamBatcher(
  onFlush: (accumulatedText: string) => void,
  scheduler: RafFrameScheduler = defaultScheduler,
) {
  let buffer = "";
  let frameId: number | null = null;
  let disposed = false;

  const flushNow = () => {
    frameId = null;
    if (!disposed) {
      onFlush(buffer);
    }
  };

  return {
    push(delta: string) {
      if (disposed || !delta) return;
      buffer += delta;
      if (frameId === null) {
        frameId = scheduler.requestFrame(() => {
          flushNow();
        });
      }
    },
    reset() {
      buffer = "";
      if (frameId !== null) {
        scheduler.cancelFrame(frameId);
        frameId = null;
      }
    },
    getValue() {
      return buffer;
    },
    dispose() {
      disposed = true;
      if (frameId !== null) {
        scheduler.cancelFrame(frameId);
        frameId = null;
      }
    },
  };
}

/** Keeps conversation history strictly bounded to avoid unbounded DOM/memory growth. */
export function capMessageHistory<T>(messages: T[], maxItems = 30): T[] {
  if (messages.length <= maxItems) return messages;
  return messages.slice(messages.length - maxItems);
}

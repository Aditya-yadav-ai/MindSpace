export interface MindSpaceCleanupHost {
  __mindspaceCleanup?: (() => void) | undefined;
}

/**
 * Runs any prior teardown callback before registering the active cleanup function,
 * guaranteeing at most one live listener/observer set across extension reloads.
 */
export function registerMindSpaceCleanup(
  host: MindSpaceCleanupHost,
  cleanup: () => void,
): void {
  try {
    host.__mindspaceCleanup?.();
  } catch {
    /* keep mounting even if stale cleanup failed */
  }
  host.__mindspaceCleanup = () => {
    try {
      cleanup();
    } finally {
      if (host.__mindspaceCleanup) {
        host.__mindspaceCleanup = undefined;
      }
    }
  };
}

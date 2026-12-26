// Browser-only scheduling. The callback reads existing state; it never approves payments.
export type PollHost = {
  visible: () => boolean;
  schedule: (callback: () => void, ms: number) => () => void;
  subscribe: (callback: () => void) => () => void;
};

function browserHost(): PollHost {
  return {
    visible: () => document.visibilityState === "visible",
    schedule(callback, ms) {
      const id = window.setTimeout(callback, ms);
      return () => window.clearTimeout(id);
    },
    subscribe(callback) {
      document.addEventListener("visibilitychange", callback);
      window.addEventListener("focus", callback);
      window.addEventListener("online", callback);
      return () => {
        document.removeEventListener("visibilitychange", callback);
        window.removeEventListener("focus", callback);
        window.removeEventListener("online", callback);
      };
    },
  };
}

// No fixed time limit while a payment is pending. Pause in the background,
// refresh when the browser becomes visible, and avoid concurrent requests.
export function startVisiblePolling(
  refresh: (signal: AbortSignal) => Promise<void>,
  intervalMs = 5000,
  host: PollHost = browserHost(),
) {
  const controller = new AbortController();
  let cancelTimer: (() => void) | undefined;
  let running = false;
  function clearTimer() {
    cancelTimer?.();
    cancelTimer = undefined;
  }
  async function run() {
    clearTimer();
    if (controller.signal.aborted || !host.visible() || running) return;
    running = true;
    try {
      await refresh(controller.signal);
    } catch { /* Manual refresh remains available after network errors. */ }
    finally {
      running = false;
      if (!controller.signal.aborted && host.visible())
        cancelTimer = host.schedule(trigger, intervalMs);
    }
  }
  function trigger() { void run(); }
  const unsubscribe = host.subscribe(trigger);
  trigger();
  return () => {
    controller.abort();
    clearTimer();
    unsubscribe();
  };
}

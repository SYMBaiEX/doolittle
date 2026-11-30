import type { Event } from "electron";

interface DesktopQuitOptions {
  stopOwnedRuntimes(): Promise<void>;
  holdRuntimeStarts?(): () => void;
  afterStopped(): Promise<void>;
  setQuitting(quitting: boolean): void;
  quit(): void;
  onFailure(): void;
  /** Bounded wait for runtime confirmation before quitting anyway. */
  runtimeStopTimeoutMs?: number;
  onStopTimeout?(): void;
}

const DEFAULT_RUNTIME_STOP_TIMEOUT_MS = 10_000;

/**
 * Keep the parent alive until every owned runtime has confirmed its exit —
 * but never forever. An unconfirmed stop degrades to a bounded wait and the
 * quit proceeds: an application that cannot quit strands update installs
 * (the installer aborts while any instance is alive) and traps the user in
 * a process they can only force-kill, which is worse for saved data than a
 * degraded shutdown. Workers that lose their host exit on their own.
 */
export function createDesktopQuitHandler(options: DesktopQuitOptions) {
  let allowQuit = false;
  let pending: Promise<void> | undefined;
  const timeoutMs =
    options.runtimeStopTimeoutMs ?? DEFAULT_RUNTIME_STOP_TIMEOUT_MS;
  return (event: Pick<Event, "preventDefault">): Promise<void> => {
    if (allowQuit) return Promise.resolve();
    event.preventDefault();
    if (pending) return pending;
    const releaseRuntimeStarts = options.holdRuntimeStarts?.();
    options.setQuitting(true);
    const boundedStop = Promise.race([
      Promise.resolve()
        .then(() => options.stopOwnedRuntimes())
        .then(() => "stopped" as const),
      new Promise<"timedout">((resolvePromise) => {
        const timer = setTimeout(() => resolvePromise("timedout"), timeoutMs);
        timer.unref?.();
      }),
    ]);
    pending = boundedStop.then(
      async (outcome) => {
        if (outcome === "timedout") options.onStopTimeout?.();
        try {
          await options.afterStopped();
        } catch {
          // Electron owns any remaining window resources after runtime exit.
          console.warn("Doolittle could not finish desktop UI cleanup.");
        }
        allowQuit = true;
        options.quit();
      },
      () => {
        releaseRuntimeStarts?.();
        options.setQuitting(false);
        options.onFailure();
      },
    );
    // The timeout path resolves the same promise either way; finally is shared.
    pending = pending.finally(() => {
      pending = undefined;
    });
    return pending;
  };
}

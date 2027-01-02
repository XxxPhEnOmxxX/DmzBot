export interface GracefulShutdownOptions {
  cleanup: ReadonlyArray<() => void | Promise<void>>;
  exit: (code: number) => void;
  /** After the cleanup, within the same deadline: what is still being answered. */
  last?: () => Promise<void>;
  timeoutMs?: number;
}

/** Above the engines' kill path (engine-stop.ts: 0.5 s after end of input, 1.5 s after SIGTERM, 1 s after SIGKILL) and the
 * browsers' close (4 s, then their process trees): engines lead sessions of their own and nothing else stops them. Below the
 * desktop app's wait for the server (electron/main.mjs) and Docker's default 10 s stop timeout, with the 1 s log flush. */
export const SHUTDOWN_DEADLINE_MS = 8_000;

/** A wedged provider cannot keep the child alive, and a normal stop clears browser capabilities so no turn bearer outlives it. */
export function createGracefulShutdown({
  cleanup,
  exit,
  last,
  timeoutMs = SHUTDOWN_DEADLINE_MS,
}: GracefulShutdownOptions): (code?: number) => void {
  let started = false;
  /** `code`: what the process exits with once closed (server/crash-guard.ts passes CRASH_EXIT_CODE); 0 by default. */
  return (code = 0) => {
    if (started) return;
    started = true;

    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, timeoutMs);
      timer.unref?.();
    });
    const settled = Promise.allSettled(cleanup.map((job) => Promise.resolve().then(job)))
      .then(() => last?.());

    void Promise.race([settled, deadline]).finally(() => {
      if (timer) clearTimeout(timer);
      exit(code);
    });
  };
}

/** The longest a stopping server waits for the requests it is still answering. */
export const OPEN_WRITES_MS = 2_000;

/** The requests that change something and have no answer yet. A server that exits under one leaves who sent it not knowing
 * whether it was taken. Reads are left out: an event stream never ends. */
export function createOpenWrites() {
  const open = new Set<object>(), idle = new Set<() => void>();
  return {
    track(method: string | undefined, answer: { once(event: "close", done: () => void): unknown }): void {
      if (method === "GET" || method === "HEAD" || method === "OPTIONS") return;
      open.add(answer);
      answer.once("close", () => { open.delete(answer); if (!open.size) for (const done of idle) done(); });
    },
    /** Once none is open, or after `ms`. */
    answered: (ms: number = OPEN_WRITES_MS): Promise<void> => !open.size ? Promise.resolve() : new Promise<void>((resolve) => {
      const done = () => { clearTimeout(timer); idle.delete(done); resolve(); }, timer = setTimeout(done, ms);
      idle.add(done);
    }),
  };
}

/** One that does not close keeps neither the others open nor the process alive. */
export function closeEach(closes: Record<string, () => void>): void {
  for (const [name, close] of Object.entries(closes)) {
    try { close(); } catch (error) { console.error(`shutdown: ${name} did not close (${error instanceof Error ? error.message : String(error)})`); }
  }
}

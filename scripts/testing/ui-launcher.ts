import type { ChildProcess } from "node:child_process";
import { onTestFinished } from "vitest";
import { waitForExit } from "../../server/testing/cleanup.ts";

/** Call right after spawning `ui launch`, inside the test: the launcher, its Vite, its server and its browser stop when
 * this attempt ends, however it ends. A launcher with an IPC channel is asked, as Windows has no signals. */
export function stopAfterTest(child: ChildProcess): void {
  onTestFinished(async () => {
    const asked = child.connected;
    if (asked) child.send("stop");
    await waitForExit(child, { ...(asked ? {} : { signal: "SIGINT" as const }), graceMs: 30_000 });
  }, 60_000);
}

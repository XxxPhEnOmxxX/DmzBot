// An engine started ahead of a message, as an e2e sees it from outside: ready once it answered the server's first
// request, and, when a message did not run in it, what tells why.
import { existsSync, readFileSync } from "node:fs";
import { expect } from "vitest";

export interface EngineLaunch { pid: number; argv: string[] }

/** `probeLog`: the fake's FAKE_CLAUDE_PROBE_LOG, where each process says it answered. */
export async function engineReady(probeLog: string, pid: number, timeout = 30_000): Promise<void> {
  await expect.poll(() => existsSync(probeLog) && readFileSync(probeLog, "utf8").split("\n").includes(`init ${pid}`), { timeout, interval: 50, message: "the engine started ahead became ready" }).toBe(true);
}

const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

/** Read right before the message and after its answer. It names only options, whose values may be secret. */
export function engineFate(ahead: EngineLaunch, aliveBefore: boolean, launches: readonly EngineLaunch[]): string {
  const other = launches.at(-1)!, differs = new Set<string>();
  if (other.pid !== ahead.pid) for (let at = 0; at < Math.max(other.argv.length, ahead.argv.length); at++) {
    if (other.argv[at] === ahead.argv[at]) continue;
    const option = other.argv.slice(0, at + 1).findLast((one) => one.startsWith("--"));
    differs.add(option?.split("=")[0] ?? "a value before any option");
  }
  return `her message ran in it (the engine started ahead was ${aliveBefore ? "up" : "gone"} before the message and is ${alive(ahead.pid) ? "up" : "gone"} now; the last launch differs in: ${[...differs].join(", ") || "nothing"})`;
}

export const engineUp = alive;

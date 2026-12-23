// An engine started ahead of a message, as an e2e sees it from outside: ready once it answered the server's first
// request, and, when a message did not run in it, what tells why.
import { existsSync, readFileSync } from "node:fs";
import { expect } from "vitest";

export interface EngineLaunch { pid: number; argv: string[] }

/** `file`: the fake's FAKE_CLAUDE_LAUNCHES. The engines of conversations alone: a title, written in the background after
 * a conversation's first answer, and a sign-in check also speak stream-json, and start whenever they are due. */
export function engineLaunches(file: string): EngineLaunch[] {
  return (existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as EngineLaunch) : [])
    .filter(({ argv }) => argv.includes("--input-format") && !argv.includes("--no-session-persistence"));
}

/** `probeLog`: the fake's FAKE_CLAUDE_PROBE_LOG, where each process says it answered. */
export async function engineReady(probeLog: string, pid: number, timeout = 30_000): Promise<void> {
  await expect.poll(() => existsSync(probeLog) && readFileSync(probeLog, "utf8").split("\n").includes(`init ${pid}`), { timeout, interval: 50, message: "the engine started ahead became ready" }).toBe(true);
}

const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

/** Each option with what follows it. */
const options = (argv: readonly string[]) => {
  const found = new Map<string, string>();
  let option = "";
  for (const one of argv) {
    if (one.startsWith("--")) option = one.split("=")[0]!;
    found.set(option, `${found.get(option) ?? ""}\n${one}`);
  }
  return found;
};

/** Read right before the message and after its answer. It names only options, whose values may be secret. */
export function engineFate(ahead: EngineLaunch, aliveBefore: boolean, launches: readonly EngineLaunch[]): string {
  const mine = options(ahead.argv), last = options(launches.at(-1)!.argv);
  const differs = [...new Set([...mine.keys(), ...last.keys()])].filter((option) => mine.get(option) !== last.get(option));
  return `her message ran in it (the engine started ahead was ${aliveBefore ? "up" : "gone"} before the message and is ${alive(ahead.pid) ? "up" : "gone"} now; the last launch differs in: ${differs.join(", ") || "nothing"})`;
}

export const engineUp = alive;

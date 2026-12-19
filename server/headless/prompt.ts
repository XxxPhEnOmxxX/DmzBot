import { createInterface } from "node:readline/promises";

import type { HeadlessIo } from "./output.ts";

/** A person can answer: both ends are a terminal. A pipe, CI or another agent is not. */
export function terminalPresent(): boolean {
  return process.stdin.isTTY === true && process.stderr.isTTY === true;
}

/** Asks on stderr, so stdout stays the command's result; only "y" or "yes" is a yes. */
export async function askOnTerminal(question: string, io: HeadlessIo): Promise<boolean> {
  const lines = createInterface({ input: process.stdin, output: process.stderr, terminal: true });
  try {
    const answer = await lines.question(`${question} [y/N] `);
    return /^y(?:es)?$/i.test(answer.trim());
  } catch {
    io.err("");
    return false;
  } finally {
    lines.close();
  }
}

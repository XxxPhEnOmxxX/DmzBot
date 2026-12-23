import type { Asked, CaseResult, RunResult, Tokens } from "./types.ts";

export function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

export const askedLine = ({ bot, question }: Asked): string => `${bot} perguntou à pessoa: ${question}`;

/** A case passes only when every repetition did; its numbers are the medians. */
export function aggregate(id: string, runs: RunResult[]): CaseResult {
  const passes = runs.filter((run) => run.passed).length;
  const of = (pick: (run: RunResult) => number) => median(runs.map(pick));
  const tokens = (key: keyof Tokens) => of((run) => run.tokens[key]);
  return {
    id,
    passed: runs.length > 0 && passes === runs.length,
    passRate: runs.length ? passes / runs.length : 0,
    runs,
    median: {
      turns: of((run) => run.turns), steps: of((run) => run.steps), latencyMs: of((run) => run.latencyMs), costUsd: of((run) => run.costUsd ?? 0),
      tokens: { fresh: tokens("fresh"), written: tokens("written"), read: tokens("read"), output: tokens("output") },
    },
  };
}

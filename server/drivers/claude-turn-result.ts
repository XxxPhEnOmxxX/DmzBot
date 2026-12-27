/** One native `result` frame. A steer sent after the turn's last model call runs as the CLI's next
 * native turn, so one logical turn can span several. */
export interface NativeTurnResult {
  ok: boolean;
  stopReason: string | null;
  cost: number | null;
  usage?: { input: number; output: number; cachedInput?: number };
  unsent?: true;
}

/** Merges native turns into one logical turn. Cost takes the latest figure: total_cost_usd is
 * "cumulative across turns in streaming-input sessions … read the latest result rather than
 * summing" (2.1.282). */
export function sumNativeTurnResults(earlier: NativeTurnResult | null, latest: NativeTurnResult): NativeTurnResult {
  if (!earlier) return latest;
  const usage = earlier.usage && latest.usage
    ? {
        input: earlier.usage.input + latest.usage.input,
        output: earlier.usage.output + latest.usage.output,
        ...(earlier.usage.cachedInput !== undefined || latest.usage.cachedInput !== undefined
          ? { cachedInput: (earlier.usage.cachedInput ?? 0) + (latest.usage.cachedInput ?? 0) }
          : {}),
      }
    : latest.usage ?? earlier.usage;
  return {
    ok: earlier.ok && latest.ok,
    stopReason: latest.stopReason ?? earlier.stopReason,
    cost: latest.cost ?? earlier.cost,
    ...(usage ? { usage } : {}),
    ...(earlier.unsent && latest.unsent ? { unsent: true as const } : {}),
  };
}

/** A native result's `usage` as turn.completed carries it: input counts fresh, cache-read and cache-write tokens. */
export function nativeTurnUsage(usage: Record<string, number | null | undefined>): NonNullable<NativeTurnResult["usage"]> {
  return {
    input: (usage.input_tokens || 0) + (usage.cache_read_input_tokens || 0) + (usage.cache_creation_input_tokens || 0),
    output: usage.output_tokens || 0,
    ...(typeof usage.cache_read_input_tokens === "number" ? { cachedInput: usage.cache_read_input_tokens } : {}),
  };
}

/** The model calls no `result` frame has counted yet, one entry per message id. */
export type CallUsages = Map<unknown, NonNullable<NativeTurnResult["usage"]>>;

/** Keeps a call's latest report; its frames repeat the output count of its start, so output never goes down. */
export function noteCallUsage(calls: CallUsages, event: { itemId?: string; input: number; output: number; cachedInput?: number; cacheWrite?: number }): void {
  const key = event.itemId ?? Symbol();
  calls.set(key, {
    input: event.input + (event.cacheWrite ?? 0),
    output: Math.max(calls.get(key)?.output ?? 0, event.output),
    ...(event.cachedInput === undefined ? {} : { cachedInput: event.cachedInput }),
  });
}

/** A turn cut before its final result: the held results' totals plus the calls made since. */
export function cutTurnUsage(held: NativeTurnResult | null, calls: CallUsages | undefined): NativeTurnResult["usage"] {
  let total = held;
  for (const usage of calls?.values() ?? []) total = sumNativeTurnResults(total, { ok: true, stopReason: null, cost: null, usage });
  return total?.usage;
}

// What the connected app named as an automation's source answered during a run (spec 2026-12-27-97, section 2 and U2). Kept
// in memory while the run is open, and only the whole values that are phones.
// Security invariants: once the run called anything that is not a lookup in the source's app, that source proves nothing
// more in the run, so the bot cannot write a number there, whole or in pieces, and read it back; only a successful answer of
// the source tool itself counts.
import { RUNS_ANYTHING } from "../composio-lookup.ts";
import { isPhoneValue } from "./messenger-source.ts";

export interface ToolSourceDeps {
  /** Whether this automation's mandate names a connected app as its source: nothing is watched or kept for any other. */
  wanted(automation: string): boolean;
  /** Whether the run is still open. */
  alive(run: string): boolean;
  /** Whether calling this tool only looks something up (composio-lookup.ts). */
  lookup(tool: string): Promise<boolean>;
  /** The app a tool belongs to. */
  app(tool: string): string;
}

type Call = { slug: string; arguments?: unknown };
export interface WatchedRun {
  /** Before the calls of a tool call leave. */
  asked(calls: readonly Call[]): Promise<void>;
  /** What came back from that call. */
  answered(outer: unknown, calls: readonly Call[], status: number, bytes: Uint8Array, contentType: string): void;
}

const EVERY_APP = "*", MAX_READ = 2_000_000, MAX_DEPTH = 12, MAX_VALUES = 5_000;
type Frame = { error?: unknown; result?: { isError?: unknown; content?: unknown; structuredContent?: unknown } };
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

function frameOf(text: string, contentType: string): Frame | null {
  const read = (raw: string): Frame | null => {
    try { const frame: unknown = JSON.parse(raw); return isRecord(frame) && ("result" in frame || "error" in frame) ? frame as Frame : null; } catch { return null; }
  };
  if (!contentType.toLowerCase().includes("text/event-stream")) return read(text);
  for (const line of text.split(/\r?\n/).reverse()) {
    const frame = line.startsWith("data:") ? read(line.slice(5)) : null;
    if (frame) return frame;
  }
  return null;
}

/** Every string and number in a value, but for what is said under `error`. */
function leaves(value: unknown, out: unknown[], depth = 0): unknown[] {
  if (depth > MAX_DEPTH || out.length > MAX_VALUES) return out;
  if (typeof value === "string" || typeof value === "number") out.push(value);
  else if (Array.isArray(value)) for (const item of value) leaves(item, out, depth + 1);
  else if (isRecord(value)) for (const [key, item] of Object.entries(value)) if (key !== "error") leaves(item, out, depth + 1);
  return out;
}

/** The part of one answer that each tool of the call gave, and only of what succeeded. */
function partsOf(outer: unknown, payload: unknown, calls: readonly Call[]): { slug: string; data: unknown }[] {
  if (!isRecord(payload) || payload.successful === false) return [];
  // Only the multi-execute answers one result per tool: in any other tool's answer, `results` is that tool's own words.
  const results = outer === "COMPOSIO_MULTI_EXECUTE_TOOL" && isRecord(payload.data) ? payload.data.results : undefined;
  if (Array.isArray(results)) {
    return results.flatMap((item) => {
      if (!isRecord(item)) return [];
      const slug = typeof item.tool_slug === "string" ? item.tool_slug : calls.length === 1 ? calls[0]!.slug : "";
      const response = isRecord(item.response) ? item.response : item;
      // A slug nobody called is some answer's own words.
      return !calls.some((call) => call.slug === slug) || response.successful === false || response.error ? [] : [{ slug, data: response.data ?? response }];
    });
  }
  // Several tools and no result of each: nothing says which gave what.
  return calls.length === 1 && !payload.error ? [{ slug: calls[0]!.slug, data: payload.data ?? payload }] : [];
}

export function createToolSource(deps: ToolSourceDeps) {
  const runs = new Map<string, { changed: Set<string>; blocked: Set<string>; values: Map<string, unknown[]> }>();
  const prune = () => { for (const id of runs.keys()) if (!deps.alive(id)) runs.delete(id); };
  const of = (id: string) => runs.get(id) ?? runs.set(id, { changed: new Set(), blocked: new Set(), values: new Map() }).get(id)!;

  return {
    /** The run behind a turn that is about to call a connected app; null when there is nothing to watch. */
    watch(run: { id: string; channel: string } | null): WatchedRun | null {
      prune();
      if (!run || !deps.wanted(run.channel)) return null;
      const kept = of(run.id);
      return {
        async asked(calls) {
          for (const { slug } of calls) {
            if (RUNS_ANYTHING.has(slug)) kept.changed.add(EVERY_APP);
            else if (!(await deps.lookup(slug))) kept.changed.add(deps.app(slug));
          }
        },
        answered(outer, calls, status, bytes, contentType) {
          if (status < 200 || status >= 300) return;
          const frame = frameOf(Buffer.from(bytes.subarray(0, MAX_READ)).toString("utf8"), contentType), result = frame?.result;
          if (!result || frame!.error !== undefined || result.isError === true) return;
          const payloads: unknown[] = [result.structuredContent];
          for (const item of Array.isArray(result.content) ? result.content : []) {
            if (isRecord(item) && item.type === "text" && typeof item.text === "string") try { payloads.push(JSON.parse(item.text)); } catch {}
          }
          for (const { slug, data } of payloads.flatMap((payload) => partsOf(outer, payload, calls))) {
            if (kept.changed.has(EVERY_APP) || kept.changed.has(deps.app(slug))) {
              kept.blocked.add(slug);
              continue;
            }
            const found = leaves(data, []).filter(isPhoneValue);
            if (found.length) kept.values.set(slug, [...(kept.values.get(slug) ?? []), ...found].slice(-MAX_VALUES));
          }
        },
      };
    },
    /** What the run holds from that tool; nothing once it ended. */
    values(run: string, tool: string): readonly unknown[] {
      prune();
      return runs.get(run)?.values.get(tool) ?? [];
    },
    /** Whether an answer of that tool was left out because the run had changed its app. */
    changed(run: string, tool: string): boolean {
      prune();
      return runs.get(run)?.blocked.has(tool) ?? false;
    },
  };
}
export type ToolSource = ReturnType<typeof createToolSource>;


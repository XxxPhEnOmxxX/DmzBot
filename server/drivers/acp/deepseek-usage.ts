// DeepSeek Harness (dsh 0.2.1-rc.2 to 0.3.0-rc.2) answers session/prompt with only a stopReason. Its usage_update
// carries the context size. Each session has a log at <dsh home>/sessions/<workspace>/<session>/session.v4.jsonl.zstd,
// under the home dsh ran in: on a Team Cloud the conversation's engine home, not the server's. The header and each batch
// of JSONL events occupy independent, checksummed zstd frames. Each assistant/message records the model call's usage,
// and turn/end can land after the answer. Subagents have sibling logs naming their parentSession. A seeded log copies
// the parent's history up to session/end-seed.
import { lstat, open, readdir, realpath } from "node:fs/promises";
import { join } from "node:path";
import { constants, zstdDecompressSync } from "node:zlib";

import type { PromptTokenUsage } from "./prompt-usage.ts";

const NATIVE_SESSION_ID = /^[\w-]+$/;
const LOG = "session.v4.jsonl.zstd";
const MAX_APPENDED_BYTES = 32 * 1024 * 1024;
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;
const HEADER_BYTES = 4096;
const DEFAULT_WAIT = { times: 40, ms: 50 };

type DeepSeekPromptTokens = PromptTokenUsage & { contextTokens?: number };
type DeepSeekPromptTokensCheck = (result: unknown) => Promise<DeepSeekPromptTokens | null>;

type LogRecord = { type?: string; data?: { turn?: number; usage?: Record<string, unknown> } } | null;
interface StepUsage {
  turn: number | undefined;
  input: number;
  output: number;
  cachedInput: number;
  cacheWrite: number;
}

const count = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;

/** dsh excludes cache reads and writes from inputTokens and omits zero cache counts. */
export function deepseekStepUsage(record: unknown): StepUsage | null {
  const value = record as LogRecord;
  if (value?.type !== "assistant/message") return null;
  const data = value.data, usage = data?.usage;
  const input = count(usage?.inputTokens), output = count(usage?.outputTokens);
  if (input === undefined || output === undefined) return null;
  const cachedInput = count(usage?.cacheReadTokens) ?? 0, cacheWrite = count(usage?.cacheWriteTokens) ?? 0;
  return { turn: data?.turn, input: input + cachedInput + cacheWrite, output, cachedInput, cacheWrite };
}

export function sumDeepSeekSteps(steps: readonly StepUsage[], last?: StepUsage): DeepSeekPromptTokens | null {
  let input = 0, output = 0, cachedInput = 0, cacheWrite = 0;
  for (const step of steps) {
    input += step.input;
    output += step.output;
    cachedInput += step.cachedInput;
    cacheWrite += step.cacheWrite;
  }
  if (input + output === 0) return null;
  const context = last ? last.input + last.output : 0;
  return { input, output, cachedInput, ...(cacheWrite > 0 ? { cacheWrite } : {}), ...(context > 0 ? { contextTokens: context } : {}) };
}

async function sessionWorkspace(sessions: string, sessionId: string): Promise<string | undefined> {
  if (!(await lstat(sessions).catch(() => undefined))?.isDirectory()) return undefined;
  for (const workspace of await readdir(sessions, { withFileTypes: true })) {
    if (!workspace.isDirectory()) continue;
    const path = join(sessions, workspace.name);
    if ((await lstat(join(path, sessionId)).catch(() => undefined))?.isDirectory()) return path;
  }
  return undefined;
}

async function logSizes(workspace: string): Promise<Map<string, number>> {
  const sizes = new Map<string, number>();
  for (const session of await readdir(workspace, { withFileTypes: true })) {
    if (!session.isDirectory()) continue;
    const info = await lstat(join(workspace, session.name, LOG)).catch(() => undefined);
    if (info?.isFile()) sizes.set(session.name, info.size);
  }
  return sizes;
}

async function readBytes(file: string, from: number, length: number): Promise<Buffer> {
  // Only read plain logs under the resolved data root, including when a directory was replaced during the prompt.
  if (await realpath(file) !== file) throw new Error("Linked dsh session log");
  const handle = await open(file, "r");
  try {
    const bytes = Buffer.alloc(length);
    const { bytesRead } = await handle.read(bytes, 0, length, from);
    return bytes.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

function* logRecords(text: string): Generator<LogRecord> {
  for (const line of text.split("\n")) {
    if (!line.includes('"assistant/message"') && !line.includes('"turn/start"') &&
        !line.includes('"turn/end"') && !line.includes('"session/end-seed"')) continue;
    try {
      yield JSON.parse(line) as LogRecord;
    } catch {
      // Skip a torn or foreign line.
    }
  }
}

const ZSTD_MAGIC = 0xfd2fb528;
const FRAME_CONTENT_SIZE_BYTES = [0, 2, 4, 8];
const DICTIONARY_ID_BYTES = [0, 1, 2, 4];

/** The complete zstd frames in `bytes`, skippable frames left out (RFC 8878, section 3.1), or null when the last
 * frame is cut off or the bytes are not zstd. Node's zstd decompressor (22.22, 24.19) stops after the first frame. */
export function zstdFrames(bytes: Buffer): Buffer[] | null {
  const frames: Buffer[] = [];
  let at = 0;
  while (at < bytes.length) {
    if (at + 8 > bytes.length) return null;
    const magic = bytes.readUInt32LE(at);
    if ((magic & 0xfffffff0) === 0x184d2a50) {
      at += 8 + bytes.readUInt32LE(at + 4);
      if (at > bytes.length) return null;
      continue;
    }
    if (magic !== ZSTD_MAGIC) return null;
    const descriptor = bytes[at + 4]!;
    if (descriptor & 0x08) return null;
    const singleSegment = (descriptor >> 5) & 1;
    const contentSizeBytes = FRAME_CONTENT_SIZE_BYTES[descriptor >> 6]! || singleSegment;
    let end = at + 5 + (singleSegment ? 0 : 1) + DICTIONARY_ID_BYTES[descriptor & 3]! + contentSizeBytes;
    for (let last = false; !last;) {
      if (end + 3 > bytes.length) return null;
      const block = bytes.readUIntLE(end, 3);
      const type = (block >> 1) & 3;
      if (type === 3) return null;
      last = (block & 1) === 1;
      end += 3 + (type === 1 ? 1 : block >> 3);
    }
    if (descriptor & 0x04) end += 4;
    if (end > bytes.length) return null;
    frames.push(bytes.subarray(at, end));
    at = end;
  }
  return frames;
}

async function readAppended(file: string, from: number, size: number): Promise<Iterable<LogRecord> | null> {
  if (size === from) return [];
  const bytes = await readBytes(file, from, size - from);
  if (bytes.length !== size - from) return null;
  const frames = zstdFrames(bytes);
  if (!frames) return null;
  try {
    let output = 0;
    const text = frames.map((part) => {
      const decoded = zstdDecompressSync(part, { maxOutputLength: MAX_OUTPUT_BYTES - output });
      output += decoded.length;
      return decoded.toString("utf8");
    }).join("");
    return logRecords(text);
  } catch {
    // dsh may still be appending the last frame. The next poll starts at the same byte.
    return null;
  }
}

async function mainSteps(file: string, from: number, wait: typeof DEFAULT_WAIT): Promise<StepUsage[] | null> {
  const steps: StepUsage[] = [];
  let offset = from, turn: number | undefined;
  for (let attempt = 0; attempt <= wait.times; attempt++) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, wait.ms));
    const info = await lstat(file);
    if (!info.isFile() || info.size < offset || info.size - from > MAX_APPENDED_BYTES) return null;
    const records = await readAppended(file, offset, info.size);
    if (!records) {
      if (attempt === wait.times) return null;
      continue;
    }
    offset = info.size;
    for (const record of records) {
      if (turn === undefined && record?.type === "turn/start" && Number.isInteger(record.data?.turn)) {
        turn = record.data?.turn;
        steps.length = 0;
      }
      if (turn !== undefined && record?.data?.turn !== turn) continue;
      if (turn !== undefined && record?.type === "turn/end") return steps;
      const step = deepseekStepUsage(record);
      if (step) steps.push(step);
    }
  }
  return steps;
}

interface SubagentHeader {
  parentSession: string;
  isSeeded: boolean;
}

async function subagentHeader(file: string, size: number, id: string): Promise<SubagentHeader | null> {
  try {
    const prefix = await readBytes(file, 0, Math.min(size, HEADER_BYTES));
    const text = zstdDecompressSync(prefix, { finishFlush: constants.ZSTD_e_flush, maxOutputLength: MAX_OUTPUT_BYTES });
    const header = JSON.parse(text.toString("utf8", 0, text.indexOf(0x0a)));
    return header?.type === "session" && header.id === id && header.origin === "subagent" ? header : null;
  } catch {
    return null;
  }
}

async function subagentSteps(workspace: string, sessionId: string, before: Map<string, number>): Promise<StepUsage[]> {
  const sizes = await logSizes(workspace).catch(() => new Map<string, number>());
  const family = new Map<string, SubagentHeader | null>();
  async function descendant(id: string): Promise<SubagentHeader | null> {
    const known = family.get(id);
    if (known !== undefined) return known;
    family.set(id, null);
    const size = sizes.get(id);
    if (!size) return null;
    const header = await subagentHeader(join(workspace, id, LOG), size, id);
    if (!header || (header.parentSession !== sessionId && !await descendant(header.parentSession))) return null;
    family.set(id, header);
    return header;
  }

  const steps: StepUsage[] = [];
  for (const [id, size] of sizes) {
    const from = before.get(id) ?? 0;
    if (id === sessionId || size <= from || size - from > MAX_APPENDED_BYTES) continue;
    const header = await descendant(id);
    if (!header) continue;
    const records = await readAppended(join(workspace, id, LOG), from, size).catch(() => null);
    if (!records) continue;
    let seeded = from === 0 && header.isSeeded;
    for (const record of records) {
      if (seeded) {
        if (record?.type === "session/end-seed") seeded = false;
        continue;
      }
      const step = deepseekStepUsage(record);
      if (step) steps.push(step);
    }
  }
  return steps;
}

const warnInServerLog = (reason: string) => console.warn(`[deepseek] this turn's tokens were not measured: ${reason}`);

/** Null, with the reason told to `warn`, when the turn's tokens cannot be read: the usage ledger then books the turn as
 * unavailable. Reasons never carry a path or the log's content. */
export async function watchDeepSeekPromptTokens(dshHome: string, sessionId: string, wait = DEFAULT_WAIT,
  warn: (reason: string) => void = warnInServerLog): Promise<DeepSeekPromptTokensCheck> {
  const unmeasured = (reason: string): null => { warn(reason); return null; };
  if (!NATIVE_SESSION_ID.test(sessionId)) return async () => unmeasured("the session id is not one dsh writes");
  try {
    const sessions = join(await realpath(dshHome), "sessions");
    const workspace = await sessionWorkspace(sessions, sessionId);
    const before = workspace ? await logSizes(workspace) : new Map<string, number>();
    return async () => {
      try {
        const found = workspace ?? await sessionWorkspace(sessions, sessionId);
        if (!found) return unmeasured("no session log under the engine's dsh home");
        const main = await mainSteps(join(found, sessionId, LOG), before.get(sessionId) ?? 0, wait);
        if (!main) return unmeasured("the session log could not be read");
        const subagents = await subagentSteps(found, sessionId, before);
        return sumDeepSeekSteps([...main, ...subagents], main.at(-1)) ?? unmeasured("the session log has no token usage for this turn");
      } catch {
        return unmeasured("the session log could not be read");
      }
    };
  } catch {
    return async () => unmeasured("no session log under the engine's dsh home");
  }
}

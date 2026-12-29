// Which of a bot's skills a turn opened, from what the engine shows of its tools. A read this misses looks like a skill
// nobody uses, so when in doubt it counts.
import { toolDetailPreview } from "../tool-summary.ts";

export interface ToolCall { name: string; input?: string }
/** Each skill with every folder that reaches it: absolute, or relative to the folder the turn works in. */
export type SkillFolders = ReadonlyMap<string, readonly string[]>;

function stringsIn(input: string): string[] {
  let value: unknown;
  try {
    value = JSON.parse(input);
  } catch {
    return [input];
  }
  const found: string[] = [];
  const walk = (item: unknown): void => {
    if (typeof item === "string") found.push(item);
    else if (Array.isArray(item)) item.forEach(walk);
    else if (item && typeof item === "object") Object.values(item).forEach(walk);
  };
  walk(value);
  return found;
}

const comparable = (path: string): string => path.replace(/\\/g, "/").replace(/\/{2,}/g, "/").toLowerCase();
const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const isAbsolute = (path: string): boolean => /^(?:\/|[a-z]:\/)/.test(path);

/** A relative folder counts at the start of a path only: another bot's folder may end in the same words. */
function folderPattern(folder: string): RegExp {
  const path = comparable(folder).replace(/\/$/, "");
  return new RegExp(`${isAbsolute(path) ? "" : "(?:^|[^\\w./~$}-]|\\$pwd/|\\$\\{pwd\\}/)(?:\\.{1,2}/)*"}${escaped(path)}(?![\\w-])`);
}

function matcher(skills: SkillFolders): (texts: readonly string[]) => string[] {
  const patterns = [...skills].map(([name, folders]) => [name, folders.map(folderPattern)] as const);
  return (texts) => {
    const paths = texts.map(comparable);
    return patterns.filter(([, folders]) => folders.some((folder) => paths.some((path) => folder.test(path)))).map(([name]) => name);
  };
}

export function skillsReadByTools(tools: ReadonlyArray<ToolCall>, skills: SkillFolders): string[] {
  const opened = matcher(skills), read = new Set<string>();
  for (const tool of tools) {
    if (!tool.input) continue;
    const texts = stringsIn(tool.input);
    if (/^skill$/i.test(tool.name)) {
      for (const text of texts) {
        const name = text.trim().replace(/^\//, "").toLowerCase();
        if (skills.has(name)) read.add(name);
      }
    }
    if (tool.name === CHILD_MESSAGE) for (const text of texts) for (const name of named(text, skills)) read.add(name);
    for (const name of opened(texts)) read.add(name);
  }
  return [...read];
}

const named = (text: string, skills: SkillFolders): string[] =>
  [...text.matchAll(/\$([a-z0-9][a-z0-9-]*)/gi)].map((match) => match[1]!.toLowerCase()).filter((name) => skills.has(name));

/** Codex (0.177.4) puts the body of a skill named as `$name` in a message into the prompt itself, and reports no tool. */
export function skillsReadByText(text: string, skills: SkillFolders): string[] {
  return [...new Set([...matcher(skills)([text]), ...named(text, skills)])];
}

/** The name a child agent's own request is noted under, which can hold `$name` as any message can. */
const CHILD_MESSAGE = "child message";

/** What an item of a Codex child agent (0.177.4, `item/started`) can tell about skills: the command it runs or the request it was given. */
export function codexChildCall(item: { type?: unknown; command?: unknown; cwd?: unknown; content?: unknown } | undefined): ToolCall | null {
  if (item?.type === "commandExecution") return { name: "shell", input: toolDetailPreview({ command: item.command, cwd: item.cwd }) };
  if (item?.type === "userMessage") return { name: CHILD_MESSAGE, input: toolDetailPreview(item.content) };
  return null;
}

const CHILD_CALLS_KEPT = 500;
const childCalls = new Map<string, ToolCall[]>();

/** A tool call of an agent the engine started by itself, which the conversation does not show. */
export function noteChildToolCall(threadId: string, call: ToolCall): void {
  const calls = childCalls.get(threadId) ?? [];
  calls.push(call);
  if (calls.length > CHILD_CALLS_KEPT) calls.shift();
  childCalls.set(threadId, calls);
}

export function takeChildToolCalls(threadId: string): ToolCall[] {
  const calls = childCalls.get(threadId) ?? [];
  childCalls.delete(threadId);
  return calls;
}

/** Never throws: the turn it is called from is the person's. */
export function noteCodexChildItem(threadId: string, message: { method?: unknown; params?: { item?: Parameters<typeof codexChildCall>[0] } }): void {
  try {
    const call = message.method === "item/started" ? codexChildCall(message.params?.item) : null;
    if (call) noteChildToolCall(threadId, call);
  } catch (error) {
    console.warn(`[skill curator] a child agent's call was not noted: ${(error as Error).message}`);
  }
}

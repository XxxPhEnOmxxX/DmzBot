// A channel reads its system and never acts on it (Q508), so a poll's app tools only read. Security: a tool is judged by
// the name that really runs and by nothing its flow says of it. A tool whose name does not begin by reading, after its
// app's, is taken for a write. A script's commands, pages and addresses cannot be judged.
import { Runtime } from "psychoscript";

import { isReadOnlyAction, isReadOnlyTool } from "../../shared/connector-scopes.ts";
import { scanScript } from "../routine-script.ts";
import { toolRunsInApp } from "../routine-script-globals.ts";
import { appFrame } from "../skill-burger/executors.ts";

function slugOf(tool: string): string {
  try { return appFrame(tool, {}, undefined, 0).slug; } catch { return tool; }
}

/** Why a poll may not call this tool, or null. `app` null: the program does not say it. */
export function appToolProblem(tool: string, app: string | null): string | null {
  const slug = slugOf(tool);
  if (app !== null && !toolRunsInApp(slug, app)) return `${tool} is not a tool of ${app}.`;
  return isReadOnlyAction(slug) ? null : `${tool} does not look like a tool that only reads, and a channel never changes the other system.`;
}

/** Why a poll may not call this tool of an MCP server, or null. */
export const mcpToolProblem = (tool: string): string | null =>
  (isReadOnlyTool(tool) ? null : `${tool} does not look like a tool that only reads, and a channel never changes the other system.`);

/** Whether a server says its own tool changes something. Security: it can only refuse; that it says nothing, or that it
 * reads, allows nothing. */
export function saysItChanges({ annotations }: { annotations?: unknown }): boolean {
  const hints = typeof annotations === "object" && annotations !== null ? annotations as { readOnlyHint?: unknown; destructiveHint?: unknown } : {};
  return hints.readOnlyHint === false || hints.destructiveHint === true;
}

type Node = { type: string; [key: string]: unknown };
const isNode = (value: unknown): value is Node => typeof value === "object" && value !== null && typeof (value as { type?: unknown }).type === "string";
const textOf = (node: unknown): string | null => (isNode(node) && node.type === "Literal" && typeof node.value === "string" ? node.value : null);
const compiler = Runtime.make();

/** Why a poll may not run this program, or null. A tool the program works out is judged when it is called. */
export function scriptProblem(code: string): string | null {
  const scan = scanScript(code);
  if (!scan.ok) return scan.error;
  if (!scan.uses.some((use) => use.startsWith("app:"))) return null;
  const compiled = compiler.compile(code);
  const waiting: unknown[] = compiled.ok ? [compiled.value.ast] : [];
  while (waiting.length) {
    const node = waiting.pop();
    if (Array.isArray(node)) { waiting.push(...node as unknown[]); continue; }
    if (!isNode(node)) continue;
    const callee = node.type === "CallExpression" ? node.callee : null;
    if (isNode(callee) && callee.type === "MemberExpression" && isNode(callee.object) && callee.object.type === "Identifier" && callee.object.name === "tools") {
      const [app, tool] = node.arguments as unknown[], name = textOf(tool);
      const problem = name === null ? null : appToolProblem(name, textOf(app));
      if (problem) return problem;
    }
    for (const [key, value] of Object.entries(node)) if (key !== "loc" && key !== "range") waiting.push(value);
  }
  return null;
}

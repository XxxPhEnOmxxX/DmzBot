// What the bot did in a session of a line of work, for the review that may turn it into a skill of the bot (ADR 0034,
// item 8). Security invariant: only names from closed lists or of a tool's own shape come out. No message, argument,
// result or title does, since any of them may hold what somebody outside wrote.
import { connectorCallsIn } from "../../shared/outbound.ts";
import { declaredActions } from "../action-class.ts";
import type { ReviewMessage } from "../skill-review.ts";
import { mentionsKey, type SeenValues } from "./key-guard.ts";

export interface ProcedureStep {
  tool: string;
  /** One of the tool's own actions, the call of a connected app, or a skill of the bot. */
  action?: string;
  ok: boolean;
  code?: string;
}

export interface ProcedureSource {
  /** The names of the bot's skills. */
  skills: Iterable<string>;
  seen: SeenValues;
  /** The bot whose steps these are, where another one may write too. */
  bot?: string;
}

const MAX_STEPS = 300;
const TOOL = /^[A-Za-z][\w.:-]{0,99}$/;
const APP_CALL = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/;
const READS_SKILL = new Set(["skill_read", "Skill", "skill_manage", "run_workflow"]);
const NEVER_WORKED = "a tool that never worked", OTHER = "another tool", SHELL = "shell";
const SYSTEM_CODES = /\b(ENOENT|EACCES|EPERM|EEXIST|ENOTDIR|EISDIR|ENOTEMPTY|ENOSPC|EPIPE|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|EHOSTUNREACH)\b/;

/** A code out of an error's text, and nothing else of it. */
function errorCode(output: string): string | undefined {
  const exit = /\bexit(?:ed)?(?: with)?(?: code| status)?[: =]+(\d{1,3})\b/i.exec(output);
  if (exit) return `exit ${Number(exit[1])}`;
  const http = /\b(?:HTTP(?:\/\d(?:\.\d)?)?|status(?:[ _]?code)?)["':\s=]+([45]\d\d)\b/i.exec(output);
  if (http) return `http ${http[1]}`;
  return SYSTEM_CODES.exec(output)?.[1] ?? (/\btimed[ -]?out\b/i.test(output) ? "timeout" : undefined);
}

function argumentsOf(input: string | undefined): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(input ?? "");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch { return {}; }
}

export function procedureOf(messages: readonly ReviewMessage[], { skills, seen, bot }: ProcedureSource): ProcedureStep[] {
  const own = new Set(skills);
  const nameOf = (title: string, args: Record<string, unknown>): string =>
    // Some engines give the command itself as the title.
    typeof args.command === "string" && args.command.trim() && title !== "Bash" ? SHELL : TOOL.test(title) && !mentionsKey(title, seen) ? title : OTHER;
  const actionOf = (title: string, args: Record<string, unknown>): string | undefined => {
    const bare = title.replace(/^mcp__.+?__/, ""), said = [args.action, args.name, args.skill, args.skill_name].filter((value): value is string => typeof value === "string");
    if (READS_SKILL.has(bare)) { const skill = said.find((value) => own.has(value)); if (skill && !mentionsKey(skill, seen)) return skill; }
    if (typeof args.action === "string" && declaredActions("agents", bare)?.includes(args.action)) return args.action;
    const calls = [...new Set(connectorCallsIn(bare, args).map(({ slug }) => slug))].filter((slug) => slug.length <= 80 && APP_CALL.test(slug) && slug !== bare && slug !== "COMPOSIO_PROXY_EXECUTE" && !mentionsKey(slug, seen));
    return calls.length ? calls.slice(0, 5).join(", ") : undefined;
  };
  const steps = messages.flatMap((message): ProcedureStep[] => {
    const { tool } = message;
    // A step without an item is one of our own lines, not a tool.
    if (message.kind !== "activity" || !tool?.name || !tool.itemId || tool.setup || (bot !== undefined && message.from && message.from.botId !== bot)) return [];
    const args = argumentsOf(tool.input), action = actionOf(tool.name, args), ok = tool.ok === true, code = ok ? undefined : errorCode(tool.output ?? "");
    return [{ tool: nameOf(tool.name, args), ...(action ? { action } : {}), ok, ...(code ? { code } : {}) }];
  });
  // A name the model made up, from words it read, never works.
  const worked = new Set(steps.flatMap(({ tool, action, ok }) => (ok ? [tool, `${tool}\n${action}`] : [])));
  return steps.map(({ action, ...step }) => {
    if (!worked.has(step.tool) && step.tool !== SHELL && step.tool !== OTHER) return { ...step, tool: NEVER_WORKED };
    return action && worked.has(`${step.tool}\n${action}`) ? { tool: step.tool, action, ok: step.ok, ...(step.code ? { code: step.code } : {}) } : step;
  });
}

export function procedureText(steps: readonly ProcedureStep[]): string {
  const lines: { text: string; times: number }[] = [];
  for (const { tool, action, ok, code } of steps) {
    const text = `${tool}${action ? ` ${action}` : ""}: ${ok ? "ok" : `failed${code ? ` (${code})` : ""}`}`, last = lines.at(-1);
    if (last?.text === text) last.times += 1; else lines.push({ text, times: 1 });
  }
  const kept = lines.slice(-MAX_STEPS), left = lines.slice(0, -MAX_STEPS).reduce((total, { times }) => total + times, 0);
  return [...(left ? [`(${left} earlier steps left out)`] : []), ...kept.map(({ text, times }, at) => `${at + 1}. ${text}${times > 1 ? ` (${times} times)` : ""}`)].join("\n");
}

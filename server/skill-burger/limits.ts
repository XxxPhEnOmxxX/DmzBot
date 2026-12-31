// Which steps of a Skill Burger a bot cannot run, told to whoever saves or changes it. It only warns: the limit itself is
// charged when the step runs, by the same readings asked here (host/bot-limits.ts).
import type { ApprovalMode } from "../../shared/approval-mode.ts";
import type { Workflow, WorkflowStep } from "../../shared/skill-burger/format.ts";
import { type BotLimits, missingTool } from "../host/bot-limits.ts";
import { internalRuleOf, internalUseOf } from "../identity/internal-route-permissions.ts";
import { stepTools } from "./computer-step.ts";

export type StepNeed = "teamwork" | "browser" | "computer" | "approval";

/** The bot a burger was made with, as its turns would find it. */
export interface BurgerBot {
  name: string;
  limits: BotLimits;
  approval: ApprovalMode;
  browser: boolean;
}

export interface NotRun {
  bot: string;
  /** `needs` is left out for someone who may not configure the bot. */
  steps: Array<{ step: string; needs?: StepNeed[] }>;
}

const useOf = (path: string) => {
  const line = internalRuleOf("POST", path);
  const use = line && internalUseOf("POST", line);
  if (!use) throw new Error(`no declared use for ${path}`);
  return use;
};

async function refused(bot: BurgerBot, path: string, tool?: string): Promise<boolean> {
  return await missingTool(useOf(path), bot.limits, async () => (tool ? { method: "tools/call", params: { name: tool, arguments: {} } } : {})) !== null;
}

/** A tool of the cloud computer: the bot has one, and its selection of tools lets the call through. */
async function cloudRefused(bot: BurgerBot, tool: string): Promise<boolean> {
  return !bot.limits.computer || refused(bot, "/api/internal/computer/mcp", tool);
}

async function needsOf(step: WorkflowStep, bot: BurgerBot): Promise<StepNeed[]> {
  if (step.kind === "delegate") return await refused(bot, "/api/internal/coordinate-bots") ? ["teamwork"] : [];
  if (step.kind === "shell") return step.where === "vm" && await refused(bot, "/api/internal/vm-exec") ? ["computer"] : [];
  if (step.kind === "browser") {
    if (step.where === "vm") return await cloudRefused(bot, "open_url") ? ["computer"] : [];
    return !bot.browser || await refused(bot, "/api/internal/browser/mcp", "agent_browser_open") ? ["browser"] : [];
  }
  // A step on the person's own computer or the Local VM is never repeated: the bot does it itself, asking as it goes.
  if (step.kind !== "computer" || step.on !== "cloud") return [];
  const needs: StepNeed[] = [];
  for (const tool of stepTools(step)) {
    if (await cloudRefused(bot, tool)) { needs.push("computer"); break; }
  }
  if (bot.approval !== "full") needs.push("approval");
  return needs;
}

export async function blockedSteps(workflow: Workflow, bot: BurgerBot): Promise<Array<{ step: string; needs: StepNeed[] }>> {
  const blocked: Array<{ step: string; needs: StepNeed[] }> = [];
  for (const step of workflow.steps) {
    const needs = await needsOf(step, bot);
    if (needs.length) blocked.push({ step: step.label, needs });
  }
  return blocked;
}

/** Security: what a bot goes without is said only to whoever may configure it (`reason`). */
export async function notRunWarning(workflow: Workflow, bot: BurgerBot, reason: boolean): Promise<NotRun | undefined> {
  const blocked = await blockedSteps(workflow, bot);
  if (!blocked.length) return undefined;
  return { bot: bot.name, steps: blocked.map(({ step, needs }) => (reason ? { step, needs } : { step })) };
}

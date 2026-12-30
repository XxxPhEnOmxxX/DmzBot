import { CAPABILITY_IDS, type CapabilityId } from "../../shared/capabilities.ts";
import type { ToolScope } from "../../shared/tool-scope.ts";
import { botCapabilities, type BotCapabilitiesInput } from "../bot-capabilities.ts";
import type { CapabilityUse } from "../capability-usage.ts";
import { DATA_TOOLS } from "../data/tools.ts";
import { agentsToolList } from "../drivers/agents-mcp.ts";
import { EMAIL_TOOLS } from "../email/tools.ts";
import { withConnections } from "../connections.ts";
import { bundledSkillParts, type BundledSkill } from "../skill-library.ts";
import type { BotRecord } from "../store.ts";
import type { PromptPart } from "../system-prompt.ts";
import type { ListedTool } from "../tool-list-budget.ts";
import { toolScopePrompt } from "../tool-scope-prompt.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface CapabilitiesRouteDeps {
  bot(id: string): BotRecord | null | undefined;
  scope(botId: string): ToolScope | undefined;
  /** The servers this bot's turns mount here, and how its AI is sent the agents server's tools; `claude`: that AI is Claude. */
  mounted(bot: BotRecord): { agents: boolean; data: boolean; email: boolean; loading: BotCapabilitiesInput["loading"]; claude: boolean };
  /** The agents server's environment in a direct chat with `bot`. */
  agentsEnv(bot: BotRecord): NodeJS.ProcessEnv;
  /** The parts of `bot`'s prompt before anything is left out of them. */
  promptParts(bot: BotRecord): PromptPart[];
  skills(): { skills: readonly BundledSkill[]; capabilities: readonly string[] };
  use(botId: string): CapabilityUse;
  /** What the bot's profile turns off, its exceptions included. */
  profileOff(bot: BotRecord): readonly CapabilityId[];
}

/** Parts that go whole with a capability; toolScopePrompt cuts the others by what they name. */
const OWN_PARTS: Partial<Record<CapabilityId, readonly string[]>> = { memory: ["memory-rules", "memory"], email: ["email"], images: ["images"] };
const SKILL_PARTS = new Set(["bundled-skills", "turn-skills"]);

/** Bytes a prompt of `parts` loses with each capability off: the prompt is put together once and cut once for each. */
export function capabilityPromptBytes(parts: readonly PromptPart[], scope: ToolScope | undefined, skillParts: (off: readonly CapabilityId[]) => readonly PromptPart[]): (id: CapabilityId) => number {
  const plain = parts.filter(({ id }) => !SKILL_PARTS.has(id));
  const bytes = (off: readonly CapabilityId[]) => {
    const gone = new Set(off.flatMap((id) => OWN_PARTS[id] ?? []));
    // What the computer adds to the prompt is no capability, so each one costs the same with or without it.
    const left = toolScopePrompt(scope, off, false).parts([...plain.filter(({ id }) => !gone.has(id)), ...skillParts(off).filter(({ id }) => SKILL_PARTS.has(id))]);
    return left.reduce((sum, { text }) => sum + Buffer.byteLength(text), 0);
  };
  const whole = bytes([]), lost = new Map(CAPABILITY_IDS.map((id) => [id, Math.max(0, whole - bytes([id]))]));
  return (id) => lost.get(id)!;
}

/** `GET /api/bots/:id/capabilities`: what the Capabilities card shows. */
export function createCapabilitiesRoutes(deps: CapabilitiesRouteDeps): RouteHandler {
  return async ({ res, path, method, json }) => {
    const id = method === "GET" ? /^\/api\/bots\/([\w-]+)\/capabilities$/.exec(path)?.[1] : undefined;
    if (!id) return PASS;
    const bot = deps.bot(id);
    if (!bot) return json(res, 404, { error: "no such bot" });
    // What each would add is the same whether it is on or off, so it is read with nothing off.
    const full: BotRecord = { ...bot, toolsOff: undefined, memoryEnabled: true, xResearch: true };
    const { loading, claude, ...mounted } = deps.mounted(bot), scope = deps.scope(id), { skills, capabilities } = deps.skills();
    return json(res, 200, botCapabilities({
      bot, profileOff: deps.profileOff(bot), scope, loading, claude, use: deps.use(id),
      tools: {
        agents: mounted.agents ? agentsToolList(deps.agentsEnv(full)).available as readonly ListedTool[] : [],
        data: mounted.data ? DATA_TOOLS as readonly ListedTool[] : [], email: mounted.email ? EMAIL_TOOLS as readonly ListedTool[] : [],
      },
      promptBytes: capabilityPromptBytes(deps.promptParts(full), scope, (off) => bundledSkillParts({ agents: mounted.agents, toolScope: scope, skills, capabilities, off, notConnected: withConnections(bot).notConnected, texts: [], botNames: [], includeRoot: false })),
    }));
  };
}

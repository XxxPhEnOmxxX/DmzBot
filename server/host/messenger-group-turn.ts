// What the engine is given for a turn of a messenger's group, whoever asked for it (spec 2026-12-27-96, section 5).
import { parseToolScope, type ToolScope } from "../../shared/tool-scope.ts";
import type { SendTurnInput } from "../contracts.ts";

/** Security invariant: anyone in the group writes to the model, so the engine has nothing of its own there: no command, no
 * file, no search, no picture and no helper. Only for an engine that confines a turn (`guestTurns`); each one's own test
 * proves it. */
const CONFINED = {
  approvalMode: "ask", guestConfined: true, noEngineImages: true, builtInsOff: ["files", "web", "subagents"], mcpFromUserConfig: false,
} as const satisfies Partial<SendTurnInput>;
const OWN = "mcp:agents:";

/** Codex takes no selection of its own tools, which are off above. */
const TAKES_ALL_ITS_OWN = "codex";

/** With a selection, an engine starts no server but those in it: not the bot's, whose marked tools the server calls itself
 * (messenger-group-call.ts), nor the ones this machine's own setup names. What is left asks the server, which answers by
 * group (messenger-group-reach.ts). `scope`: the bot's own selection, which this only narrows. */
export function groupTurn(scope: unknown, driverKind: string): typeof CONFINED & { toolScope: ToolScope } {
  const parsed = parseToolScope(scope), own = (list: readonly string[]) => list.filter((one) => one.startsWith(OWN));
  const allow = [...(driverKind === TAKES_ALL_ITS_OWN ? ["native:*"] : []), ...(parsed.ok ? own(parsed.scope?.allow ?? [`${OWN}*`]) : [])];
  return { ...CONFINED, toolScope: { allow, deny: parsed.ok ? own(parsed.scope?.deny ?? []) : [] } };
}

export interface ConfinesDeps {
  engineOf(bot: string): { driverKind: string; adapter: { capabilities: { guestTurns?: string } } } | undefined;
  env?: NodeJS.ProcessEnv;
}
/** Whether this bot's engine runs a turn with nothing of its own, and can have what it kept of it deleted. A Claude that
 * loads this machine's own setup refuses the selection of `groupTurn`, so it is told as one decides on the group and not
 * at the first call.
 * Security: Codex keeps a session's words in databases of its own that nothing here deletes (2026-12-29-22), so no group
 * is its. */
export const confinesGroups = ({ engineOf, env = process.env }: ConfinesDeps) => (bot: string): boolean => {
  const engine = engineOf(bot);
  return engine?.adapter.capabilities.guestTurns === "confined" && engine.driverKind !== "codex" && !(engine.driverKind === "claudeAgent" && env.DMZ_CLAUDE_INHERIT_USER_CONFIG === "1");
};

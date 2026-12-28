// The turns in which a group's leader only says who does what it was asked (demands/group-line.ts): what they go without,
// and when one may know what it is about. Privacy: that conversation is nobody's to read but an operator's, so the words
// reach it only where the engine's own terminal, files, web and helpers, and every server but the one it answers through,
// are out of the turn. This is a cut, not the lock: what a woken turn may do is refused by the mandate (host/mandate.ts).
import type { CapabilityId } from "../../shared/capabilities.ts";
import { leavesOut } from "../../shared/capabilities.ts";
import type { ToolScope } from "../../shared/tool-scope.ts";
import { tellsOnlyKind } from "../demands/wake-prompt.ts";

const GONE = ["files", "web", "subagents"] as const satisfies readonly CapabilityId[];
const KEPT = ["native:*", "mcp:agents:*"];
const kept = (selector: string) => selector.startsWith("native:") || selector.startsWith("mcp:agents:");

export interface LeadTurnsDeps {
  givesOut(threadId: string): boolean;
  /** Claude bots load this machine's own MCP servers, which no selection filters. */
  inheritsMcp(): boolean;
}

export function createLeadTurns({ givesOut, inheritsMcp }: LeadTurnsDeps) {
  const mayTell = (driverKind: string | undefined): boolean => !inheritsMcp() && GONE.every((id) => leavesOut(driverKind, id));
  return {
    leads: givesOut,
    /** Whether a leader on this AI may read what it is about. */
    mayTell,
    without<T extends { toolsOff?: readonly string[] }>(threadId: string, bot: T): T {
      return givesOut(threadId) ? { ...bot, toolsOff: [...new Set([...(bot.toolsOff ?? []), ...GONE])] } : bot;
    },
    /** Only ever narrower than the bot's own. Where nothing can be told there is nothing to keep in, and an engine that
     * takes no selection would refuse the turn. */
    scope(threadId: string, driverKind: string | undefined, scope: ToolScope | undefined): ToolScope | undefined {
      return givesOut(threadId) && mayTell(driverKind) ? { ...scope, allow: scope?.allow?.filter(kept) ?? [...KEPT] } : scope;
    },
    /** The AI may have changed since the words were written: another one took over at its limit, or was chosen meanwhile.
     * The turn then does not start, and the group's own rule gives it out. */
    assertCut(threadId: string, driverKind: string | undefined, text: string, woken: boolean): void {
      if (woken && givesOut(threadId) && !mayTell(driverKind) && !tellsOnlyKind(text)) {
        throw Object.assign(new Error("What this group was asked is not given to the other engine: it keeps tools of its own."), { status: 409, code: "lead_engine" });
      }
    },
  };
}

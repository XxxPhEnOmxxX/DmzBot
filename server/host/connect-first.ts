// What app_settings does with a change that switches on something nobody connected to the bot (2026-12-27-89): it opens
// the connection's card (connection-asks.ts) in the conversation instead of writing, and only that card's yes connects.
// Security invariant: nothing here changes a bot. Until connections take effect there is nothing unconnected.
import type { ConnectionId } from "../../shared/connections.ts";
import { withConnections as effective } from "../connections.ts";
import type { BotRecord } from "../store.ts";
import type { AskingTurn } from "./connection-asks.ts";

type Answer = { status: number; body: Record<string, unknown> };
export interface ConnectFirstTurn { botId: string; threadId: string; generation: string; actor?: string }

export interface ConnectFirstDeps {
  bots(): readonly BotRecord[];
  /** Whether the person who asked sees that bot. */
  sees(person: string | undefined, botId: string): boolean;
  ask(turn: AskingTurn, input: { item: string }, opens: true): Promise<Answer>;
  withConnections?: typeof effective;
}

type Change = { botId?: string; botIds?: "all" | string[]; turnOn?: ConnectionId[]; turnOff?: string[]; browser?: boolean };

export function createConnectFirst({ bots, sees, ask, withConnections = effective }: ConnectFirstDeps) {
  /** The answer to the call, or null to make the change as ever. `value` is the setting's, already validated. */
  return async (turn: ConnectFirstTurn, setting: string, value: unknown): Promise<Answer | null> => {
    const change = value as Change;
    const wanted: ConnectionId[] = setting === "bots.tools" ? change.turnOn ?? [] : setting === "bots.settings" && change.browser === true ? ["browser"] : [];
    if (!wanted.length) return null;
    const targets = change.botIds === "all" ? bots().filter((bot) => !bot.hidden) : bots().filter((bot) => bot.id === change.botId || change.botIds?.includes(bot.id));
    // What someone turned off besides does not count here: that is the change's own to undo.
    const unconnected = (bot: BotRecord) => { const has = withConnections({ ...bot, toolsOff: undefined, browser: undefined }).notConnected; return wanted.filter((id) => has?.includes(id)); };
    const lacking = targets.filter((bot) => unconnected(bot).length);
    if (!lacking.length) return null;
    if (lacking.some((bot) => !sees(turn.actor, bot.id))) return { status: 404, body: { error: "No bot has that id." } };
    if (targets.length > 1) return { status: 409, body: { error: `Nothing changed. Connecting asks for a yes, so ask for one bot at a time: ${lacking.map((bot) => bot.name).join(", ")}.` } };
    const [bot] = lacking as [BotRecord], items = unconnected(bot);
    const rest = setting === "bots.tools" ? items.length < wanted.length || Boolean(change.turnOff?.length) : Object.keys(change).some((key) => !["botId", "botIds", "browser"].includes(key));
    if (rest) return { status: 409, body: { error: `Nothing changed. ${items.join(", ")} must be connected to ${bot.name} first, which asks for a yes: send that in a call of its own, and the rest in another.` } };
    let answered: Answer | undefined;
    for (const item of items) {
      answered = await ask({ botId: bot.id, by: turn.botId, threadId: turn.threadId, generation: turn.generation, actor: turn.actor, unattended: false }, { item }, true);
      if (answered.status >= 300) return answered;
    }
    return { status: 200, body: { ok: true, text: `Nothing changed yet. ${String(answered!.body.text)}` } };
  };
}

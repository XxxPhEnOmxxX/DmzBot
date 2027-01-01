// A call to a connection marked for a messenger's group, made by the server and not by the engine (spec 2026-12-27-96,
// section 5). Security invariants: what may be called is read again after the yes, which is for those very values; and under
// "act only" nothing the connection said, not even that it failed and why, reaches the model.
import type { ActionClass } from "../../shared/action-class.ts";
import type { MandateAnswer } from "../../shared/mandate.ts";
import { redactSecretsInText } from "../../shared/redact.ts";
import { allowsTool, canUseMcpServer } from "../../shared/tool-scope.ts";
import { contentText, fitResult, type GateBot, type GateServers } from "../connector-gate.ts";
import type { GroupTool } from "../identity/messenger-groups.ts";
import { modelVisible } from "../mcp-app-observer.ts";
import { mayInGroup, NOT_IN_GROUP, type GroupAnswer, type GroupReach } from "./messenger-group-reach.ts";

export interface GroupTurn { botId: string; threadId: string; generation: string }
/** What who asked is shown, outside the group. */
export interface GroupAsk { person: string; connection: string; label: string; tool: string; cls: ActionClass; args: Record<string, unknown> }
type Outcome = "refused" | "no" | "done" | "failed" | "unsure";

export interface GroupCallsDeps {
  /** Whose words began this turn, as they stand now, also once it ended; null when it cannot be told. */
  reachOf(turn: GroupTurn): GroupReach | null;
  /** The marks of the group, as they are now. */
  toolsOf(threadId: string): readonly GroupTool[];
  bot(id: string): GateBot | undefined;
  /** Whether this is a connection of the bot's own, and not one of a person. */
  connects(botId: string, connection: string): boolean;
  open: GateServers["open"];
  /** Null is reading. `definition`: the tool as its server lists it now. */
  classOf(connection: string, tool: string, args: Record<string, unknown>, definition: Record<string, unknown>): ActionClass | null;
  /** The yes of that person to exactly this; false when they say no or do not answer. */
  ask(turn: GroupTurn, what: GroupAsk): Promise<boolean>;
  /** For the work of a trigger of the group, which nobody there asked for (spec 2026-12-27-99): what its mandate says of
   * this action, in place of anyone's yes. Null for a turn somebody called. */
  mandate?(turn: GroupTurn, what: { connection: string; tool: string; cls: ActionClass; args: Record<string, unknown> }): MandateAnswer | null;
  /** For the record of what a bot did: never the values, nor the answer. `yes`: who asked confirmed it. */
  record(row: { turn: GroupTurn; connection: string; tool: string; outcome: Outcome; yes: boolean }): void;
  /** What came of a call that waited for a yes, for the bot to say in the group. */
  settled(turn: GroupTurn, end: { connection: string; tool: string; text: string }): void;
  callMs?: number;
}

export const GROUP_DONE = "Done. What it answered is not shown here.";
export const GROUP_WAITS = "It waits for the confirmation of who asked, sent to them outside the group. Say only: a confirmation is needed, and it was sent to who asked. You will be told how it ended; do not call this again.";
export const GROUP_WAITS_RESPONSIBLE = "It waits for the answer of who answers for this work, asked outside the group. Do not call it again until you are told.";
export const GROUP_NOT_DONE = "Not done. Say only that it was not done.";
export const GROUP_UNSURE = "It was sent, and whether it was done could not be confirmed. Say only that, and do not send it again.";
const stable = (value: unknown): string => JSON.stringify(value, (_key, one: unknown) =>
  one && typeof one === "object" && !Array.isArray(one) ? Object.fromEntries(Object.entries(one).sort(([a], [b]) => (a < b ? -1 : 1))) : one);
const CALL_MS = 60_000, ANSWER_BYTES = 64 * 1024;

export function createGroupCalls({ reachOf, toolsOf, bot, connects, open, classOf, ask, mandate, record, settled, callMs = CALL_MS }: GroupCallsDeps) {
  /** What waits for a yes. */
  const waiting = new Set<string>();
  /** An answer in time, or a throw. */
  async function within<T>(work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const signal = AbortSignal.timeout(callMs);
    return Promise.race([work(signal), new Promise<never>((_, reject) => { signal.addEventListener("abort", () => reject(new Error("too long")), { once: true }); })]);
  }

  return {
    /** What this turn may call, each tool as its server describes it, for the model. Never throws. */
    async list(turn: GroupTurn): Promise<string> {
      try {
        const now = bot(turn.botId), marked = toolsOf(turn.threadId).filter((one) => one.bot === turn.botId), found: { connection: string; tools: Record<string, unknown>[] }[] = [];
        const may = (connection: string, tool: string, cls: ActionClass | null) => mayInGroup(reachOf(turn), toolsOf(turn.threadId), { bot: turn.botId, connection, tool, cls, own: connects(turn.botId, connection) }).ok;
        if (!now) return NOT_IN_GROUP;
        for (const { connection } of marked) {
          // Nobody else makes the server open anything.
          if (!may(connection, "", "write") || !canUseMcpServer(now.toolScope, connection)) continue;
          const listed = await within(async (signal) => { const opened = await open(now, null, connection); return opened.ok ? await opened.server.tools(signal) : []; }).catch(() => []);
          const tools = listed.filter((one) => { const name = String(one.name); return modelVisible(one) && allowsTool(now.toolScope, { kind: "mcp", server: connection, name }) && may(connection, name, classOf(connection, name, {}, one)); });
          found.push({ connection, tools: tools.map(({ name, description, inputSchema }) => ({ name, ...(description === undefined ? {} : { description }), ...(inputSchema === undefined ? {} : { inputSchema }) })) });
        }
        return found.length ? JSON.stringify(fitResult(found, ANSWER_BYTES).value) : NOT_IN_GROUP;
      } catch { return NOT_IN_GROUP; }
    },

    /** What the model is told. Never throws. */
    async call(turn: GroupTurn, { connection, tool, args: given }: { connection: string; tool: string; args: Record<string, unknown> }): Promise<string> {
      const args = structuredClone(given);
      let yes = false;
      const end = (outcome: Outcome, text: string): string => { record({ turn, connection, tool, outcome, yes }); return text; };
      const may = (cls: ActionClass | null): { person: string; answer: GroupAnswer } | null => {
        const reach = reachOf(turn), answer = mayInGroup(reach, toolsOf(turn.threadId), { bot: turn.botId, connection, tool, cls, own: connects(turn.botId, connection) });
        return reach && "person" in reach ? { person: reach.person, answer } : null;
      };
      /** Null: this turn may not call it. */
      async function judge() {
        // Nobody else makes the server open anything.
        const now = bot(turn.botId);
        if (!now || !may("write")?.answer.ok || !canUseMcpServer(now.toolScope, connection) || !allowsTool(now.toolScope, { kind: "mcp", server: connection, name: tool })) return null;
        const opened = await within(() => open(now, null, connection));
        if (!opened.ok) throw new Error(opened.reason);
        const definition = (await within((signal) => opened.server.tools(signal))).find(({ name }) => name === tool);
        if (!definition || !modelVisible(definition)) return null;
        const cls = classOf(connection, tool, args, definition), found = may(cls);
        return found?.answer.ok ? { ...found.answer, person: found.person, cls, server: opened.server } : null;
      }

      type Going = NonNullable<Awaited<ReturnType<typeof judge>>>;
      async function make({ result, server }: Going): Promise<string> {
        const quiet = result === "done-only";
        try {
          const answer = await within((signal) => server.call(tool, args, signal)), failed = !answer.ok || answer.body.isError === true;
          if (quiet) return end(failed ? "failed" : "done", failed ? GROUP_NOT_DONE : GROUP_DONE);
          const said = answer.ok ? answer.body.structuredContent ?? contentText(answer.body) : answer.text;
          const fitted = fitResult(typeof said === "string" ? redactSecretsInText(said) : JSON.parse(redactSecretsInText(JSON.stringify(said))) as unknown, ANSWER_BYTES).value;
          return end(failed ? "failed" : "done", typeof fitted === "string" ? fitted : JSON.stringify(fitted));
        } catch { return end("unsure", GROUP_UNSURE); }
      }
      async function asked(first: Going): Promise<string> {
        try {
          if (!(await ask(turn, { person: first.person, connection, label: first.server.label, tool, cls: first.cls!, args: structuredClone(args) }))) return end("no", GROUP_NOT_DONE);
          yes = true;
          const again = await judge();
          if (!again || again.person !== first.person || again.cls !== first.cls || again.result !== first.result) return end("refused", GROUP_NOT_DONE);
          return await make(again);
        } catch { return end("failed", GROUP_NOT_DONE); }
      }

      try {
        const first = await judge();
        if (!first) return end("refused", NOT_IN_GROUP);
        if (!first.ask) return await make(first);
        // Security: the mandate is asked with a copy, and nothing of a group's words goes to whoever answers it.
        const given = mandate?.(turn, { connection, tool, cls: first.cls!, args: structuredClone(args) });
        if (given) {
          if (given.kind === "allow") return await make(first);
          return end("refused", given.kind === "refuse" ? given.message : given.kind === "wait" ? GROUP_WAITS_RESPONSIBLE : GROUP_NOT_DONE);
        }
        const key = stable([turn.threadId, turn.botId, first.person, connection, tool, args]);
        if (!waiting.has(key)) {
          waiting.add(key);
          void asked(first).finally(() => { waiting.delete(key); }).then((text) => { settled(turn, { connection, tool, text }); })
            .catch((error: unknown) => console.error(`messengers: the end of a call was not told in its group (${error instanceof Error ? error.name : "unknown"})`));
        }
        return GROUP_WAITS;
      } catch { return end("failed", GROUP_NOT_DONE); }
    },
  };
}

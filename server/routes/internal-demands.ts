// The demands tool: POST /api/internal/demands {action, id?, …}.
// Security invariants: who asks is what the server knows of the turn, never what the call says; what they may not know of
// is told as what is not there; what a demand says is given as data, with the turn marked first with whatever its words may
// come from; and no action gives a yes, answers for a person or cancels.
import { z } from "zod";

import { DEMAND_LINK_KINDS, DEMAND_OWERS, isClosed, type Demand, type DemandDetail, type DemandOpened } from "../../shared/demands.ts";
import type { DemandCommand, DemandCommands, DemandRefusal } from "../demands/commands.ts";
import type { DemandLifecycle } from "../demands/lifecycle.ts";
import { standing } from "../demands/wake-prompt.ts";
import type { DemandAsker, DemandView } from "../demands/view.ts";
import { parseWhen } from "../host/check-back-time.ts";
import { recordsText } from "../records-block.ts";
import { PASS, type RouteHandler } from "./pass.ts";

const PATH = "/api/internal/demands", LIST_MAX = 50, EVENTS_MAX = 10;
const ID = z.string().trim().min(1).max(128), TEXT = z.string().max(4_000), WHEN = z.string().max(200);
const id = ID.optional(), owes = z.enum(DEMAND_OWERS).optional(), urgent = z.boolean().optional();
const CALL = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("list") }),
  z.strictObject({ action: z.literal("read"), id }),
  z.strictObject({ action: z.literal("open"), title: TEXT, need: TEXT.optional(), owes, check: WHEN.optional(), due: WHEN.optional(), urgent, evidence: TEXT.optional(), to: z.literal("group").optional() }),
  z.strictObject({ action: z.literal("update"), id, title: TEXT.optional(), need: TEXT.optional(), owes, check: WHEN.optional(), due: WHEN.optional(), urgent }),
  z.strictObject({ action: z.literal("close"), id, evidence: TEXT.optional() }),
  z.strictObject({ action: z.literal("same"), id: ID }),
  z.strictObject({ action: z.literal("assign"), id, to: ID }),
  z.strictObject({ action: z.literal("take"), id: ID }),
  z.strictObject({ action: z.literal("link"), id, to: ID, kind: z.enum(DEMAND_LINK_KINDS) }),
  z.strictObject({ action: z.literal("undo"), id }),
]);
type Call = z.infer<typeof CALL>;

const USAGE = "demands takes action (list, read, open, update, close, same, assign, take, link or undo) with what it needs: open a title; same and take an id; assign to, a bot's id; link to, another id, and kind. A yes, an answer or a cancellation is the person's to give.";
const MISSING = "There is no such work here for who asks. demands with action list says what is open.";
const REFUSED: Record<Exclude<DemandRefusal, "missing">, string> = {
  changed: "Not done: it changed meanwhile. Read it again.", closed: "Not done: it is already closed.", open: "Not done: it is still open.",
  "not-yours": "Not done: that is not yours to do in this turn.", working: "Not done: a turn is at it now.", "not-waiting": "Not done: it waits for no answer.",
  cycle: "Not done: they would wait for each other.", unreachable: "Not done: that bot cannot have it.", "no-person": "Not done: no person answers for it here.",
  "asked-to-stop": "Not done: the person outside asked to get no more messages, so this stays stopped. Only someone of the team takes it up again, on screen. Do not try another way; you may close it with what you found.",
  nothing: "Nothing to do: there is no change of yours to undo, or this turn was asked nothing of its own.", bad: `Not done. ${USAGE}`,
};
const PERSONS = "Not done: a person owes that step. It closes with evidence that is their own words, copied exactly from a message they wrote in this conversation since it opened. If the step is yours now, update owes to bot.";
const PROMISED = "Not done: what a person will do is opened only with evidence that is their own words, copied exactly from what they wrote in this private conversation, with no \"if\" in it. If this turn only waits for them, update owes to person instead.";

export interface InternalDemandsDeps {
  /** `features.singleLine`. */
  on(): boolean;
  view: Pick<DemandView, "open" | "crosses" | "bot">;
  runDemand: DemandCommands["runDemand"];
  /** demands/prompt.ts, which leaves out what would mark the turn. */
  listed(who: DemandAsker): string[];
  life: Pick<DemandLifecycle, "demandsOfTurn" | "wordsFrom" | "wordsLost"> & { demands: Pick<DemandLifecycle["demands"], "get" | "threadsOf"> };
  /** The zone of a time that names none. */
  zone(): string;
  now(): number;
  readAcross(thread: string): void;
  inherit(from: string, to: string): void;
  markUnknown(thread: string): void;
}
/** `who`: null when nothing of this is for the turn. */
export interface DemandsTurn { who: DemandAsker | null; thread: string; active(): boolean; readBody(): Promise<unknown> }

const stamp = (at: number): string => `${new Date(at).toISOString().slice(0, 16)}Z`;
const stands = (demand: Demand): string => (isClosed(demand.status) ? demand.status === "unconfirmed" ? "closed, unconfirmed" : demand.status : demand.status === "stalled" ? "stopped" : demand.status === "unassigned" ? "nobody has it yet" : standing(demand));

class Wrong extends Error {}

export function createInternalDemandsRoutes(deps: InternalDemandsDeps) {
  const { life, view } = deps;

  /** Without an id, the one thing this turn was asked. */
  function meant(who: DemandAsker, asked: string | undefined): string | { error: string } {
    if (asked !== undefined) return asked;
    const own = life.demandsOfTurn(who.thread!).filter((one) => { const demand = life.demands.get(one); return demand !== undefined && demand.owner === who.self && !isClosed(demand.status); });
    return own.length === 1 ? own[0]! : { error: own.length ? `This turn is for several: say which with id (${own.join(", ")}).` : "This turn has nothing of its own open: say which with id." };
  }
  function when(text: string | undefined): number | undefined {
    if (text === undefined) return undefined;
    const read = parseWhen(text, deps.now(), deps.zone());
    if (!read.ok) throw new Wrong(read.error);
    if (read.at <= deps.now()) throw new Wrong("That time is in the past.");
    return read.at;
  }

  function commandOf(call: Exclude<Call, { action: "list" | "read" }>, who: DemandAsker): DemandCommand | { error: string } {
    if (call.action === "open") {
      const { title, need, owes, urgent, check, due, evidence, to } = call, unit = to === undefined ? undefined : view.bot(who.self!)?.unit ?? null, checkAt = when(check), dueAt = when(due === "none" ? undefined : due);
      if (unit === null) return { error: "Not done: you are in no group." };
      return { do: "create", title, ...(need === undefined ? {} : { need }), ...(owes ? { owes } : {}), ...(unit ? { unit } : {}), ...(urgent === undefined ? {} : { urgent }), ...(checkAt === undefined ? {} : { checkAt }), ...(dueAt === undefined ? {} : { dueAt }), ...(evidence === undefined ? {} : { quote: evidence }) };
    }
    const id = meant(who, call.id);
    if (typeof id !== "string") return id;
    switch (call.action) {
      case "update": {
        const { title, need, owes, urgent, check, due } = call, checkAt = when(check), dueAt = due === "none" ? null : when(due);
        return { do: "update", id, ...(title === undefined ? {} : { title }), ...(need === undefined ? {} : { need }), ...(owes ? { owes } : {}), ...(urgent === undefined ? {} : { urgent }), ...(checkAt === undefined ? {} : { checkAt }), ...(dueAt === undefined ? {} : { dueAt }) };
      }
      case "close": return { do: "close", id, ...(call.evidence === undefined ? {} : { evidence: call.evidence }) };
      case "assign": return { do: "assign", id, to: call.to };
      case "link": return { do: "link", id, to: call.to, kind: call.kind };
      default: return { do: call.action, id };
    }
  }

  function whole(one: DemandDetail, demand: Demand): string {
    const facts = [stands(demand), ...(one.urgent ? ["urgent"] : []), ...(one.dueAt === null ? [] : [`due ${stamp(one.dueAt)}`]), ...(one.nextCheckAt === null ? [] : [`looked at again ${stamp(one.nextCheckAt)}`])];
    return [
      `${one.id}: ${one.title}`, `Stands: ${facts.join("; ")}`, `Asked by: ${one.requester.name ?? one.requester.kind}, ${stamp(one.createdAt)}`,
      ...(one.person ? [`Person: ${one.person}`] : []), ...(one.need ? [`Missing: ${one.need}`] : []), ...(one.quote ? [`In their words: ${one.quote}`] : []),
      ...(one.answer ? [`Answered on a board by ${one.answer.by === "operator" ? "an operator" : "the person"}: ${one.answer.text}`] : []), ...(one.evidence ? [`Evidence: ${one.evidence}`] : []),
      ...(one.parts.total ? [`Parts: ${one.parts.open} of ${one.parts.total} open`] : []),
      // Another's title may come from what another conversation read, so it is read by itself.
      ...one.links.map(({ kind, from, other }) => `Link: ${{ part: from === one.id ? "part of" : "has the part", depends: from === one.id ? "depends on" : "is waited for by", related: "related to", continues: from === one.id ? "goes on from" : "is gone on with by" }[kind]} ${other.id} (${other.status})`),
      ...one.events.slice(-EVENTS_MAX).map(({ at, kind, by }) => `${stamp(at)} ${kind} by ${by.name ?? by.kind}`),
    ].join("\n");
  }
  function read(who: DemandAsker, id: string): string | null {
    const demand = life.demands.get(id), opened: DemandOpened | null = demand ? view.open(who, id) : null;
    if (!demand || !opened) return null;
    if (opened.view === "outline") return recordsText("work of your group", `${opened.id}: ${[...(opened.label ? [opened.label] : []), stands(demand), ...(opened.owner ? [`with ${opened.owner.name}`] : [])].join("; ")}\nWhat it is about is not yours to read.`);
    const across = view.crosses(who, demand);
    if (across) deps.readAcross(who.thread!);
    if (life.wordsLost(id)) deps.markUnknown(who.thread!);
    for (const from of life.wordsFrom(id)) if (from !== who.thread) deps.inherit(from, who.thread!);
    return recordsText(across ? "work of another line of yours" : "work of yours", whole(opened, demand));
  }

  return ({ who, active, readBody }: DemandsTurn): RouteHandler => async ({ res, path, method, json }) => {
    if (path !== PATH) return PASS;
    if (method !== "POST") return json(res, 405, { error: "method not allowed" });
    if (!deps.on() || !who || who.self === undefined || who.thread === undefined) return json(res, 404, { error: MISSING });
    const sent = await readBody();
    // After the body, which may take a while to come.
    if (!active()) return json(res, 401, { error: "This turn is over." });
    const parsed = CALL.safeParse(sent);
    if (!parsed.success) return json(res, 400, { error: USAGE });
    const call = parsed.data;
    if (call.action === "list") {
      const rows = deps.listed(who);
      return json(res, 200, { text: rows.length ? recordsText("what is open here", [...rows.slice(0, LIST_MAX), ...(rows.length > LIST_MAX ? [`${rows.length - LIST_MAX} more are not listed`] : [])].join("\n")) : "Nothing is open here." });
    }
    if (call.action === "read") {
      const id = meant(who, call.id);
      if (typeof id !== "string") return json(res, 409, id);
      const text = read(who, id);
      return text === null ? json(res, 404, { error: MISSING }) : json(res, 200, { text });
    }
    let command: DemandCommand | { error: string };
    try { command = commandOf(call, who); } catch (error) { if (error instanceof Wrong) return json(res, 400, { error: error.message }); throw error; }
    if ("error" in command) return json(res, 409, command);
    const done = deps.runDemand(who, command);
    if (!done.ok) {
      const owed = command.do === "close" && done.refused === "not-yours" ? life.demands.get(command.id) : undefined;
      if (done.refused === "missing") return json(res, 404, { error: MISSING });
      return json(res, done.refused === "bad" ? 400 : 409, { error: owed?.owes === "person" ? PERSONS : command.do === "create" && done.refused === "not-yours" ? PROMISED : REFUSED[done.refused] });
    }
    const { demand } = done, next = demand.nextCheckAt === null ? "" : `; looked at again ${stamp(demand.nextCheckAt)}`;
    // Privacy: no title, since it may be of another line.
    return json(res, 200, { text: `Done. ${demand.id}: ${stands(demand)}${next}.` });
  };
}

export type InternalDemandsRoutes = ReturnType<typeof createInternalDemandsRoutes>;

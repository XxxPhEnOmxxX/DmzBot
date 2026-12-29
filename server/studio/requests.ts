// What a bot does to the structure for the person who asked (2026-12-27-91), by the operations of the Studio (apply.ts):
// it applies at once, with a receipt that can be undone, and what needs a yes is refused with the place on the screen.
// Security invariants: the authority is the person's and the bot's owner's, both asked again where it is written; a turn
// nobody began changes and reads nothing, and work a bot passed on only restricts; an id the person does not see is
// answered as one that does not exist, and nothing is said that a reader of the conversation does not see.
import { z } from "zod";

import type { StudioRequestCard } from "../../shared/org.ts";
import type { StudioView } from "../../shared/studio.ts";
import { newId } from "../contracts.ts";
import { serverLine } from "../server-lines.ts";
import type { Message, Store } from "../store.ts";
import { StudioRefusal, type StudioOperations } from "./apply.ts";
import { candidates, lookFor, sharedView, sharedViewer, summary, type BotLook, type Candidate } from "./bot-look.ts";
import { botToolNamed } from "./bot-tools.ts";
import { MAX_OPERATIONS } from "./limits.ts";
import type { StudioViewer } from "./structure.ts";
import type { ReadersOf } from "./thread-readers.ts";

export interface StudioTurn {
  botId: string;
  threadId: string;
  /** Whom the turn acts for. */
  person: string | null;
  /** The bot's owner, whose authority the turn does not go beyond (ADR 0012); null for a bot nobody owns. */
  owner: string | null;
  /** `own`: the person's own message began it; `passed`: a bot passed on what they asked for; `nobody`: anything else. */
  origin: "own" | "passed" | "nobody";
  /** The conversation holds content from outside (ADR 0022). */
  readOutside: boolean;
  /** Of the engine's call, never of two calls. */
  callId?: string;
  from?: Message["from"];
}

/** `message` is for the bot, which tells the person. */
export class StudioToolRefusal extends Error {
  readonly status: number;
  readonly code: string;
  readonly candidates?: Candidate[];
  constructor(status: number, code: string, message: string, found?: Candidate[]) {
    super(message);
    this.name = "StudioToolRefusal";
    this.status = status;
    this.code = code;
    if (found) this.candidates = found;
  }
}

/** `already`: it was so before, and there is nothing to take back. */
export type StudioDone = { applied: true; undoable: boolean; detail: string } & ({ requestId: string } | { already: true });
export type StudioUndone = { claimed: false } | { claimed: true; state: "undone" | "already_undone" } | { claimed: true; state: "invalid"; error: string; status: number; stale?: true };

type Asked = { op: string } & Record<string, unknown>;
const planSchema = z.object({ reason: z.string().trim().min(1).max(500), operations: z.array(z.looseObject({ op: z.string().min(1).max(60) })).min(1).max(MAX_OPERATIONS) }).strict();

/** Security: a closed list of what only takes away. */
const NARROWS: Readonly<Record<string, (one: Asked) => boolean>> = {
  pause: (one) => one.paused === true, set_bot_servers: (one) => one.blocked === true, set_bot_app: (one) => one.blocked === true, set_bot_skill: (one) => one.blocked === true,
};
export const narrows = (one: object): boolean => { const { op } = one as Asked; return Object.hasOwn(NARROWS, op) && NARROWS[op]!(one as Asked); };

const NOBODY = "Not done: changing the structure needs a person who asked for it, and nobody began this turn. No mandate allows it.";
const OWN_TURN = "Not done: this has to be asked for by the person, in their own message. In work a bot passed on you can only block or pause.";
const DENIED = "Not done: the person you act for may not do this, or the owner of this bot may not.";
const MISSING = "Not done: there is nothing here with that id. Call studio with look to find it.";
const WHICH = "Not done: say which one by its id, not by name. These have that name; if more than one fits, ask the person.";
const ELSEWHERE = "Not done here: not everyone who reads this conversation sees what this changes. Tell the person to ask their own DmzBot.";
const UNREAD = "Not done: DmzBot could not check who reads this conversation. Try again later.";
const CONFIRM = "Not done: this waits for the person's yes, which a conversation can not take yet. Tell them to do it on the Studio, on the item itself.";
const OUTSIDE = "Not done: this conversation read content from outside, so every change waits for the person's yes. Tell them to do it on the Studio, on the item itself.";
const ITSELF = "Not done: this would stop you in this conversation. Tell the person to pause it on the Studio, where they can also resume it.";
const WEB_ONLY = "Not done: no tool changes channels. The person does it on the Studio, in channels.";
const INVALID = "Not done: the call is not well formed. Call studio with no fields to read the operations.";

export interface StudioRequestsDeps {
  operations: Pick<StudioOperations, "preview" | "apply" | "undo">;
  /** What a person may see and do now; null for one with no active account. */
  viewer(person: string): StudioViewer | null;
  read(viewer: StudioViewer): Promise<StudioView>;
  readersOf: ReadersOf;
  /** The groups a bot is in, from its own up. */
  unitsAbove(botId: string): readonly string[];
  store: Pick<Store, "messagesFor" | "appendMessage" | "patchMessage">;
  language?(person: string): string | undefined;
}

export function createStudioRequests({ operations, viewer, read, readersOf, unitsAbove, store, language }: StudioRequestsDeps) {
  const no = (status: number, code: string, text: string, found?: Candidate[]) => new StudioToolRefusal(status, code, text, found);

  /** The person of the turn, what they see and what everyone who reads the conversation sees. */
  async function here(turn: StudioTurn) {
    if (turn.origin === "nobody" || !turn.person) throw no(403, "nobody", NOBODY);
    const who = viewer(turn.person);
    if (!who) throw no(403, "denied", DENIED);
    const others = readersOf(turn.threadId)?.filter((person) => person !== turn.person).map(viewer);
    if (!others || others.includes(null)) throw no(503, "unread", UNREAD);
    const readers = others as StudioViewer[], mine = await read(who);
    return { who, readers, mine, shared: sharedView([mine, ...await Promise.all(readers.map(read))]) };
  }

  /** The operation with the id its family takes. */
  function aimed(one: Asked, mine: StudioView, shared: StudioView): Asked {
    const field = one.op === "pause" ? "node" : "bot", asked = one[field], kinds = one.op === "pause" ? ["bot", "unit"] : ["bot"];
    if (typeof asked !== "string") throw no(400, "invalid", INVALID);
    const names = [asked, ...kinds.map((kind) => `${kind}:${asked}`)];
    const at = (view: StudioView) => view.nodes.find(({ id, kind }) => kinds.includes(kind) && names.includes(id));
    const node = at(shared);
    if (node) return { ...one, [field]: field === "bot" ? node.id.slice("bot:".length) : node.id };
    if (at(mine)) throw no(409, "elsewhere", ELSEWHERE);
    const found = candidates(shared, asked).filter(({ kind }) => kinds.includes(kind));
    throw found.length ? no(409, "which", WHICH, found) : no(404, "missing", MISSING);
  }

  /** A refusal of the executor in words for the bot. */
  function said(error: unknown, readOutside: boolean): unknown {
    if (!(error instanceof StudioRefusal)) return error;
    if (error.code === "confirm") return no(409, "confirm", readOutside ? OUTSIDE : CONFIRM);
    if (error.code === "invalid") return no(400, "invalid", INVALID);
    return error.status === 403 ? no(403, error.code, DENIED) : no(error.status, error.code, `Not done: ${serverLine("en", error.line, error.params)}`);
  }

  const receipts = (threadId: string) => store.messagesFor(threadId).filter(({ card }) => card?.studioRequest);
  const doneBy = ({ requestId, undoable = false }: StudioRequestCard, detail: string): StudioDone => ({ applied: true, undoable, detail, requestId });

  async function change(turn: StudioTurn, body: unknown): Promise<StudioDone> {
    if (turn.origin === "nobody" || !turn.person) throw no(403, "nobody", NOBODY);
    const parsed = planSchema.safeParse(body);
    if (!parsed.success) throw no(400, "invalid", INVALID);
    const { reason } = parsed.data, asked = parsed.data.operations as Asked[];
    for (const { op } of asked) {
      const by = botToolNamed(op);
      if (!by) throw no(400, "invalid", INVALID);
      if ("none" in by) throw no(403, "web-only", WEB_ONLY);
      if (by.tool !== "studio") throw no(400, "other-tool", `Not done: ${op} is done by the tool ${by.tool}.`);
    }
    if (turn.origin !== "own" && !asked.every(narrows)) throw no(403, "own-turn", OWN_TURN);
    const { who, readers, mine, shared } = await here(turn);
    const wanted = asked.map((one) => aimed(one, mine, shared));
    const stops = new Set([`bot:${turn.botId}`, ...unitsAbove(turn.botId).map((id) => `unit:${id}`)]);
    if (wanted.some((one) => one.op === "pause" && one.paused === true && stops.has(one.node as string))) throw no(409, "itself", ITSELF);

    const owner = turn.owner === null ? null : viewer(turn.owner);
    if (!owner) throw no(403, "denied", DENIED);
    const { readOutside } = turn, by = sharedViewer(who, readers), bounded = owner.person !== who.person;
    try {
      const seen = await operations.preview(by, wanted, "bot", { readOutside });
      if (seen.hidden) throw no(409, "elsewhere", ELSEWHERE);
      if (seen.confirm) throw new StudioRefusal(409, "confirm", "server.studio.refused.confirm");
      const { change: made, undoable } = await operations.apply(by, wanted, undefined, { via: "bot", botId: turn.botId, readOutside, ...(bounded ? { owner } : {}) });
      const spoken = language?.(who.person), detail = [serverLine(spoken, "server.org.why", { reason }), ...seen.lines].join("\n");
      if (made === null) return { applied: true, already: true, undoable: false, detail };
      const request: StudioRequestCard = {
        requestId: newId(), botId: turn.botId, threadId: turn.threadId, person: who.person, reason, operations: wanted, change: made, undoable, ...(turn.callId ? { callId: turn.callId } : {}), result: { state: "applied" },
      };
      store.appendMessage(turn.threadId, { role: "bot", kind: "options", ...(turn.from ? { from: turn.from } : {}), card: {
        title: serverLine(spoken, "server.studio.changedTitle"), subtitle: detail, options: [], answered: "allow", autoApplied: true, requestId: request.requestId, tool: "studio", studioRequest: request,
      } });
      return doneBy(request, detail);
    } catch (error) {
      throw said(error, readOutside);
    }
  }

  /** The calls under way, so that one the engine sends twice is done once; a finished one is known by its receipt. */
  const underWay = new Map<string, Promise<StudioDone>>();

  return {
    /** With no words, the shape of the structure. */
    async look(turn: StudioTurn, query?: string): Promise<BotLook | ReturnType<typeof summary>> {
      const { shared } = await here(turn);
      return query?.trim() ? lookFor(shared, query) : summary(shared);
    },

    async submit(turn: StudioTurn, body: unknown): Promise<StudioDone> {
      const { callId, threadId } = turn;
      if (!callId) return change(turn, body);
      const key = JSON.stringify([threadId, turn.botId, callId]), running = underWay.get(key);
      if (running) return running;
      const card = receipts(threadId).find(({ card: one }) => one!.studioRequest!.callId === callId && one!.studioRequest!.botId === turn.botId)?.card;
      if (card) return doneBy(card.studioRequest!, card.subtitle);
      const work = change(turn, body).finally(() => underWay.delete(key));
      underWay.set(key, work);
      return work;
    },

    /** The receipt's Undo, a touch of the person: what giving back asks a yes for is for the Studio, once it is not just done. */
    async undo({ threadId, requestId, person }: { threadId: string; requestId: string; person: string | null | undefined }): Promise<StudioUndone> {
      const message = receipts(threadId).find(({ card }) => card!.requestId === requestId), card = message?.card, request = card?.studioRequest;
      if (!message || !card?.autoApplied || !request?.change || !request.undoable) return { claimed: false };
      if (card.undone) return { claimed: true, state: "already_undone" };
      const refuse = (error: string, status: number, stale?: true): StudioUndone => ({ claimed: true, state: "invalid", error, status, ...(stale ? { stale } : {}) });
      const who = person === request.person ? viewer(person) : null;
      if (!who) return refuse("Only the person who asked can undo this.", 403);
      const settle = (state: "undone" | "already_undone", note?: string): StudioUndone => {
        store.patchMessage(threadId, message.id, { card: { ...card, undone: true, ...(note ? { undoneNote: note } : {}) } });
        return { claimed: true, state };
      };
      try {
        return settle("undone", (await operations.undo(who, request.change)).notice);
      } catch (error) {
        if (!(error instanceof StudioRefusal)) throw error;
        // Undone from the screen meanwhile.
        if (error.code === "undone") return settle("already_undone");
        const line = error.code === "confirm" ? "server.studio.undoLate" : error.line;
        return refuse(serverLine(language?.(who.person), line, error.params), error.status, error.code === "stale" ? true : undefined);
      }
    },
  };
}
export type StudioRequests = ReturnType<typeof createStudioRequests>;

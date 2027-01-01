// What a bot does to the structure for the person who asked (2026-12-27-91), by the operations of the Studio (apply.ts):
// it applies at once, with a receipt that can be undone, and what needs a yes waits on a card for that person's.
// Security invariants: the authority is the person's and the bot's owner's, both asked again where it is written; a turn
// nobody began changes and reads nothing, and work a bot passed on only restricts and opens no card; an id the person does
// not see is answered as one that does not exist, and nothing is said that a reader of the conversation does not see. A card
// is only what was shown: everything is asked again at the yes, which is to that preview and to no other. A past change is
// there only for who the History view gives it to, and is taken back only as far as a bot may do each part of it.
import { isDeepStrictEqual } from "node:util";

import { z } from "zod";

import type { StudioRequestCard } from "../../shared/org.ts";
import type { StudioHistory, StudioHistoryRow } from "../../shared/studio-history.ts";
import type { StudioPreview, StudioView } from "../../shared/studio.ts";
import type { StudioAsk } from "../../shared/studio-asks.ts";
import { newId } from "../contracts.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import type { Message, Store } from "../store.ts";
import { StudioRefusal, type StudioOperations } from "./apply.ts";
import { candidates, lookFor, sharedView, sharedViewer, summary, type BotLook, type Candidate } from "./bot-look.ts";
import { botToolNamed } from "./bot-tools.ts";
import { nodesOf } from "./nodes-of.ts";
import type { Changes, StoredOperation } from "./changes.ts";
import { PAGE } from "./history.ts";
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

/** `already`: it was so before, and there is nothing to take back. `pending`: a card waits for the person's yes. */
export type StudioDone =
  | ({ applied: true; undoable: boolean; detail: string } & ({ requestId: string } | { already: true }))
  | { applied: false; state: "pending"; detail: string; requestId: string };
export interface StudioAnswer { status: number; body: Record<string, unknown> }
export type StudioUndone = { claimed: false } | { claimed: true; state: "undone" | "already_undone" } | { claimed: true; state: "invalid"; error: string; status: number; stale?: true };

/** Of the asker's History view, how many pages one listing reads where others read too. */
const PAGES_BACK = 10;
/** `look` with this word lists the past changes. */
const CHANGES = "changes";
type Instant = string;
export interface PastChange extends Omit<StudioHistoryRow, "at" | "undone"> { at: Instant; undone?: { at: Instant; by: string | null } }
/** `more`: there are older ones. */
export interface PastChanges { changes: PastChange[]; more: boolean }

type Asked = { op: string } & Record<string, unknown>;
const undoSchema = z.object({ op: z.literal("undo"), change: z.string().min(1).max(64) }).strict();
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
const CONFIRM = "Not done: what this changes is no longer as it was when you asked. Call studio again.";
const WEB_ONLY = "Not done: no tool changes channels. The person does it on the Studio, in channels.";
const INVALID = "Not done: the call is not well formed. Call studio with no fields to read the operations.";
const STUDIO_ONLY = "Not done: no tool takes this change back. The person does it on the Studio, in the history of changes.";

/** The fields of a kept operation that may name a node. */
const NAMING = ["node", "bot", "group", "parent", "coordinator", "after"] as const;
/** Whether any of them names what the view does not have. */
function namesBeyond({ nodes }: StudioView, operations: readonly StoredOperation[]): boolean {
  const ids = new Set(nodes.map(({ id }) => id));
  return operations.some((one) => NAMING.some((field) => {
    const value = one[field];
    return typeof value === "string" && value !== "top" && value !== "none" && ![value, `bot:${value}`, `unit:${value}`].some((id) => ids.has(id));
  }));
}

/** A row as the asker reads it, without what another reader is not told the same. */
function common({ by, bot, node, undone, undoable, ...row }: StudioHistoryRow, theirs: StudioHistoryRow): StudioHistoryRow {
  return {
    ...row, by: by === theirs.by ? by : null, ...(bot !== undefined && bot === theirs.bot ? { bot } : {}), ...(node !== undefined && node === theirs.node ? { node } : {}),
    undoable: undoable && theirs.undoable, ...(undone ? { undone: { at: undone.at, by: undone.by === theirs.undone?.by ? undone.by : null } } : {}),
  };
}
const instant = (at: number): Instant => new Date(at).toISOString();

export interface StudioRequestsDeps {
  operations: Pick<StudioOperations, "preview" | "apply" | "undo" | "previewUndo">;
  /** The History view's own reading, its lines in the language of `spokenTo`. */
  history(viewer: StudioViewer, ask: { ids?: readonly string[]; before?: string }, spokenTo: string): Promise<StudioHistory>;
  changes: Pick<Changes, "find">;
  /** What a person may see and do now; null for one with no active account. */
  viewer(person: string): StudioViewer | null;
  read(viewer: StudioViewer): Promise<StudioView>;
  readersOf: ReadersOf;
  /** The groups a bot is in, from its own up. */
  unitsAbove(botId: string): readonly string[];
  store: Pick<Store, "messagesFor" | "appendMessage" | "patchMessage">;
  /** The bot's owner now; null for a bot nobody owns. */
  ownerOf(botId: string): string | null;
  language?(person: string): string | undefined;
  /** A change now has a receipt in the conversation, which the mark on the map takes it back by. */
  carded?(receipt: { change: string; threadId: string; requestId: string }): void;
}

export function createStudioRequests({ operations, history, changes, viewer, read, readersOf, unitsAbove, ownerOf, store, language, carded }: StudioRequestsDeps) {
  const no = (status: number, code: string, text: string, found?: Candidate[]) => new StudioToolRefusal(status, code, text, found);

  /** The person of the turn, what they see and what everyone who reads the conversation sees. */
  async function here(turn: Pick<StudioTurn, "origin" | "person" | "threadId">) {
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
  function said(error: unknown): unknown {
    if (!(error instanceof StudioRefusal)) return error;
    if (error.code === "confirm" || error.code === "changed") return no(409, "confirm", CONFIRM);
    if (error.code === "invalid") return no(400, "invalid", INVALID);
    return error.status === 403 ? no(403, error.code, DENIED) : no(error.status, error.code, `Not done: ${serverLine("en", error.line, error.params)}`);
  }

  type Here = Awaited<ReturnType<typeof here>>;

  /** The rows of the History view that every reader of the conversation has too: as far back as fills a page of them, and
   * no further than `PAGES_BACK`. */
  async function past({ who, readers }: Here, ask: { ids?: readonly string[] } = {}): Promise<StudioHistory> {
    const read = async (from: { ids?: readonly string[]; before?: string }) => {
      const page = await history(who, from, who.person);
      let rows = page.rows;
      for (const reader of readers) {
        const theirs = new Map((await history(reader, { ids: rows.map(({ id }) => id) }, who.person)).rows.map((row) => [row.id, row]));
        rows = rows.flatMap((row) => { const one = theirs.get(row.id); return one && isDeepStrictEqual(one.lines, row.lines) ? [common(row, one)] : []; });
      }
      return { rows, next: page.next };
    };
    let { rows, next } = await read(ask);
    for (let pages = 1; pages < PAGES_BACK && next !== undefined && rows.length < PAGE; pages++) {
      const older = await read({ before: next });
      rows = [...rows, ...older.rows];
      next = older.next;
    }
    const more = rows.length > PAGE ? rows[PAGE - 1]!.id : next;
    return { rows: rows.slice(0, PAGE), ...(more !== undefined ? { next: more } : {}) };
  }

  /** Why something changed names a node, which a reader may not see. */
  async function unnaming<T>({ readers, shared }: Here, work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      const name = error instanceof StudioRefusal && error.code === "stale" ? error.params?.name : undefined;
      if (name === undefined || !readers.length || shared.nodes.some((node) => node.name === name)) throw error;
      throw new StudioRefusal(409, "stale", "server.studio.since.hidden");
    }
  }

  const keptUndo = (id: string): readonly StoredOperation[] => changes.find(id)?.undo ?? [];
  /** What a request would do to the structure, by operation. */
  const affected = (operations: readonly Asked[]): readonly Asked[] => (operations[0]?.op === "undo" ? keptUndo(String(operations[0].change)) : operations);

  /** A past change the person and every reader are offered, and what taking it back by this bot would do now. */
  async function takingBack(at: Here, id: string, ownerKey: string | null, readOutside: boolean) {
    const { who, readers, shared } = at;
    if (!(await history(who, { ids: [id] }, who.person)).rows.length) throw no(404, "missing", MISSING);
    const [row] = (await past(at, { ids: [id] })).rows;
    if (!row) throw no(409, "elsewhere", ELSEWHERE);
    const back = keptUndo(id);
    if (back.some(({ op }) => { const by = botToolNamed(op); return by !== null && "none" in by; })) throw no(403, "web-only", WEB_ONLY);
    if (!row.undoable && !row.undone) throw no(409, "not-undoable", `Not done: ${serverLine("en", "server.studio.refused.notUndoable")}`);
    if (readers.length && namesBeyond(shared, [...back, ...changes.find(id)!.operations])) throw no(409, "elsewhere", ELSEWHERE);
    const { by, owner } = bounds(ownerKey, who, readers), terms = { via: "bot" as const, readOutside, ...(owner ? { owner } : {}) };
    const seen = await unnaming(at, () => operations.previewUndo(by, id, terms));
    // What it shows is a whole text, which no reading of the structure says who else may see.
    if (seen.hidden || (readers.length && seen.shown.length)) throw no(409, "elsewhere", ELSEWHERE);
    return { back, seen, undo: () => unnaming(at, () => operations.undo(by, id, seen.mark, terms)) };
  }

  const receipts = (threadId: string) => store.messagesFor(threadId).filter(({ card }) => card?.studioRequest);
  const doneBy = ({ requestId, undoable = false, result }: StudioRequestCard, detail: string): StudioDone =>
    (result?.state === "applied" ? { applied: true, undoable, detail, requestId } : { applied: false, state: "pending", detail, requestId });

  /** The authority of the person, bounded by what all who read the conversation see and by the bot's owner (ADR 0012). */
  function bounds(ownerKey: string | null, who: StudioViewer, readers: StudioViewer[]) {
    const owner = ownerKey === null ? null : viewer(ownerKey);
    if (!owner) throw no(403, "denied", DENIED);
    return { by: sharedViewer(who, readers), ...(owner.person !== who.person ? { owner } : {}) };
  }

  const say = (person: string) => (key: ServerLineKey, params?: Record<string, string>) => serverLine(language?.(person), key, params);
  /** A card that waits for the yes to `preview`. */
  function asking(request: StudioRequestCard, preview: StudioPreview, from?: Message["from"]): { detail: string; requestId: string } {
    const line = say(request.person), detail = [line("server.org.why", { reason: request.reason }), ...preview.lines].join("\n"), requestId = newId();
    const itself = stopsItself(request.botId, affected(request.operations as Asked[])) ? [line("server.studio.itself")] : [];
    store.appendMessage(request.threadId, { role: "bot", kind: "options", ...(from ? { from } : {}), card: {
      title: line("server.studio.changeTitle"), subtitle: [detail, ...preview.shown, ...itself].join("\n"), options: ["Confirm", "Cancel"], fixedOptions: true, requestId, tool: "studio",
      studioRequest: { ...request, requestId, mark: preview.mark },
    } });
    return { detail: [detail, ...itself].join("\n"), requestId };
  }

  /** Whether it stops the bot of the conversation, which always waits for the yes: it stops answering there. */
  function stopsItself(botId: string, wanted: readonly Asked[]): boolean {
    const stops = new Set([`bot:${botId}`, ...unitsAbove(botId).map((id) => `unit:${id}`)]);
    return wanted.some((one) => one.op === "pause" && one.paused === true && stops.has(one.node as string));
  }

  async function change(turn: StudioTurn, body: unknown): Promise<StudioDone> {
    if (turn.origin === "nobody" || !turn.person) throw no(403, "nobody", NOBODY);
    const parsed = planSchema.safeParse(body);
    if (!parsed.success) throw no(400, "invalid", INVALID);
    const { reason } = parsed.data, asked = parsed.data.operations as Asked[];
    if (asked.some(({ op }) => op === "undo")) return takeBack(turn, reason, asked);
    for (const { op } of asked) {
      const by = botToolNamed(op);
      if (!by) throw no(400, "invalid", INVALID);
      if ("none" in by) throw no(403, "web-only", WEB_ONLY);
      if (by.tool !== "studio") throw no(400, "other-tool", `Not done: ${op} is done by the tool ${by.tool}.`);
    }
    if (turn.origin !== "own" && !asked.every(narrows)) throw no(403, "own-turn", OWN_TURN);
    const { who, readers, mine, shared } = await here(turn);
    const wanted = asked.map((one) => aimed(one, mine, shared));
    const itself = stopsItself(turn.botId, wanted), { readOutside } = turn, { by, owner } = bounds(turn.owner, who, readers);
    try {
      // Security: it names who a bot is shared with, which only who edits it reads, so this is asked before anything, a
      // refusal of the preview included.
      const shares = wanted.filter((one) => one.op === "set_bot_audience");
      if (shares.some((one) => readers.some((reader) => reader.visible.level(one.bot as string) !== "edit"))) throw no(409, "elsewhere", ELSEWHERE);
      const seen = await operations.preview(by, wanted, "bot", { readOutside, owner });
      if (seen.hidden) throw no(409, "elsewhere", ELSEWHERE);
      const request = { requestId: newId(), botId: turn.botId, threadId: turn.threadId, person: who.person, reason, operations: wanted, ...(readOutside ? { readOutside } : {}), ...(turn.callId ? { callId: turn.callId } : {}) };
      if (seen.confirm || itself) {
        if (turn.origin !== "own") throw no(403, "own-turn", OWN_TURN);
        return { applied: false, state: "pending", ...asking(request, seen, turn.from) };
      }
      const { change: made, undoable } = await operations.apply(by, wanted, undefined, { via: "bot", botId: turn.botId, readOutside, ...(owner ? { owner } : {}) });
      const line = say(who.person), detail = [line("server.org.why", { reason }), ...seen.lines].join("\n");
      if (made === null) return { applied: true, already: true, undoable: false, detail };
      const receipt: StudioRequestCard = { ...request, change: made, undoable, result: { state: "applied" } };
      receipted(receipt, detail, turn.from);
      carded?.({ change: made, threadId: turn.threadId, requestId: receipt.requestId });
      return doneBy(receipt, detail);
    } catch (error) {
      throw said(error);
    }
  }

  /** The card of what was applied at once. */
  function receipted(receipt: StudioRequestCard, detail: string, from?: Message["from"]): void {
    store.appendMessage(receipt.threadId, { role: "bot", kind: "options", ...(from ? { from } : {}), card: {
      title: say(receipt.person)("server.studio.changedTitle"), subtitle: detail, options: [], answered: "allow", autoApplied: true, requestId: receipt.requestId, tool: "studio", studioRequest: receipt,
    } });
  }

  /** `{ op: "undo", change }`, alone in its call. What gives or takes access waits for the yes, the author's own too. */
  async function takeBack(turn: StudioTurn, reason: string, asked: Asked[]): Promise<StudioDone> {
    const parsed = undoSchema.safeParse(asked[0]);
    if (asked.length !== 1 || !parsed.success) throw no(400, "invalid", INVALID);
    if (turn.origin !== "own") throw no(403, "own-turn", OWN_TURN);
    const at = await here(turn), { readOutside } = turn, { change: id } = parsed.data;
    try {
      const { back, seen, undo } = await takingBack(at, id, turn.owner, readOutside);
      const request = { requestId: newId(), botId: turn.botId, threadId: turn.threadId, person: at.who.person, reason, operations: [parsed.data], ...(readOutside ? { readOutside } : {}), ...(turn.callId ? { callId: turn.callId } : {}) };
      if (seen.confirm || seen.gains.length || seen.losses.length || stopsItself(turn.botId, back)) return { applied: false, state: "pending", ...asking(request, seen, turn.from) };
      const { notice } = await undo();
      const detail = [say(at.who.person)("server.org.why", { reason }), ...seen.lines, ...(notice ? [notice] : [])].join("\n");
      const receipt: StudioRequestCard = { ...request, change: id, undoable: false, result: { state: "applied" } };
      receipted(receipt, detail, turn.from);
      return doneBy(receipt, detail);
    } catch (error) {
      if (error instanceof StudioRefusal && error.code === "wrong-path") throw no(403, "wrong-path", STUDIO_ONLY);
      throw said(error);
    }
  }

  /** What the card of a request would do now, and how its yes does it. */
  async function carriedOut(at: Here, request: StudioRequestCard): Promise<{ seen: StudioPreview; apply(): Promise<{ done: Partial<StudioRequestCard>; notice?: string }> }> {
    const { botId, readOutside = false } = request, asked = request.operations as Asked[];
    if (asked[0]?.op === "undo") {
      const id = String(asked[0].change), { seen, undo } = await takingBack(at, id, ownerOf(botId), readOutside);
      return { seen, apply: async () => {
        const { notice } = await undo();
        return { done: { change: id, undoable: false }, ...(notice ? { notice } : {}) };
      } };
    }
    const wanted = asked.map((one) => aimed(one, at.mine, at.shared));
    const { by, owner } = bounds(ownerOf(botId), at.who, at.readers);
    const seen = await operations.preview(by, wanted, "bot", { readOutside, owner });
    return { seen, async apply() {
      const { change: made, undoable } = await operations.apply(by, wanted, request.mark, { via: "bot", botId, readOutside, ...(owner ? { owner } : {}) });
      return { done: { ...(made === null ? {} : { change: made }), undoable } };
    } };
  }

  /** Why a yes was not taken, in the person's words. */
  const WHY: Partial<Record<string, ServerLineKey>> = { denied: "server.org.failed.denied", missing: "server.studio.refused.missing", elsewhere: "server.studio.refused.elsewhere" };

  async function settle(message: Message, request: StudioRequestCard, behavior: string): Promise<StudioAnswer> {
    const card = message.card!, { threadId, person } = request;
    const close = (patch: Partial<NonNullable<Message["card"]>>, made: Partial<StudioRequestCard>) =>
      store.patchMessage(threadId, message.id, { card: { ...card, ...patch, studioRequest: { ...request, ...made } } });
    const answered = (state: "applied" | "denied" | "failed", error?: string): StudioAnswer =>
      ({ status: 200, body: { ok: true, outcome: state === "applied" ? "allowed-once" : "rejected", result: { state, ...(error ? { error } : {}) }, alreadySettled: false } });
    if (behavior === "deny") {
      close({ answered: "deny" }, { result: { state: "denied" } });
      return answered("denied");
    }
    /** The card is closed, and the new preview asks for another yes on a card of its own. */
    const swap = (preview: StudioPreview): StudioAnswer => {
      const error = say(person)("server.studio.refused.changed");
      close({ expired: true, options: [], held: error }, {});
      asking(request, preview, message.from);
      return { status: 409, body: { error } };
    };
    try {
      const { seen, apply } = await carriedOut(await here({ origin: "own", person, threadId }), request);
      if (seen.hidden) throw no(409, "elsewhere", "");
      if (seen.mark !== request.mark) return swap(seen);
      const { done, notice } = await apply();
      close({ answered: "allow", ...(notice ? { subtitle: `${card.subtitle}\n${notice}` } : {}) }, { ...done, result: { state: "applied" } });
      if (done.change && done.undoable) carded?.({ change: done.change, threadId, requestId: request.requestId });
      return answered("applied");
    } catch (error) {
      if (error instanceof StudioRefusal && error.code === "changed" && error.preview) return swap(error.preview);
      // It may be read the next time: the card stays.
      if (error instanceof StudioToolRefusal && error.code === "unread") return { status: 503, body: { error: say(person)("server.studio.refused.unreachable") } };
      if (!(error instanceof StudioRefusal || error instanceof StudioToolRefusal)) throw error;
      const why = error instanceof StudioRefusal ? say(person)(error.line, error.params) : say(person)(WHY[error.code] ?? "server.studio.refused.since");
      close({ expired: true, options: [], held: why }, { result: { state: "failed", error: why } });
      return answered("failed", why);
    }
  }

  /** The yeses being taken, so that two at once write once. */
  const answering = new Map<string, Promise<StudioAnswer>>();

  /** The calls under way, so that one the engine sends twice is done once; a finished one is known by its receipt. */
  const underWay = new Map<string, Promise<StudioDone>>();

  return {
    /** With no words, the shape of the structure; `changes`, what was changed last. */
    async look(turn: StudioTurn, query?: string): Promise<BotLook | ReturnType<typeof summary> | PastChanges> {
      const at = await here(turn), words = query?.trim();
      // A bot or a group of that very name, which every reader sees, is what is being looked for.
      if (words === CHANGES && !at.shared.nodes.some(({ kind, name }) => (kind === "bot" || kind === "unit") && name.trim().toLowerCase() === CHANGES)) {
        const { rows, next } = await past(at);
        return { more: next !== undefined, changes: rows.map(({ at: made, undone, ...row }) => ({ ...row, at: instant(made), ...(undone ? { undone: { at: instant(undone.at), by: undone.by } } : {}) })) };
      }
      return words ? lookFor(at.shared, words) : summary(at.shared);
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

    /** A card of this tool that waits, for who asked: what it would do now, and on which nodes. Security: told to who
     * may answer it on the conversation and to nobody else; null to them. `closed` once there is nothing to answer. */
    async pending({ threadId, requestId, person }: { threadId: string; requestId: string; person: string }): Promise<StudioAsk | "closed" | null> {
      const card = receipts(threadId).find(({ card: one }) => one!.requestId === requestId)?.card, request = card?.studioRequest;
      if (!card || !request || card.answered || card.dismissed || card.expired) return "closed";
      if (request.person !== person || !viewer(person)?.visible.thread(threadId)) return null;
      const unread: StudioAsk = { threadId, requestId, reason: request.reason, nodes: [], preview: null };
      try {
        const at = await here({ origin: "own", person, threadId }), asked = request.operations as Asked[];
        const touched = affected(asked), { seen } = await carriedOut(at, request);
        if (seen.hidden) return unread;
        const lines = stopsItself(request.botId, touched) ? [...seen.lines, say(person)("server.studio.itself")] : seen.lines;
        return { ...unread, nodes: [...new Set(touched.flatMap((one) => nodesOf(one as StoredOperation)))], preview: { ...seen, lines } };
      } catch (error) {
        // One card's preview never takes the other requests of the map with it.
        if (!(error instanceof StudioRefusal || error instanceof StudioToolRefusal)) console.error(`studio: a request's preview could not be read (${error instanceof Error ? error.message : "unknown"})`);
        return unread;
      }
    },

    /** The yes or no to a card. Null when no card of this tool has the id; the map answers by it too. */
    answer({ threadId, requestId, behavior, person }: { threadId: string; requestId: string; behavior: string; person: string | null | undefined }): StudioAnswer | Promise<StudioAnswer> | null {
      const message = receipts(threadId).find(({ card }) => card!.requestId === requestId), card = message?.card, request = card?.studioRequest;
      if (!message || !card || !request) return null;
      if (behavior !== "allow" && behavior !== "deny") return { status: 400, body: { error: "Answer with Confirm or Cancel." } };
      if (person !== request.person) return { status: 403, body: { error: "Only the person who asked can answer this." } };
      const key = JSON.stringify([threadId, requestId]), running = answering.get(key);
      if (running) return running.then(({ status, body }) => ({ status, body: { ...body, alreadySettled: true } }));
      if (card.answered || card.dismissed || card.expired) return { status: 200, body: { ok: true, outcome: request.result?.state === "applied" ? "allowed-once" : "rejected", alreadySettled: true } };
      const work = settle(message, request, behavior).finally(() => answering.delete(key));
      answering.set(key, work);
      return work;
    },

    /** The Undo of a receipt or of a card said yes to, a touch of the person: what giving back asks a yes for is for the Studio, once it is not just done. */
    async undo({ threadId, requestId, person }: { threadId: string; requestId: string; person: string | null | undefined }): Promise<StudioUndone> {
      const message = receipts(threadId).find(({ card }) => card!.requestId === requestId), card = message?.card, request = card?.studioRequest;
      if (!message || card?.answered !== "allow" || !request?.change || !request.undoable) return { claimed: false };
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
        // Too late for the card to give access back: its Undo gives way to the line of the history.
        const late = error.code === "confirm";
        if (late) store.patchMessage(threadId, message.id, { card: { ...card, studioRequest: { ...request, undoLate: true } } });
        // The reason is the true one: the yes is for giving back (or for what they can't read), or else for taking away.
      const why = error.preview && (error.preview.hidden || error.preview.gains.length) ? "server.org.undoLate" : "server.studio.undoLateTakes";
      const line = late ? why : error.line;
        return refuse(serverLine(language?.(who.person), line, error.params), error.status, error.code === "stale" ? true : undefined);
      }
    },
  };
}
export type StudioRequests = ReturnType<typeof createStudioRequests>;

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { STUDIO_ROOT, type StudioNode, type StudioView } from "../../shared/studio.ts";
import { createChanges, type NewChange, type StoredOperation } from "./changes.ts";
import { createStudioHistory } from "./history-reader.ts";
import { createStudioOperations, type OperationFamily } from "./apply.ts";
import type { BotLook } from "./bot-look.ts";
import { resourceFamily } from "./resource-operations.ts";
import { createStudioRequests, narrows, StudioToolRefusal, type StudioTurn } from "./requests.ts";
import type { StudioViewer } from "./structure.ts";
import { activePerson, temporaryIdentity } from "../identity/test-fixtures.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";

const UNITS = new Map([["ops", { name: "Oficina", parentId: null, archived: false }], ["desk", { name: "Mesa", parentId: null, archived: false }]]);
type Person = { may: Set<string>; edits: Set<string>; unseen: Set<string>; units: Set<string>; active: boolean };
let identity: ReturnType<typeof temporaryIdentity>;
let bots: { id: string; name: string; unitId?: string; mcpServers?: string[] }[];
let people: Record<string, Person>, ana: string, rui: string, owner: string;
let paused: Set<string>, readers: string[] | null, cards: any[], between: () => void, planned: StudioViewer[];
/** Who holds the floor of a bot's servers, asked in the preview. */
let opens: (who: StudioViewer) => boolean;
/** An operation the test takes out of the bot's path. */
let screenOnly: string | null;
/** Whether the reading has a channel. */
let withChannel: boolean;
/** A whole text the preview shows. */
let shows: string | null;
/** Whether the preview says part of it is kept from the person. */
let hides: boolean;
/** Whether the preview asks the yes, as of a release or of a move that only takes away. */
let asks: boolean;
/** What a run says it could not put back. */
let notice: string | null;

const person = (more: Partial<Person> = {}): Person => ({ may: new Set(["server.manage", "connectors.manage"]), edits: new Set(["till", "twin"]), unseen: new Set(), units: new Set(["ops"]), active: true, ...more });
const viewer = (key: string): StudioViewer | null => {
  const who = people[key];
  if (!who?.active) return null;
  return {
    person: key, auth: { kind: "session", via: "cookie", session: { id: "", userId: key }, principal: { permissions: new Set(who.may) } } as unknown as RequestAuth,
    visible: { bot: (id: string) => !who.unseen.has(id), level: (id: string) => (who.edits.has(id) ? "edit" : "chat"), thread: () => !who.unseen.has("thread") } as unknown as StudioViewer["visible"],
  };
};
const read = async (who: StudioViewer): Promise<StudioView> => {
  const node = (id: string, kind: string, name: string): StudioNode => ({ id, kind, name, can: [] });
  const seen = bots.filter(({ id }) => who.visible.bot(id));
  return {
    version: "v", root: STUDIO_ROOT, items: [], links: [], unavailable: [],
    nodes: [node(STUDIO_ROOT, "company", "Empresa"), ...[...UNITS].map(([id, { name }]) => node(`unit:${id}`, "unit", name)), ...seen.map((bot) => node(`bot:${bot.id}`, "bot", bot.name)), ...(withChannel ? [node("channel:c1", "channel", "Zap")] : [])],
    places: [...[...UNITS.keys()].map((id) => ({ node: `unit:${id}`, parent: STUDIO_ROOT })), ...seen.map((bot) => ({ node: `bot:${bot.id}`, parent: `unit:${bot.unitId}` }))],
  };
};
function make() {
  const family = resourceFamily({
    release: { servers: () => ["notas", "erp"].map((name) => ({ name, server: { type: "http", url: `https://${name}.example/mcp`, enabled: true } })), state: () => ({ all: true, bots: [], groups: [] }) } as never,
    bots: () => bots, units: () => UNITS, cutTakesEffect: () => "now", opens: (who) => opens(who),
    saveServers: (_who, bot, list) => void Object.assign(bots.find(({ id }) => id === bot.id)!, { mcpServers: list }),
    pauses: {
      paused: (kind, id) => paused.has(`${kind}:${id}`), manages: (key, unit) => people[key]!.units.has(unit),
      set: async (_who, one) => { if (one.paused) paused.add(`${one.kind}:${one.id}`); else paused.delete(`${one.kind}:${one.id}`); },
    },
  });
  const narrowed = screenOnly ? { ...family.operations, [screenOnly]: { ...family.operations[screenOnly]!, paths: ["screen" as const] } } : family.operations;
  /** What the test says of the outcome, the same in the preview and where it is written. */
  const kept = () => ({ ...(hides ? { hidden: true } : {}), ...(asks ? { confirm: true } : {}) });
  const interrupted: OperationFamily = { ...family, operations: narrowed,
    run: (who, operations, hooks, via, by) => family.run(who, operations, { ...hooks, expect: (outcome) => hooks.expect({ ...outcome, ...kept() }), record: (outcome) => hooks.record(notice === null ? outcome : { ...outcome, notices: [notice] }) }, via, by), rehearse: async (...args) => { planned.push(args[0]); const seen = await family.rehearse(...args); between(); const told = { ...seen, ...kept() }; return shows === null ? told : { ...told, shown: [shows] }; } };
  const ids: Record<string, string> = { [ana]: "ana", [rui]: "rui", [owner]: "owner" };
  const changes = createChanges(identity.db), idFor = (key: string) => idOf[key] ?? ids[key]!;
  const history = createStudioHistory({
    changes, view: read, groups: (key) => [...people[key]!.units].map((id) => ({ id, manages: true })), linkEnded: () => false, gone: () => false,
    personName: (key) => key, personId: idFor,
  });
  const operations = createStudioOperations({ families: [interrupted], changes, version: () => 1, personId: (key) => idOf[key] ?? ids[key]!, nodeName: (_who, node) => bots.find((bot) => `bot:${bot.id}` === node)?.name ?? null, asNow: (who) => viewer(who.person), now: () => Date.now() });
  return createStudioRequests({
    history, changes, operations, viewer, read, carded: (receipt) => void cardedSeen.push(receipt), readersOf: () => readers, ownerOf: () => botOwnerNow, unitsAbove: (id) => { const unit = bots.find((bot) => bot.id === id)?.unitId; return unit ? [unit] : []; },
    store: { messagesFor: () => cards, appendMessage: (_thread, message) => { const made = { ...message, id: `m${cards.length}` }; cards.push(made); return made as never; }, patchMessage: (_thread, id, patch) => void Object.assign(cards.find((one) => one.id === id), patch) as never },
  });
}
let idOf: Record<string, string>, botOwnerNow: string | null;
let cardedSeen: { change: string; threadId: string; requestId: string }[];
const turn = (more: Partial<StudioTurn> = {}): StudioTurn => ({ botId: "main", threadId: "t", person: ana, owner: ana, origin: "own", readOutside: false, ...more });
const refused = async (work: Promise<unknown>) => {
  try { await work; } catch (error) { if (error instanceof StudioToolRefusal) return { status: error.status, code: error.code, text: error.message, candidates: error.candidates }; throw error; }
  throw new Error("it was not refused");
};
const rows = () => identity.db.prepare('SELECT "by", via, bot_id FROM org_changes').all().map((row) => ({ ...row }));
const ask = (...operations: object[]) => ({ reason: "Pedido", operations });
const block = (blocked = true, bot = "bot:till") => ({ op: "set_bot_servers", bot, server: "notas", blocked });
const pause = (node = "bot:till", on = true) => ({ op: "pause", node, paused: on });
const untouched = () => { expect(rows()).toEqual([]); expect(cards).toEqual([]); expect([...paused]).toEqual([]); expect(bots.every((bot) => bot.mcpServers === undefined)).toBe(true); };

beforeEach(() => {
  planned = [];
  identity = temporaryIdentity();
  const made = ["ana@x.test", "rui@x.test", "owner@x.test"].map((email) => activePerson(identity.db, email, "admin").id);
  [ana, rui, owner] = made.map((id) => personKeyOf(id)) as [string, string, string];
  idOf = Object.fromEntries(made.map((id) => [personKeyOf(id), id]));
  people = { [ana]: person(), [rui]: person(), [owner]: person() };
  bots = [{ id: "main", name: "DmzBot", unitId: "desk" }, { id: "till", name: "Caixa", unitId: "ops" }, { id: "twin", name: "Caixa", unitId: "desk" }];
  paused = new Set(); readers = [ana]; cards = []; cardedSeen = []; between = () => {}; botOwnerNow = ana; opens = () => true; screenOnly = null; withChannel = false; shows = null; hides = false; asks = false; notice = null;
});
afterEach(() => identity.close());

describe("what a bot changes for the person who asked", () => {
  it("applies at once what only restricts or resumes, with a receipt that says how to take it back", async () => {
    const done = await make().submit(turn(), ask(block()));
    expect(done).toMatchObject({ applied: true, undoable: true, detail: expect.stringContaining("Caixa") });
    expect(bots.find(({ id }) => id === "till")!.mcpServers).toEqual(["erp"]);
    expect(rows()).toEqual([{ by: idOf[ana], via: "bot", bot_id: "main" }]);
    expect(cards).toMatchObject([{ card: { autoApplied: true, answered: "allow", options: [], studioRequest: { person: ana, botId: "main", reason: "Pedido", change: expect.any(String), result: { state: "applied" } } } }]);
    paused.add("bot:till");
    expect(await make().submit(turn(), ask(pause("bot:till", false)))).toMatchObject({ applied: true });
    expect(paused.size).toBe(0);
  });

  it("takes it back by the receipt, for the person alone and once", async () => {
    const service = make(), { requestId } = await service.submit(turn(), ask(block())) as { requestId: string };
    const at = { threadId: "t", requestId };
    expect(await service.undo({ ...at, person: rui })).toMatchObject({ claimed: true, state: "invalid", status: 403 });
    expect(await service.undo({ ...at, person: ana })).toEqual({ claimed: true, state: "undone" });
    expect(bots.find(({ id }) => id === "till")!.mcpServers).toBeUndefined();
    expect(await service.undo({ ...at, person: ana })).toEqual({ claimed: true, state: "already_undone" });
    expect(await service.undo({ ...at, requestId: "other", person: ana })).toEqual({ claimed: false });
  });

  it("sends to the Studio, once it is not just done, what gives access back", async () => {
    const service = make(), { requestId } = await service.submit(turn(), ask(block())) as { requestId: string };
    vi.useFakeTimers({ now: Date.now() + 61_000, toFake: ["Date"] });
    try {
      expect(await service.undo({ threadId: "t", requestId, person: ana })).toMatchObject({ claimed: true, state: "invalid", status: 409, error: expect.stringContaining("This gives access back") });
    } finally { vi.useRealTimers(); }
    expect(cards[0].card.undone).toBeUndefined();
    // A button that only refuses does not stay on the card.
    expect(cards[0].card.studioRequest.undoLate).toBe(true);
  });

  it.each([
    ["takes access away", false, "undoing this may take access away from someone"],
    // What can't be read may be something it gives.
    ["is partly out of their sight", true, "This gives access back"],
  ])("says why it is too late for an undo that %s", async (_what, hidden, why) => {
    listed();
    const service = make();
    await service.submit(turn(), ask(block(false)));
    await yes(service);
    hides = hidden;
    asks = true;
    vi.useFakeTimers({ now: Date.now() + 61_000, toFake: ["Date"] });
    try {
      const done = await service.undo({ threadId: "t", requestId: pending().requestId as string, person: ana }) as { error: string };
      expect(done.error).toContain(why);
      expect(done.error).not.toMatch(/notas|erp|Caixa|[0-9]/);
    } finally { vi.useRealTimers(); }
  });

  it("leaves no receipt of what was already so", async () => {
    paused.add("bot:till");
    expect(await make().submit(turn(), ask(pause()))).toEqual({ applied: true, already: true, undoable: false, detail: expect.any(String) });
    expect([rows(), cards]).toEqual([[], []]);
  });

  it("does not do again what the engine asks twice in one call", async () => {
    const service = make(), one = turn({ callId: "call-1" });
    const [first, second] = await Promise.all([service.submit(one, ask(pause())), service.submit(one, ask(pause()))]);
    expect(second).toEqual(first);
    expect(await make().submit(one, ask(pause()))).toEqual(first);
    expect([rows().length, cards.length]).toEqual([1, 1]);
    await service.submit(turn({ callId: "call-2" }), ask(pause("bot:till", false)));
    expect(rows()).toHaveLength(2);
  });
});

describe("whose authority it has", () => {
  it("is refused to who may not at the screen", async () => {
    people[ana] = person({ may: new Set(["bots.manage"]) });
    expect(await refused(make().submit(turn(), ask(pause())))).toMatchObject({ status: 403, code: "denied" });
    people[ana] = person({ edits: new Set() });
    expect(await refused(make().submit(turn(), ask(block())))).toMatchObject({ status: 403, code: "denied" });
    people[ana] = person({ units: new Set() });
    expect(await refused(make().submit(turn(), ask(pause("unit:ops"))))).toMatchObject({ status: 403, code: "denied" });
    untouched();
  });

  it("does not go beyond the bot's owner, nor passes for a bot nobody owns", async () => {
    people[owner] = person({ may: new Set(), edits: new Set() });
    for (const operation of [pause(), block()]) expect(await refused(make().submit(turn({ owner }), ask(operation)))).toMatchObject({ status: 403, code: "denied" });
    people[owner] = person({ active: false });
    expect(await refused(make().submit(turn({ owner }), ask(pause())))).toMatchObject({ status: 403 });
    expect(await refused(make().submit(turn({ owner: null }), ask(pause())))).toMatchObject({ status: 403 });
    untouched();
  });

  it("is asked again of both as it is written", async () => {
    for (const who of [ana, owner]) {
      people[ana] = person(); people[owner] = person();
      let looks = 0;
      between = () => { if (++looks === 2) people[who] = person({ may: new Set(), edits: new Set() }); };
      expect(await refused(make().submit(turn({ owner }), ask(pause()))), who).toMatchObject({ status: 403 });
      people[who] = person(); looks = 0;
      between = () => { if (++looks === 2) people[who] = person({ active: false }); };
      expect(await refused(make().submit(turn({ owner }), ask(pause()))), who).toMatchObject({ status: 403 });
    }
    untouched();
  });
});

describe("where the turn comes from", () => {
  it("is refused with nobody at its start", async () => {
    for (const operation of [pause(), pause("bot:till", false), block(), block(false)]) expect(await refused(make().submit(turn({ origin: "nobody" }), ask(operation)))).toMatchObject({ status: 403, code: "nobody" });
    expect(await refused(make().submit(turn({ person: null }), ask(pause())))).toMatchObject({ status: 403, code: "nobody" });
    expect(await refused(make().look(turn({ origin: "nobody" }), "caixa"))).toMatchObject({ status: 403, code: "nobody" });
    untouched();
  });

  it("only restricts in work a bot passed on, with that bot's owner asked too", async () => {
    const passed = turn({ origin: "passed", owner });
    paused.add("bot:till");
    for (const operation of [pause("bot:till", false), block(false)]) expect(await refused(make().submit(passed, ask(operation)))).toMatchObject({ status: 403, code: "own-turn" });
    paused.clear();
    expect(await make().submit(passed, ask(block()))).toMatchObject({ applied: true });
    people[owner] = person({ may: new Set() });
    expect(await refused(make().submit(passed, ask(pause())))).toMatchObject({ status: 403, code: "denied" });
  });

  it("knows what restricts by a closed list", () => {
    expect([pause(), block(), { op: "set_bot_app", blocked: true }, { op: "set_bot_skill", blocked: true }].map(narrows)).toEqual([true, true, true, true]);
    expect([pause("bot:till", false), block(false), { op: "release_resource" }, { op: "withdraw_resource" }, { op: "set_bot_app" }, { op: "paint", blocked: true }].map(narrows)).toEqual([false, false, false, false, false, false]);
  });
});

const pending = () => cards.findLast((one) => one.card.studioRequest)!.card;
const yes = (service: ReturnType<typeof make>, person = ana, behavior = "allow", requestId = pending().requestId as string) => service.answer({ threadId: "t", requestId, behavior, person })!;
const listed = () => { bots.find(({ id }) => id === "till")!.mcpServers = ["erp"]; };
const served = () => bots.find(({ id }) => id === "till")!.mcpServers;

describe("what needs a yes", () => {
  it("opens a card with what changes, and writes nothing", async () => {
    listed();
    const done = await make().submit(turn({ callId: "c1" }), ask(block(false)));
    expect(done).toMatchObject({ applied: false, state: "pending", detail: expect.stringContaining("Caixa"), requestId: expect.any(String) });
    expect([rows(), served()]).toEqual([[], ["erp"]]);
    expect(cards).toMatchObject([{ card: { options: ["Confirm", "Cancel"], fixedOptions: true, tool: "studio", studioRequest: { person: ana, botId: "main", mark: expect.any(String) } } }]);
    expect(cards[0].card.answered).toBeUndefined();
    expect(await make().submit(turn({ callId: "c1" }), ask(block(false)))).toEqual(done);
    expect(cards).toHaveLength(1);
  });

  it("comes to the map without its preview, rather than failing, when reading what it would do breaks", async () => {
    listed();
    const service = make();
    await service.submit(turn(), ask(block(false)));
    between = () => { throw new TypeError("broken"); };
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await service.pending({ threadId: "t", requestId: pending().requestId as string, person: ana })).toMatchObject({ reason: "Pedido", preview: null, nodes: [] });
    expect(logged).toHaveBeenCalledWith(expect.stringContaining("broken"));
    logged.mockRestore();
  });

  it("applies on the yes of who asked, and of nobody else", async () => {
    listed();
    const service = make();
    await service.submit(turn(), ask(block(false)));
    expect(await yes(service, rui)).toMatchObject({ status: 403 });
    expect([rows(), pending().answered]).toEqual([[], undefined]);
    // Kept in the card: a server that started again still answers it.
    expect(await yes(make())).toMatchObject({ status: 200, body: { outcome: "allowed-once", alreadySettled: false } });
    expect(served()).toEqual(["erp", "notas"]);
    expect(rows()).toEqual([{ by: idOf[ana], via: "bot", bot_id: "main" }]);
    expect(pending()).toMatchObject({ answered: "allow", studioRequest: { change: expect.any(String), result: { state: "applied" } } });
    expect(await yes(make())).toMatchObject({ status: 200, body: { alreadySettled: true } });
  });

  it("is taken back by the card once said yes to, for who asked", async () => {
    listed();
    const service = make();
    await service.submit(turn(), ask(block(false)));
    const at = { threadId: "t", requestId: pending().requestId as string };
    // Nothing is made yet.
    expect(await service.undo({ ...at, person: ana })).toEqual({ claimed: false });
    await yes(service);
    expect(cardedSeen).toEqual([{ ...at, change: (pending().studioRequest as { change: string }).change }]);
    expect(await service.undo({ ...at, person: rui })).toMatchObject({ claimed: true, state: "invalid", status: 403 });
    people[ana] = person({ edits: new Set() });
    expect(await service.undo({ ...at, person: ana })).toMatchObject({ claimed: true, state: "invalid", status: 403 });
    people[ana] = person();
    expect([served(), pending().undone]).toEqual([["erp", "notas"], undefined]);
    expect(await service.undo({ ...at, person: ana })).toEqual({ claimed: true, state: "undone" });
    expect([served(), pending().undone]).toEqual([["erp"], true]);
    expect(await service.undo({ ...at, person: ana })).toEqual({ claimed: true, state: "already_undone" });
  });

  it("does not take back by the card what changed since", async () => {
    listed();
    const service = make();
    await service.submit(turn(), ask(block(false)));
    const at = { threadId: "t", requestId: pending().requestId as string };
    await yes(service);
    await service.submit(turn(), ask(block()));
    expect(await service.undo({ ...at, person: ana })).toMatchObject({ claimed: true, state: "invalid", status: 409 });
  });

  it("offers nothing to take back on a no", async () => {
    listed();
    const service = make();
    await service.submit(turn(), ask(block(false)));
    const at = { threadId: "t", requestId: pending().requestId as string };
    await yes(service, ana, "deny");
    expect(await service.undo({ ...at, person: ana })).toEqual({ claimed: false });
  });

  it("writes once when the yes comes twice at the same time", async () => {
    listed();
    const service = make();
    await service.submit(turn(), ask(block(false)));
    const [first, second] = await Promise.all([yes(service), yes(service)]);
    expect([first.body.alreadySettled, second.body.alreadySettled]).toEqual([false, true]);
    expect(rows()).toHaveLength(1);
  });

  it("leaves no line in the history when the answer is no", async () => {
    listed();
    const service = make();
    await service.submit(turn(), ask(block(false)));
    expect(await yes(service, ana, "deny")).toMatchObject({ status: 200, body: { outcome: "rejected" } });
    expect([rows(), served(), pending().answered]).toEqual([[], ["erp"], "deny"]);
    expect(await yes(service)).toMatchObject({ body: { alreadySettled: true } });
    expect(await yes(service, ana, "maybe")).toMatchObject({ status: 400 });
    expect(make().answer({ threadId: "t", requestId: "other", behavior: "allow", person: ana })).toBeNull();
  });

  it("asks both the person and the bot's owner again at the yes", async () => {
    for (const lose of [() => { people[ana] = person({ edits: new Set() }); }, () => { people[ana] = person({ active: false }); }, () => { people[owner] = person({ edits: new Set() }); }, () => { botOwnerNow = null; }]) {
      cards = []; people[ana] = person(); people[owner] = person(); botOwnerNow = owner;
      listed();
      const service = make();
      await service.submit(turn({ owner }), ask(block(false)));
      lose();
      expect(await yes(service)).toMatchObject({ body: { outcome: "rejected", result: { state: "failed" } } });
      expect([rows(), served()]).toEqual([[], ["erp"]]);
      expect(pending()).toMatchObject({ expired: true, options: [] });
    }
  });

  it("swaps the card for the new preview when the state changed, and asks another yes", async () => {
    listed();
    const service = make();
    await service.submit(turn(), ask(block(false)));
    const first = pending().requestId as string;
    bots.find(({ id }) => id === "till")!.name = "Balcão";
    expect(await yes(service)).toMatchObject({ status: 409 });
    expect([rows(), served()]).toEqual([[], ["erp"]]);
    expect(cards).toHaveLength(2);
    expect(cards[0].card).toMatchObject({ expired: true, options: [] });
    expect(pending().requestId).not.toBe(first);
    expect(await yes(service, ana, "allow", first)).toMatchObject({ body: { alreadySettled: true } });
    expect(rows()).toEqual([]);
    expect(await yes(service)).toMatchObject({ body: { outcome: "allowed-once" } });
    expect(served()).toEqual(["erp", "notas"]);
    expect(pending().subtitle).toContain("Balcão");
  });

  it("refuses a yes once a reader of the conversation no longer sees what it changes", async () => {
    listed();
    readers = [ana, rui];
    const service = make();
    await service.submit(turn(), ask(block(false)));
    people[rui]!.unseen.add("till");
    expect(await yes(service)).toMatchObject({ body: { result: { state: "failed" } } });
    expect(served()).toEqual(["erp"]);
  });

  it("is everything once the conversation read content from outside", async () => {
    const service = make();
    for (const operation of [pause(), block()]) expect(await service.submit(turn({ readOutside: true }), ask(operation))).toMatchObject({ applied: false, state: "pending" });
    expect([rows(), [...paused], served()]).toEqual([[], [], undefined]);
    expect(await yes(service)).toMatchObject({ body: { outcome: "allowed-once" } });
    expect(served()).toEqual(["erp"]);
  });

  it("opens nothing in work a bot passed on", async () => {
    listed();
    for (const [origin, operation] of [[turn({ origin: "passed", readOutside: true }), block()], [turn({ origin: "passed" }), pause("bot:main")]] as const) {
      expect(await refused(make().submit(origin, ask(operation)))).toMatchObject({ status: 403, code: "own-turn" });
    }
    untouchedCards();
  });

  it("is pausing the bot of this conversation, or a group it is in, with the way back said", async () => {
    people[ana] = person({ units: new Set(["desk"]) });
    for (const node of ["bot:main", "unit:desk"]) {
      cards = []; paused.clear();
      const service = make();
      expect(await service.submit(turn(), ask(pause(node))), node).toMatchObject({ state: "pending", detail: expect.stringContaining("Studio") });
      expect(paused.size).toBe(0);
      expect(await yes(service)).toMatchObject({ body: { outcome: "allowed-once" } });
      expect([...paused]).toEqual([node]);
      expect(pending()).toMatchObject({ answered: "allow", studioRequest: { change: expect.any(String) } });
    }
  });

  it("is not opened for who could not apply it, nor past what the floor of the bot's owner lets", async () => {
    listed();
    opens = (who) => who.person === ana;
    expect(await refused(make().submit(turn({ owner }), ask(block(false))))).toMatchObject({ status: 403, code: "denied" });
    opens = () => false;
    expect(await refused(make().submit(turn(), ask(block(false))))).toMatchObject({ status: 403, code: "denied" });
    untouchedCards();
  });
});

const untouchedCards = () => expect([rows(), cards]).toEqual([[], []]);

describe("what it is asked for", () => {
  it("is by id alone: a name brings what it may be, and nothing changes", async () => {
    const answer = await refused(make().submit(turn(), ask(pause("Caixa"))));
    expect(answer).toMatchObject({ status: 409, code: "which", candidates: [{ id: "bot:till", in: [{ name: "Oficina" }] }, { id: "bot:twin", in: [{ name: "Mesa" }] }] });
    expect((await refused(make().submit(turn(), ask(block(true, "Caixa"))))).candidates).toHaveLength(2);
    untouched();
  });

  it("takes a bot by its bare id too, and falls on the one asked for among twins", async () => {
    await make().submit(turn(), ask(block(true, "twin")));
    expect(bots.map(({ mcpServers }) => mcpServers)).toEqual([undefined, undefined, ["erp"]]);
  });

  it("says the same of one the person does not see and of one that is not there", async () => {
    people[ana]!.unseen.add("till");
    const hidden = await refused(make().submit(turn(), ask(pause("bot:till")))), gone = await refused(make().submit(turn(), ask(pause("bot:gone"))));
    expect(hidden).toEqual(gone);
    expect(hidden).toMatchObject({ status: 404, code: "missing" });
    untouched();
  });

  it("names the tool that does what this one does not, and the screen for a channel", async () => {
    expect(await refused(make().submit(turn(), ask({ op: "create_group", name: "Sul" })))).toMatchObject({ status: 400, code: "other-tool", text: expect.stringContaining("group_setup") });
    for (const op of ["link_bot", "activate_messenger_group"]) expect(await refused(make().submit(turn(), ask({ op })))).toMatchObject({ status: 403, code: "web-only", text: expect.stringContaining("channels") });
    expect(await refused(make().submit(turn(), ask({ op: "paint" })))).toMatchObject({ status: 400, code: "invalid" });
    untouched();
  });

  it("goes alone where the executor says so, and is refused whole when malformed", async () => {
    expect(await refused(make().submit(turn(), ask(pause(), block())))).toMatchObject({ status: 400, code: "mixed" });
    for (const body of [null, {}, ask(), { operations: [pause()] }, { reason: " ", operations: [pause()] }, ask({ op: "pause", node: "bot:till" }), { ...ask(pause()), extra: 1 }]) {
      expect(await refused(make().submit(turn(), body)), JSON.stringify(body)).toMatchObject({ status: 400 });
    }
    untouched();
  });
});

describe("a conversation others read", () => {
  it("is told nothing one of them does not see, and changes nothing there", async () => {
    readers = [ana, rui];
    people[rui]!.unseen.add("till");
    expect((await make().look(turn(), "caixa") as BotLook).nodes.map(({ id }) => id)).toEqual(["bot:twin"]);
    const answer = await refused(make().submit(turn(), ask(pause("bot:till"))));
    expect(answer).toMatchObject({ status: 409, code: "elsewhere" });
    expect(answer.text).not.toMatch(/Caixa|Oficina/);
    expect((await refused(make().submit(turn(), ask(pause("Caixa"))))).candidates?.map(({ id }) => id)).toEqual(["bot:twin"]);
    untouched();
    planned = [];
    expect(await make().submit(turn(), ask(pause("bot:twin")))).toMatchObject({ applied: true });
    // What the change would say is worked out from what all of them see.
    expect(["till", "twin"].map((id) => planned[0]!.visible.bot(id))).toEqual([false, true]);
  });

  it("gets no answer when its readers can not be told", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    readers = null;
    expect(await refused(make().look(turn(), "caixa"))).toMatchObject({ status: 503, code: "unread" });
    expect(await refused(make().submit(turn(), ask(pause())))).toMatchObject({ status: 503, code: "unread" });
    readers = [ana, "gone"];
    expect(await refused(make().submit(turn(), ask(pause())))).toMatchObject({ status: 503, code: "unread" });
    untouched();
  });
});

it("without words, it answers with the shape of the structure", async () => {
  expect(await make().look(turn())).toMatchObject({ groups: [{ id: "unit:ops", bots: 1 }, { id: "unit:desk", bots: 2 }], outside: 0 });
});

describe("the changes of the past, by the conversation", () => {
  const changes = () => createChanges(identity.db);
  const record = (operations: StoredOperation[], more: Partial<NewChange> = {}) =>
    changes().recordChange({ by: idOf[ana]!, via: "screen", operations, undo: operations, orgVersion: 1, touched: [{ key: "x", after: 1 }], ...more });
  const listOf = async (service = make(), more: Partial<StudioTurn> = {}) => await service.look(turn(more), "changes") as { changes: any[]; more: boolean };
  const last = async () => (await listOf()).changes[0].id as string;
  const takeBack = (change: string) => ({ op: "undo", change });
  /** A change made by the conversation, and the cards of it cleared. */
  const made = async (operation: object) => { await make().submit(turn(), ask(operation)); cards = []; return last(); };
  const yes = (service: ReturnType<typeof make>) => service.answer({ threadId: "t", requestId: cards.at(-1)!.card.requestId, behavior: "allow", person: ana }) as Promise<{ status: number; body: any }>;

  it("are those the History view gives the person, newest first, with what each did and whether it can be taken back", async () => {
    await made(block());
    await made(pause());
    const { changes: rows, more } = await listOf();
    expect(more).toBe(false);
    expect(rows).toMatchObject([
      { id: expect.any(String), at: expect.any(String), via: "bot", lines: [expect.stringContaining("Caixa")], undoable: true },
      { undoable: true },
    ]);
    expect(await listOf(make(), { origin: "passed" })).toMatchObject({ changes: { length: 2 } });
    expect(await refused(make().look(turn({ origin: "nobody" }), "changes"))).toMatchObject({ code: "nobody" });
  });

  it("are only what every reader of the conversation reads in theirs", async () => {
    await made(block());
    record([{ op: "set_group_context", group: "ops" }]);
    readers = [ana, rui];
    const shared = await listOf();
    expect(shared.changes).toHaveLength(1);
    expect(shared.changes[0].lines).toEqual([expect.stringContaining("Oficina")]);
    people[rui]!.units = new Set();
    expect((await listOf()).changes).toEqual([]);
  });

  it("takes back at once what neither gives nor takes access, once", async () => {
    const change = await made(pause());
    expect(await make().submit(turn({ callId: "u1" }), ask(takeBack(change)))).toMatchObject({ applied: true, undoable: false });
    expect([...paused]).toEqual([]);
    expect(changes().find(change)!.undoneBy).toBe(idOf[ana]);
    expect(cards).toMatchObject([{ card: { autoApplied: true, answered: "allow", studioRequest: { change, undoable: false, result: { state: "applied" } } } }]);
    expect(await make().submit(turn({ callId: "u1" }), ask(takeBack(change)))).toMatchObject({ applied: true });
    expect(cards).toHaveLength(1);
    expect(await refused(make().submit(turn(), ask(takeBack(change))))).toMatchObject({ status: 409, code: "undone" });
  });

  it("waits on a card when it gives access back, even to who has just taken it away", async () => {
    const change = await made(block()), service = make();
    expect(await service.submit(turn(), ask(takeBack(change)))).toMatchObject({ applied: false, state: "pending" });
    expect(bots.find(({ id }) => id === "till")!.mcpServers).toEqual(["erp"]);
    expect(changes().find(change)!.undoneAt).toBeNull();
    expect(await yes(make())).toMatchObject({ status: 200, body: { result: { state: "applied" } } });
    expect(bots.find(({ id }) => id === "till")!.mcpServers).toBeUndefined();
    expect(changes().find(change)!.undoneBy).toBe(idOf[ana]);
    expect(cards[0].card).toMatchObject({ answered: "allow", studioRequest: { change } });
  });

  it("says on the card what it could not put back", async () => {
    const change = await made(block());
    await make().submit(turn(), ask(takeBack(change)));
    notice = "The bot is back, but it no longer coordinates.";
    await yes(make());
    expect(cards[0].card).toMatchObject({ answered: "allow", subtitle: expect.stringContaining(notice) });
  });

  it("goes back past the first page for what every reader reads", async () => {
    record([{ op: "set_group_context", group: "ops" }]);
    for (let n = 0; n < 31; n++) record([{ op: "pause", node: "bot:till", paused: true }]);
    readers = [ana, rui];
    const { changes: rows, more } = await listOf();
    expect([rows.map(({ lines }) => lines), more]).toEqual([[[expect.stringContaining("Oficina")]], false]);
  });

  it("finds a bot or a group of that very name before listing", async () => {
    bots.push({ id: "odd", name: "Changes", unitId: "ops" });
    expect(await make().look(turn(), "changes")).toMatchObject({ nodes: [{ id: "bot:odd" }] });
  });

  it("lists, where the bot of that name is one a reader does not see", async () => {
    bots.push({ id: "odd", name: "Changes", unitId: "ops" });
    readers = [ana, rui];
    people[rui]!.unseen.add("odd");
    expect(await make().look(turn(), "changes")).toMatchObject({ changes: [] });
    expect(await make().look(turn(), "bot:odd")).toMatchObject({ nodes: [] });
  });

  it("goes back no more than ten pages at a time, and says there is more", async () => {
    record([{ op: "set_group_context", group: "ops" }]);
    for (let n = 0; n < 301; n++) record([{ op: "pause", node: "bot:till", paused: true }]);
    readers = [ana, rui];
    expect(await listOf()).toEqual({ changes: [], more: true });
  });

  it("waits on a card when it takes access away", async () => {
    Object.assign(bots.find(({ id }) => id === "till")!, { mcpServers: ["erp"] });
    const service = make();
    await service.submit(turn(), ask(block(false)));
    await yes(service);
    cards = [];
    expect(await make().submit(turn(), ask(takeBack(await last())))).toMatchObject({ state: "pending" });
    expect(bots.find(({ id }) => id === "till")!.mcpServers).toEqual(["erp", "notas"]);
  });

  it("waits on a card for anything once the conversation read from outside, and for pausing the bot it is on", async () => {
    let change = await made(pause());
    expect(await make().submit(turn({ readOutside: true }), ask(takeBack(change)))).toMatchObject({ state: "pending" });
    paused.clear(); cards = []; people[ana] = person({ units: new Set(["desk"]) });
    paused.add("bot:main");
    change = await made(pause("bot:main", false));
    expect(await make().submit(turn(), ask(takeBack(change)))).toMatchObject({ state: "pending", detail: expect.stringContaining("Studio") });
    expect([...paused]).toEqual([]);
  });

  it("swaps the card when what it would do changed, and says why it cannot once the fact no longer holds", async () => {
    const change = await made(block());
    await make().submit(turn(), ask(takeBack(change)));
    Object.assign(bots.find(({ id }) => id === "till")!, { mcpServers: [] });
    expect(await yes(make())).toMatchObject({ body: { result: { state: "failed" } } });
    expect(cards[0].card).toMatchObject({ expired: true, options: [] });
    expect(await refused(make().submit(turn(), ask(takeBack(change))))).toMatchObject({ status: 409, code: "stale", text: expect.stringContaining("Caixa") });
  });

  it("names nothing a reader does not see, in why it cannot", async () => {
    const change = record([{ op: "set_group_context", group: "ops" }], { touched: [{ key: "bot:main.paused", after: true }], undo: [{ op: "pause", node: "unit:ops", paused: false }] });
    expect((await refused(make().submit(turn(), ask(takeBack(change))))).text).toContain("DmzBot");
    readers = [ana, rui];
    people[rui]!.unseen.add("main");
    const answer = await refused(make().submit(turn(), ask(takeBack(change))));
    expect(answer).toMatchObject({ code: "stale" });
    expect(answer.text).not.toContain("DmzBot");
  });

  it("is not there for who the History view does not give it to", async () => {
    const change = await made(pause()), absent = await refused(make().submit(turn(), ask(takeBack("nothing"))));
    expect(absent).toMatchObject({ status: 404, code: "missing" });
    expect(await refused(make().submit(turn({ person: rui, owner: rui }), ask(takeBack(change))))).toEqual(absent);
    readers = [ana, rui];
    expect(await refused(make().submit(turn(), ask(takeBack(change))))).toMatchObject({ status: 409, code: "elsewhere" });
    expect([...paused]).toEqual(["bot:till"]);
  });

  it("is refused when it would reach a group a reader does not see", async () => {
    const change = record([{ op: "set_group_context", group: "ops" }], { undo: [{ op: "pause", node: "unit:gone", paused: false }] });
    readers = [ana, rui];
    expect(await refused(make().submit(turn(), ask(takeBack(change))))).toMatchObject({ code: "elsewhere" });
  });

  it("shows no whole text where somebody else reads", async () => {
    const change = record([{ op: "set_group_context", group: "ops" }], { undo: [{ op: "pause", node: "unit:ops", paused: true }], touched: [{ key: "unit:ops.paused", after: false }] });
    shows = "The text of before.";
    expect(await make().submit(turn({ readOutside: true }), ask(takeBack(change)))).toMatchObject({ state: "pending" });
    readers = [ana, rui];
    expect(await refused(make().submit(turn({ readOutside: true }), ask(takeBack(change))))).toMatchObject({ code: "elsewhere" });
  });

  it("is never of a channel, nor of what no bot does by its path", async () => {
    withChannel = true;
    const channel = record([{ op: "add_channel", channel: "c1" }]);
    expect(await refused(make().submit(turn(), ask(takeBack(channel))))).toMatchObject({ status: 403, code: "web-only" });
    const change = await made(pause());
    screenOnly = "pause";
    expect(await refused(make().submit(turn(), ask(takeBack(change))))).toMatchObject({ status: 403, code: "wrong-path" });
    expect([...paused]).toEqual(["bot:till"]);
  });

  it("is only for the person's own turn, alone, and with the owner of the bot able to", async () => {
    const change = await made(pause());
    expect(await refused(make().submit(turn({ origin: "passed" }), ask(takeBack(change))))).toMatchObject({ code: "own-turn" });
    expect(await refused(make().submit(turn(), ask(takeBack(change), pause("bot:twin"))))).toMatchObject({ code: "invalid" });
    people[owner] = person({ may: new Set() });
    botOwnerNow = owner;
    expect(await refused(make().submit(turn({ owner }), ask(takeBack(change))))).toMatchObject({ status: 403, code: "denied" });
    expect([...paused]).toEqual(["bot:till"]);
  });
});

describe("what waits for the person's yes, for the map", () => {
  const ask = () => ({ reason: "Pedido", operations: [block(false)] });
  const waiting = async (person = ana) => {
    const service = make(), card = cards.at(-1)!.card;
    return service.pending({ threadId: "t", requestId: card.requestId, person });
  };
  beforeEach(async () => {
    Object.assign(bots.find(({ id }) => id === "till")!, { mcpServers: ["erp"] });
    await make().submit(turn(), ask());
  });

  it("is told to who asked, with the preview as it is now and the nodes they see", async () => {
    expect(await waiting()).toMatchObject({ threadId: "t", requestId: cards[0].card.requestId, reason: "Pedido", nodes: ["bot:till"], preview: { confirm: true, lines: [expect.stringContaining("Caixa")] } });
    bots.find(({ id }) => id === "till")!.name = "Balcão";
    expect(await waiting()).toMatchObject({ preview: { lines: [expect.stringContaining("Balcão")] } });
    expect([rows(), cards.length]).toEqual([[], 1]);
  });

  it("is nobody else's, and not of who no longer reads the conversation", async () => {
    expect(await waiting(rui)).toBeNull();
    people[ana]!.unseen.add("thread");
    expect(await waiting()).toBeNull();
    people[ana] = person({ active: false });
    expect(await waiting()).toBeNull();
  });

  it("is another card, with a request of its own, once a yes finds the preview changed", async () => {
    const old = cards[0].card.requestId as string;
    bots.find(({ id }) => id === "till")!.name = "Balcão";
    expect(await make().answer({ threadId: "t", requestId: old, behavior: "allow", person: ana })).toMatchObject({ status: 409 });
    expect(await make().pending({ threadId: "t", requestId: old, person: ana })).toBe("closed");
    expect(await make().answer({ threadId: "t", requestId: old, behavior: "allow", person: ana })).toMatchObject({ body: { alreadySettled: true } });
    expect(await waiting()).toMatchObject({ requestId: cards[1].card.requestId, preview: { lines: [expect.stringContaining("Balcão")] } });
    expect(rows()).toEqual([]);
  });

  it("is over once the card is answered", async () => {
    await make().answer({ threadId: "t", requestId: cards[0].card.requestId, behavior: "deny", person: ana });
    expect(await waiting()).toBe("closed");
    expect(await make().pending({ threadId: "t", requestId: "other", person: ana })).toBe("closed");
  });

  it("has no preview and no node where it could no longer be applied", async () => {
    people[ana] = person({ edits: new Set() });
    expect(await waiting()).toMatchObject({ preview: null, nodes: [] });
    people[ana] = person();
    hides = true;
    expect(await waiting()).toMatchObject({ preview: null, nodes: [] });
  });
});

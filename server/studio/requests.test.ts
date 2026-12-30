import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { STUDIO_ROOT, type StudioNode, type StudioView } from "../../shared/studio.ts";
import { createChanges } from "./changes.ts";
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

const person = (more: Partial<Person> = {}): Person => ({ may: new Set(["server.manage", "connectors.manage"]), edits: new Set(["till", "twin"]), unseen: new Set(), units: new Set(["ops"]), active: true, ...more });
const viewer = (key: string): StudioViewer | null => {
  const who = people[key];
  if (!who?.active) return null;
  return {
    person: key, auth: { kind: "session", via: "cookie", session: { id: "", userId: key }, principal: { permissions: new Set(who.may) } } as unknown as RequestAuth,
    visible: { bot: (id: string) => !who.unseen.has(id), level: (id: string) => (who.edits.has(id) ? "edit" : "chat") } as unknown as StudioViewer["visible"],
  };
};
const read = async (who: StudioViewer): Promise<StudioView> => {
  const node = (id: string, kind: string, name: string): StudioNode => ({ id, kind, name, can: [] });
  const seen = bots.filter(({ id }) => who.visible.bot(id));
  return {
    version: "v", root: STUDIO_ROOT, items: [], links: [], unavailable: [],
    nodes: [node(STUDIO_ROOT, "company", "Empresa"), ...[...UNITS].map(([id, { name }]) => node(`unit:${id}`, "unit", name)), ...seen.map((bot) => node(`bot:${bot.id}`, "bot", bot.name))],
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
  const interrupted: OperationFamily = { ...family, rehearse: async (...args) => { planned.push(args[0]); const seen = await family.rehearse(...args); between(); return seen; } };
  const ids: Record<string, string> = { [ana]: "ana", [rui]: "rui", [owner]: "owner" };
  const operations = createStudioOperations({ families: [interrupted], changes: createChanges(identity.db), version: () => 1, personId: (key) => idOf[key] ?? ids[key]!, nodeName: () => null, asNow: (who) => viewer(who.person), now: () => Date.now() });
  return createStudioRequests({
    operations, viewer, read, readersOf: () => readers, ownerOf: () => botOwnerNow, unitsAbove: (id) => { const unit = bots.find((bot) => bot.id === id)?.unitId; return unit ? [unit] : []; },
    store: { messagesFor: () => cards, appendMessage: (_thread, message) => { const made = { ...message, id: `m${cards.length}` }; cards.push(made); return made as never; }, patchMessage: (_thread, id, patch) => void Object.assign(cards.find((one) => one.id === id), patch) as never },
  });
}
let idOf: Record<string, string>, botOwnerNow: string | null;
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
  paused = new Set(); readers = [ana]; cards = []; between = () => {}; botOwnerNow = ana; opens = () => true;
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
      expect(await service.undo({ threadId: "t", requestId, person: ana })).toMatchObject({ claimed: true, state: "invalid", status: 409, error: expect.stringContaining("Studio") });
    } finally { vi.useRealTimers(); }
    expect(cards[0].card.undone).toBeUndefined();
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

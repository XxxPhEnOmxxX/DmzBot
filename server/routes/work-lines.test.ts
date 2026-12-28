import { expect, it, vi } from "vitest";

import type { RequestAuth } from "../request-auth.ts";
import type { ActResult } from "../work-lines/actions.ts";
import type { LineOrigin } from "../work-lines/lines.ts";
import { testLines } from "../work-lines/testing/test-lines.ts";
import { callRoute } from "./call-route.ts";
import { createWorkLinesRoutes } from "./work-lines.ts";

const as = (id: string, token = false) => ({ kind: "session", session: { id, userId: id, ...(token ? { token: true } : {}) } }) as unknown as RequestAuth;
const TURN = { kind: "turn" } as unknown as RequestAuth;

function world() {
  const queued = new Set<string>();
  const host = testLines(), registry = host.registry()!;
  const open = (thread: string, origin: LineOrigin, ref: string | null, label?: string) => registry.startSession({ bot: "orders", origin, source: "", ref, ...(label ? { label } : {}) }, thread).id;
  const ids = { ana: open("t-ana", "person", "p_ana"), item: open("t-item", "item", null, "Order"), contact: open("t-contact", "contact", null) };
  registry.openSession(ids.item, "t-item-2");
  registry.stateFacts("t-item", { status: "working", blocked: null });
  registry.stateWords("t-item", { goal: "Ship it", done: ["Packed"], pending: [] });
  registry.endSession("t-item", "done");
  registry.stateFacts("t-item-2", { status: "waiting", blocked: "question" });
  const reached = vi.fn((who: { person?: string }, line: string) => ({ ok: who.person === "op" || (who.person === "ana" && line !== ids.contact) }));
  const acted = vi.fn(async (_who: unknown, _line: string, _action: string, _text?: string): Promise<ActResult> => ({ ok: true, changed: true }));
  const messages = [
    { id: "m1", at: 1, role: "user", kind: "text", text: "Where is it?" },
    { id: "m2", at: 2, role: "bot", kind: "activity", tool: { name: "Read", itemId: "i", ok: true, input: "/secret/path", output: "secret-output" } },
    { id: "m3", at: 3, role: "bot", kind: "text", text: "On its way", turnId: "x", card: { title: "Learned", requestId: "r1", autoApplied: true, answered: "allow", skillRequest: { skillMd: "secret-skill" } } },
  ];
  open("t-op", "person", "op");
  open("t-hall", "room", "op");
  const route = createWorkLinesRoutes({
    on: () => !off,
    registry: () => (broken ? null : registry), bot: (id) => id === "orders", sees: (auth) => auth.kind === "session" && auth.session.id !== "bo", person: (auth) => (auth.kind === "session" ? auth.session.id : null),
    linesOf: (bot) => registry.linesOf(bot), sessionsOf: (line) => registry.sessionsOf(line.id), stateOf: (_line, thread) => { const state = registry.stateOf(thread); return queued.has(thread) ? { ...state!, status: "queued" as const, at: 1 } : state; },
    shows: (person, line) => person === "op" || (person === "ana" && (line.id === ids.ana || line.id === ids.item)), reachLine: reached,
    act: acted, holdOf: (line) => ({ paused: line.id === ids.contact, takenBy: line.id === ids.item ? { person: "op", at: 7 } : null }), personName: (key) => (key === "op" ? "Olga" : key),
    nameOf: (line) => (line.origin === "person" ? "Ana" : null), notes: (line) => (line.id === ids.item ? "- Fragile" : ""),
    page: (thread, before, limit) => (thread === "t-item-2" ? { messages: messages.filter(({ id }) => !before || id < before).slice(-limit) as never, hasMore: before === undefined && limit < 3 } : { messages: [], hasMore: false }),
  });
  let broken = false, off = false;
  const get = (who: RequestAuth, path = "", bot = "orders") => callRoute(route, { method: "GET", path: `/api/bots/${bot}/lines${path}`, auth: who });
  const post = (who: RequestAuth, line: string, body: unknown) => callRoute(route, { method: "POST", path: `/api/bots/orders/lines/${line}/actions`, auth: who, body });
  return { queued, registry, ids, get, post, acted, reached, messages, breakIt: () => { broken = true; }, turn: (on: boolean) => { off = !on; } };
}

it("lists the lines who asks may see, with where each stands and no content", async () => {
  const { get, ids } = world();
  const { status, body } = await get(as("op"));
  expect([status, body.total]).toEqual([200, 5]);
  const lines = body.lines as Record<string, unknown>[];
  expect(lines.find(({ id }) => id === ids.item)).toEqual({ id: ids.item, origin: "item", label: "Order", name: null, mine: false, sessions: 2, status: "waiting", blocked: "question", paused: false, taken: { by: "Olga", mine: true, at: 7 }, since: expect.any(Number) });
  expect(lines.find(({ id }) => id === ids.contact)).toMatchObject({ blocked: "paused", paused: true, taken: null });
  expect(lines.find(({ id }) => id === ids.ana)).toMatchObject({ origin: "person", name: "Ana", status: null });
  expect(lines.filter(({ mine }) => mine).map(({ origin, name }) => [origin, name]), "their own, and not a room of the same id").toEqual([["person", "Ana"]]);
  expect(lines.find(({ id }) => id === ids.ana)).toMatchObject({ mine: false });
  expect(JSON.stringify(body)).not.toMatch(/Ship it|Packed|Fragile|t-item/);
  expect(((await get(as("ana"))).body.lines as { id: string }[]).map(({ id }) => id).sort()).toEqual([ids.ana, ids.item].sort());
  expect((await get(as("bo"))), "who sees none is told of no bot").toMatchObject({ status: 404 });
  expect((await get(as("cy"))).body, "who uses the bot and has none yet").toEqual({ lines: [], total: 0 });
  expect([(await get(as("op"), "", "gone")).status, (await get(TURN)).status, (await get(as("op", true))).status]).toEqual([404, 404, 404]);
});

it("opens one line: its sessions' states, its notes and a page of messages, without what a tool was given or said", async () => {
  const { get, ids, reached } = world();
  const { status, body } = await get(as("op"), `/${ids.item}`);
  expect(status).toBe(200);
  expect(reached).toHaveBeenCalledWith({ person: "op" }, ids.item, "read");
  expect(body).toMatchObject({ line: { id: ids.item, status: "waiting" }, notes: "- Fragile", session: "t-item-2", earlier: null });
  expect(body.sessions).toMatchObject([{ thread: "t-item-2", endedAt: null, state: { status: "waiting", blocked: "question" } }, { thread: "t-item", outcome: "done", state: { goal: "Ship it", done: ["Packed"], status: "done" } }]);
  expect(body.messages).toEqual([
    { id: "m1", at: 1, role: "user", kind: "text", text: "Where is it?" }, { id: "m2", at: 2, role: "bot", kind: "activity", tool: { name: "Read", ok: true } }, { id: "m3", at: 3, role: "bot", kind: "text", text: "On its way", card: { title: "Learned", requestId: "r1", answered: "allow", autoApplied: true } },
  ]);
  expect((await get(as("op"), `/${ids.item}?limit=2`)).body).toMatchObject({ messages: [{ id: "m2" }, { id: "m3" }], earlier: "m2" });
  expect((await get(as("op"), `/${ids.item}?limit=2&before=m2`)).body).toMatchObject({ messages: [{ id: "m1" }], earlier: null });
  expect((await get(as("op"), `/${ids.item}?session=t-item`)).body).toMatchObject({ session: "t-item", messages: [] });
});

it("answers 404 alike for a line out of reach, one of another bot, one that is not there and a session of another line", async () => {
  const { get, ids, reached } = world();
  const missing = await get(as("ana"), `/${ids.contact}`);
  expect(missing.status).toBe(404);
  for (const reply of [await get(as("op"), "/nowhere"), await get(TURN, `/${ids.item}`), await get(as("op", true), `/${ids.item}`)]) expect(reply).toEqual(missing);
  reached.mockClear();
  expect(await get(as("op"), `/${ids.item}?session=t-ana`)).toEqual(missing);
  expect(reached, "nothing recorded for what is not there").not.toHaveBeenCalled();
  expect((await get(as("op"), `/${ids.item}?limit=x`)).body, "a limit that is none is the usual one").toMatchObject({ earlier: null });
});

it("says so while the lines cannot be read", async () => {
  const { get, ids, breakIt } = world();
  breakIt();
  expect([(await get(as("op"))).status, (await get(as("op"), `/${ids.item}`)).status]).toEqual([503, 503]);
});

it("acts on a line for a person's own session, and tells how the line stands after", async () => {
  const { post, ids, acted } = world();
  expect(await post(as("op"), ids.item, { action: "guide", text: "Check it", session: "t-item-2" })).toMatchObject({ status: 200, body: { changed: true, line: { id: ids.item, taken: { by: "Olga" } } } });
  expect(acted.mock.calls).toEqual([[{ person: "op" }, ids.item, "guide", "Check it", "t-item-2"]]);
  acted.mockClear();
  const missing = await post(as("ana"), ids.contact, { action: "pause" });
  for (const reply of [missing, await post(TURN, ids.item, { action: "pause" }), await post(as("op", true), ids.item, { action: "pause" }), await post(as("op"), "nowhere", { action: "pause" })]) expect(reply).toMatchObject({ status: 404, body: { errorKey: "serverError.bot.missing" } });
  expect((await post(as("op"), ids.item, { action: "erase" })).status).toBe(400);
  expect(acted).not.toHaveBeenCalled();
});

it("says why an action was refused, and no more than that nothing is there to who may not", async () => {
  const { post, ids, acted } = world(), said = async (result: ActResult) => { acted.mockResolvedValueOnce(result); const { status, body } = await post(as("op"), ids.item, { action: "take" }); return [status, body.errorKey, body.error]; };
  expect(await said({ ok: false, why: "missing" })).toEqual([404, "serverError.bot.missing", expect.any(String)]);
  expect(await said({ ok: false, why: "taken", by: "op" })).toEqual([409, "serverError.lines.taken", expect.stringContaining("Olga")]);
  expect((await said({ ok: false, why: "no-words" })).slice(0, 2)).toEqual([400, "serverError.lines.noWords"]);
  expect((await said({ ok: false, why: "no-session" })).slice(0, 2)).toEqual([409, "serverError.lines.noSession"]);
  expect((await said({ ok: false, why: "room" })).slice(0, 2)).toEqual([409, "serverError.lines.room"]);
});

it("is not there while the single line is off, to read or to act, and is once it is on", async () => {
  const { get, post, ids, acted, turn } = world();
  turn(false);
  for (const reply of [await get(as("op")), await get(as("op"), `/${ids.item}`), await post(as("op"), ids.item, { action: "pause" })]) expect(reply).toMatchObject({ status: 404, body: { errorKey: "serverError.bot.missing" } });
  expect(acted).not.toHaveBeenCalled();
  turn(true);
  expect([(await get(as("op"))).status, (await post(as("op"), ids.item, { action: "pause" })).status]).toEqual([200, 200]);
});

it("says a line has work that waits its turn, before a session of it that only waits", async () => {
  const { get, ids, queued, registry } = world();
  registry.openSession(ids.item, "t-item-3");
  registry.stateFacts("t-item-3", { status: "waiting", blocked: null });
  queued.add("t-item-3");
  expect((await get(as("op"), `/${ids.item}`)).body.line).toMatchObject({ status: "queued", blocked: "question" });
});

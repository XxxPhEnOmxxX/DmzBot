import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { appResource, botTarget, groupTarget, mcpResource, type ResourceKey } from "../../shared/resource-grants.ts";
import { createResourceGrants } from "../identity/resource-grants.ts";
import { activePerson, temporaryIdentity } from "../identity/test-fixtures.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createResourceRelease } from "../resource-release.ts";
import "../server-line-packs.ts";
import { unitLine } from "../unit-grants.ts";
import { asksYes, createStudioOperations, OWN_UNDO_MS, StudioRefusal, type OperationFamily } from "./apply.ts";
import { createChanges } from "./changes.ts";
import { resourceFamily } from "./resource-operations.ts";
import type { StudioViewer } from "./structure.ts";

type Bot = { id: string; name: string; unitId?: string; hidden?: boolean; mcpServers?: string[] };
const UNITS = new Map([["ops", null], ["desk", "ops"], ["tax", null]].map(([id, parentId]) => [id!, { parentId, name: `Group ${id}`, archived: false }]));

let identity: ReturnType<typeof temporaryIdentity>, grants: ReturnType<typeof createResourceGrants>;
let bots: Bot[], unseen: Set<string>, editable: Set<string>, servers: Record<string, unknown>, version: number, apps: () => Promise<string[]>;
let paused: Set<string>, stopped: string[], saved: string[], puts: (boolean | undefined)[], bossId: string;
/** What happens between looking at a change and making it, and what each person may do by then. */
let later = 0;
let between: () => void, asNow: (viewer: StudioViewer) => StudioViewer | null;

const viewer = (...permissions: string[]): StudioViewer => ({
  person: personKeyOf(bossId),
  auth: { kind: "session", via: "cookie", session: { id: "s", userId: bossId }, principal: { permissions: new Set(permissions) } } as unknown as RequestAuth,
  visible: { bot: (id: string) => !unseen.has(id), level: (id: string) => (editable.has(id) ? "edit" : "chat") } as unknown as StudioViewer["visible"],
});
const keeper = () => viewer("connectors.manage");
const other: OperationFamily = {
  name: "groups",
  operations: { move_bot: { paths: ["screen"], input: { safeParse: (value) => ({ success: true, data: value as { op: string } }) }, touches: () => [] } }, valueOf: () => null,
  rehearse: () => { throw new Error("not reached"); }, run: () => { throw new Error("not reached"); },
};
const interrupted = (family: OperationFamily): OperationFamily => ({ ...family, rehearse: async (...args) => { const seen = await family.rehearse(...args); between(); return seen; } });
const make = () => {
  const bot = (id: string) => bots.find((one) => one.id === id) ?? null;
  const release = createResourceRelease({ grants, mcpServers: () => servers, connectedApps: () => apps(), personApps: () => [], bot, cutTakesEffect: (name) => (name === "notas" ? "next-turn" : "now") });
  return createStudioOperations({
    families: [interrupted(resourceFamily({ opens: () => true,
      release, bots: () => bots, units: () => UNITS, cutTakesEffect: (name) => (name === "notas" ? "next-turn" : "now"),
      saveServers: (_viewer, one, list, back) => { saved.push(one.id); puts.push(back); Object.assign(bot(one.id)!, { mcpServers: list }); },
      pauses: {
        paused: (kind, id) => paused.has(`${kind}:${id}`),
        manages: (_person, unitId) => unitId === "ops",
        set: (_viewer, { kind, id, paused: on }) => { if (on) paused.add(`${kind}:${id}`); else paused.delete(`${kind}:${id}`); return Promise.resolve().then(() => void stopped.push(id)); },
      },
    })), other],
    asNow: (viewer) => asNow(viewer), changes: createChanges(identity.db), version: () => version, personId: () => bossId, now: () => Date.now() + later,
    nodeName: (who, node) => bots.find((one) => `bot:${one.id}` === node && who.visible.bot(one.id))?.name ?? null,
  });
};
const refused = async (work: Promise<unknown>) => {
  try { await work; } catch (error) { if (error instanceof StudioRefusal) return { status: error.status, code: error.code, preview: error.preview }; throw error; }
  throw new Error("it was not refused");
};
const targets = (resource: ResourceKey) => grants.list(resource).map((row) => row.target);
const texts = (lines: { text: string }[]) => lines.map((line) => line.text).join("\n");
const yes = async (service: ReturnType<typeof make>, who: StudioViewer, operations: object[]) => service.apply(who, operations, (await service.preview(who, operations)).mark);
const rows = () => (identity.db.prepare("SELECT count(*) AS n FROM org_changes").get() as { n: number }).n;
const release = (node: string, name = "notas", family = "mcp") => [{ op: "release_resource", family, name, node }];
const withdraw = (node: string, name = "notas", family = "mcp") => [{ op: "withdraw_resource", family, name, node }];
const servers_ = (blocked: boolean, server = "notas", bot = "till") => [{ op: "set_bot_servers", bot, server, blocked }];

beforeEach(() => {
  identity = temporaryIdentity();
  bossId = activePerson(identity.db, "admin@x.test", "admin").id;
  bots = [{ id: "till", name: "Caixa", unitId: "ops" }, { id: "desk", name: "Mesa", unitId: "desk" }, { id: "tax", name: "Fisco", unitId: "tax" }];
  grants = createResourceGrants(identity.db);
  grants.readGroupsWith({ botIds: () => bots.map((one) => one.id), lineOf: (id) => unitLine(UNITS as never, bots.find((one) => one.id === id)?.unitId), nameOf: (id) => id });
  servers = { notas: { type: "http", url: "https://notas.example/mcp", enabled: true }, erp: { type: "http", url: "https://erp.example/mcp", enabled: false }, own: { type: "http", url: "https://own.example/mcp", enabled: true, bot: "tax" } };
  unseen = new Set(); editable = new Set(["till"]); version = 1; apps = async () => ["gmail"]; paused = new Set(); stopped = []; saved = []; puts = []; between = () => {}; asNow = (who) => who;
});
afterEach(() => { identity.close(); });

describe("releasing and withdrawing a resource", () => {
  it("asks the yes to withdraw on the screen and none by a bot, which takes at the root what the screen takes", async () => {
    const held = [botTarget("tax"), groupTarget("ops")];
    grants.setTargets(mcpResource("notas"), held, "cli");
    const service = make(), bot = { via: "bot" as const, botId: "till" };
    expect(await refused(service.apply(keeper(), withdraw("unit:ops")))).toMatchObject({ status: 409, code: "confirm" });
    expect(await service.preview(keeper(), withdraw("unit:ops"), "bot")).toMatchObject({ confirm: false });
    expect(await service.preview(keeper(), release("unit:desk"), "bot")).toMatchObject({ confirm: true });
    await yes(service, keeper(), [{ op: "release_resource", family: "mcp", name: "notas", node: "company" }]);
    await service.apply(keeper(), withdraw("company"), undefined, bot);
    expect(targets(mcpResource("notas"))).toEqual([]);
    grants.setTargets(mcpResource("notas"), held, "cli");
    await service.apply(keeper(), withdraw("company"), undefined, bot);
    expect(targets(mcpResource("notas"))).toEqual([...held].sort());
  });

  it("writes nothing for who does not manage connections: not with a yes someone else was shown, not to undo, not by a bot", async () => {
    grants.setTargets(mcpResource("notas"), [botTarget("tax")], "cli");
    const service = make(), before = [botTarget("tax")];
    const others = [viewer(), viewer("org.manage", "server.manage", "bots.trust")];
    for (const asked of [release("unit:ops"), release("bot:till"), release("company"), withdraw("bot:tax")]) {
      const { mark } = await service.preview(keeper(), asked);
      for (const who of others) {
        expect(await refused(service.preview(who, asked))).toMatchObject({ status: 403, code: "denied" });
        expect(await refused(service.apply(who, asked, mark))).toMatchObject({ status: 403, code: "denied" });
      }
      for (const who of others) expect(await refused(service.apply(who, asked, mark, { via: "bot", botId: "till" }))).toMatchObject({ status: 403, code: "denied" });
      expect(targets(mcpResource("notas"))).toEqual(before);
    }
    const { change } = await yes(service, keeper(), release("bot:till")), after = targets(mcpResource("notas"));
    expect(after).toHaveLength(2);
    for (const who of others) expect(await refused(service.undo(who, change!))).toMatchObject({ status: 403, code: "denied" });
    expect(targets(mcpResource("notas"))).toEqual(after);
  });

  it("is the bot's own when released to it alone, and granted when it comes from a group or the company", async () => {
    const service = make(), meanings = async (operations: object[]) => (await service.preview(keeper(), operations)).gains.map((line) => line.meaning);
    expect(await meanings(release("bot:till"))).toEqual(["assigned"]);
    expect([await meanings(release("unit:ops")), await meanings(release("company"))]).toEqual([["granted"], ["granted"]]);
  });

  it("waits for the yes, says which bots gain, and is undone", async () => {
    const service = make();
    const seen = await service.preview(keeper(), release("unit:ops"));
    expect(seen).toMatchObject({ confirm: true, undoable: true, losses: [], hidden: false });
    expect(texts(seen.gains)).toMatch(/Caixa, Mesa.*notas/);
    expect(texts(seen.gains)).not.toContain("Fisco");
    expect(seen.lines.join("\n")).toContain("notas.example");
    expect(await refused(service.apply(keeper(), release("unit:ops")))).toMatchObject({ status: 409, code: "confirm" });
    expect(targets(mcpResource("notas"))).toEqual([]);

    const done = await service.apply(keeper(), release("unit:ops"), seen.mark);
    expect(done).toEqual({ change: expect.any(String), undoable: true });
    expect(targets(mcpResource("notas"))).toEqual([groupTarget("ops")]);
    await service.undo(keeper(), done.change!);
    expect(targets(mcpResource("notas"))).toEqual([]);
  });

  it("keeps who already has it, and gives everyone's back as it was", async () => {
    grants.setTargets(mcpResource("notas"), [botTarget("tax"), groupTarget("ops")], "cli");
    const service = make();
    await yes(service, keeper(), release("bot:till"));
    expect(targets(mcpResource("notas"))).toEqual([botTarget("tax"), botTarget("till"), groupTarget("ops")]);
    const all = await yes(service, keeper(), release("company"));
    expect(targets(mcpResource("notas"))).toEqual(["all"]);
    expect(await service.preview(keeper(), release("bot:till"))).toMatchObject({ confirm: false, undoable: false, gains: [] });
    expect(await service.apply(keeper(), release("bot:till"))).toEqual({ change: null, undoable: false });
    await service.undo(keeper(), all.change!);
    expect(targets(mcpResource("notas"))).toEqual([botTarget("tax"), botTarget("till"), groupTarget("ops")]);
  });

  it("says who loses it and when, and leaves out who has it another way", async () => {
    grants.setTargets(mcpResource("notas"), [botTarget("till"), groupTarget("ops")], "cli");
    grants.setTargets(appResource("gmail"), ["all"], "cli");
    const service = make();
    const seen = await service.preview(keeper(), withdraw("unit:ops"));
    expect(seen.confirm).toBe(true);
    expect(texts(seen.losses)).toMatch(/Mesa/);
    expect(texts(seen.losses)).not.toContain("Caixa");
    expect(seen.lines.join("\n")).toContain("next turn");
    await service.apply(keeper(), withdraw("unit:ops"), seen.mark);
    expect(targets(mcpResource("notas"))).toEqual([botTarget("till")]);
    expect((await service.preview(keeper(), withdraw("company", "gmail", "app"))).lines.join("\n")).toContain("takes effect now");
  });

  it("does not name a bot the person can't see, and says something else changes", async () => {
    unseen.add("desk");
    const seen = await make().preview(keeper(), release("company"));
    expect(seen.hidden).toBe(true);
    expect(JSON.stringify(seen)).not.toContain("Mesa");
    expect(await refused(make().preview(keeper(), release("bot:desk")))).toMatchObject({ status: 404 });
  });

  it("does not count as a gain what the bot itself leaves out", async () => {
    bots[0]!.mcpServers = [];
    const seen = await make().preview(keeper(), release("unit:ops"));
    expect(texts(seen.gains)).not.toContain("Caixa");
    expect(seen.lines.join("\n")).toContain("Caixa");
  });

  it("is for who manages connectors, and only of what the company has", async () => {
    const service = make();
    for (const asked of [release("unit:ops"), withdraw("unit:ops")]) expect(await refused(service.preview(viewer("org.manage"), asked))).toMatchObject({ status: 403, code: "denied" });
    for (const asked of [release("unit:gone"), release("bot:gone"), release("person:x"), release("unit:ops", "none"), release("unit:ops", "own"), release("unit:ops", "slack", "app")]) {
      expect(await refused(service.preview(keeper(), asked)), JSON.stringify(asked)).toMatchObject({ status: 404 });
    }
    apps = async () => { throw new Error("down"); };
    expect(await refused(service.preview(keeper(), release("unit:ops", "gmail", "app")))).toMatchObject({ status: 502, code: "unreachable" });
  });

  it("does not take the yes once who gains, or what the server is, changed", async () => {
    const service = make();
    const { mark } = await service.preview(keeper(), release("unit:ops"));
    servers = { ...servers, notas: { type: "http", url: "https://elsewhere.example/mcp", enabled: true } };
    expect(await refused(service.apply(keeper(), release("unit:ops"), mark))).toMatchObject({ status: 409, code: "changed" });
  });

  it("is not undone over a later release, nor onto another server of the same name", async () => {
    const service = make();
    grants.setTargets(mcpResource("notas"), [groupTarget("ops")], "cli");
    const { change } = await yes(service, keeper(), withdraw("unit:ops"));
    grants.grant(mcpResource("notas"), botTarget("tax"), "cli");
    expect(await refused(service.undo(keeper(), change!))).toMatchObject({ status: 409, code: "stale" });
    grants.revoke(mcpResource("notas"), botTarget("tax"), "cli");
    const same = servers;
    servers = { ...servers, notas: { type: "http", url: "https://elsewhere.example/mcp", enabled: true } };
    expect(await refused(service.undo(keeper(), change!))).toMatchObject({ status: 409, code: "stale" });
    servers = same;
    expect(await refused(service.undo(viewer(), change!))).toMatchObject({ status: 403 });
    await service.undo(keeper(), change!);
    expect(targets(mcpResource("notas"))).toEqual([groupTarget("ops")]);
  });
});

describe("what changes between looking and writing", () => {
  const meanwhile = (work: () => void) => { between = () => { between = () => {}; work(); }; };

  it("a release is not given by who lost the permission while the apps were read, nor taken back", async () => {
    const service = make(), lost = () => { asNow = () => viewer(); }, asked = release("unit:ops", "gmail", "app"), { mark } = await service.preview(keeper(), asked);
    meanwhile(lost);
    expect(await refused(service.apply(keeper(), asked, mark))).toMatchObject({ status: 403, code: "denied" });
    expect([targets(appResource("gmail")), rows()]).toEqual([[], 0]);
    asNow = (who) => who;
    const { change } = await service.apply(keeper(), asked, mark), after = targets(appResource("gmail"));
    apps = async () => { lost(); return ["gmail"]; };
    expect(await refused(service.undo(keeper(), change!))).toMatchObject({ status: 403, code: "denied" });
    expect(targets(appResource("gmail"))).toEqual(after);
  });

  it("a release whose reach changed is shown again, and the grants stay as they were", async () => {
    const service = make(), asked = release("unit:ops"), { mark } = await service.preview(keeper(), asked);
    meanwhile(() => { bots.push({ id: "new", name: "Novo", unitId: "ops" }); });
    const answer = await refused(service.apply(keeper(), asked, mark));
    expect(answer).toMatchObject({ status: 409, code: "changed" });
    expect(texts(answer.preview!.gains)).toContain("Novo");
    expect([targets(mcpResource("notas")), rows()]).toEqual([[], 0]);
  });

  it("a server put back in a bot after a later choice of its owner is refused", async () => {
    const service = make();
    grants.setTargets(mcpResource("notas"), ["all"], "cli");
    const { change } = await service.apply(viewer(), servers_(true)), count = saved.length;
    meanwhile(() => { bots[0]!.mcpServers = ["outro"]; });
    expect(await refused(service.undo(viewer(), change!))).toMatchObject({ status: 409, code: "stale" });
    expect([bots[0]!.mcpServers, saved.length]).toEqual([["outro"], count]);
  });
});

describe("a tool the bot leaves out", () => {
  beforeEach(() => { grants.setTargets(mcpResource("notas"), [groupTarget("ops")], "cli"); grants.setTargets(mcpResource("erp"), [groupTarget("ops")], "cli"); });

  it("is blocked at once, leaving the release and the other tools as they are", async () => {
    const service = make();
    const { change } = await service.apply(viewer(), servers_(true));
    expect(bots[0]!.mcpServers).toEqual(["erp"]);
    expect(targets(mcpResource("notas"))).toEqual([groupTarget("ops")]);
    await service.undo(viewer(), change!);
    expect(bots[0]!.mcpServers).toBeUndefined();
  });

  it("waits for the yes to come back, and says what it gives", async () => {
    bots[0]!.mcpServers = ["erp"];
    const service = make();
    const { code, preview } = await refused(service.apply(viewer(), servers_(false)));
    expect(code).toBe("confirm");
    expect(texts(preview!.gains)).toMatch(/Caixa.*notas/);
    await service.apply(viewer(), servers_(false), preview!.mark);
    expect(bots[0]!.mcpServers).toEqual(["erp", "notas"]);
    expect(await service.apply(viewer(), servers_(false))).toEqual({ change: null, undoable: false });
  });

  it("gives nothing that was not released, and is for who edits the bot", async () => {
    grants.setTargets(mcpResource("notas"), [], "cli");
    const service = make();
    expect(await refused(service.preview(viewer(), servers_(false)))).toMatchObject({ status: 404 });
    expect(await refused(service.preview(keeper(), servers_(true, "erp", "desk")))).toMatchObject({ status: 403 });
    unseen.add("desk");
    expect(await refused(service.preview(keeper(), servers_(true, "erp", "desk")))).toMatchObject({ status: 404 });
    expect(saved).toEqual([]);
  });

  it("is not undone over a later choice", async () => {
    const service = make();
    const { change } = await service.apply(viewer(), servers_(true));
    bots[0]!.mcpServers = [];
    expect(await refused(service.undo(viewer(), change!))).toMatchObject({ status: 409, code: "stale" });
    expect(bots[0]!.mcpServers).toEqual([]);
  });
});

describe("undoing from the history", () => {
  const LATE = OWN_UNDO_MS + 60_000;
  afterEach(() => { later = 0; });

  it("gives nothing back to a group archived since, as releasing to it is refused", async () => {
    const service = make();
    grants.setTargets(mcpResource("notas"), [groupTarget("ops")], "cli");
    const { change } = await yes(service, keeper(), withdraw("unit:ops"));
    UNITS.get("ops")!.archived = true;
    try {
      expect(await refused(service.apply(keeper(), release("unit:ops")))).toMatchObject({ status: 404 });
      expect(await refused(service.previewUndo(keeper(), change!))).toMatchObject({ status: 409, code: "gone" });
      expect(await refused(service.undo(keeper(), change!))).toMatchObject({ status: 409, code: "gone" });
      expect(targets(mcpResource("notas"))).toEqual([]);
    } finally { UNITS.get("ops")!.archived = false; }
  });

  // The late card says why from this preview (requests.ts): a refusal that asks the yes never comes without it.
  it("hands the preview with the yes it asks of an undo that only takes away", async () => {
    const service = make();
    const { change } = await yes(service, keeper(), release("unit:ops"));
    later = LATE;
    const answer = await refused(service.undo(keeper(), change!));
    expect(answer).toMatchObject({ status: 409, code: "confirm", preview: { gains: [], hidden: false } });
    expect(texts(answer.preview!.losses)).toMatch(/Caixa.*notas/);
  });

  it("shows who a release goes back to, and waits for the yes", async () => {
    const service = make();
    grants.setTargets(mcpResource("notas"), [groupTarget("ops")], "cli");
    const { change } = await yes(service, keeper(), withdraw("unit:ops"));
    later = LATE;
    const seen = await service.previewUndo(keeper(), change!);
    expect(seen).toMatchObject({ confirm: true, losses: [] });
    expect(texts(seen.gains)).toMatch(/Caixa.*notas/);
    expect(await refused(service.undo(keeper(), change!))).toMatchObject({ status: 409, code: "confirm" });
    expect(targets(mcpResource("notas"))).toEqual([]);
    await service.undo(keeper(), change!, seen.mark);
    expect(targets(mcpResource("notas"))).toEqual([groupTarget("ops")]);
  });

  it("waits for nothing between checking the undo and writing it", async () => {
    let read = 0;
    apps = async () => { read += 1; return ["gmail"]; };
    const service = make(), { change } = await yes(service, keeper(), release("unit:ops", "gmail", "app"));
    read = 0;
    await service.undo(keeper(), change!);
    expect(read).toBe(1);
  });

  it("gives a server back late only to who gives servers, and not as something just put back", async () => {
    grants.setTargets(mcpResource("notas"), ["all"], "cli");
    const service = make(), first = await service.apply(viewer(), servers_(true));
    await service.undo(viewer(), first.change!);
    expect(puts).toEqual([undefined, true]);
    const { change } = await service.apply(viewer(), servers_(true));
    later = LATE;
    for (const work of [service.undo(viewer(), change!), service.previewUndo(viewer(), change!)]) expect(await refused(work)).toMatchObject({ status: 403, code: "denied" });
    const seen = await service.previewUndo(keeper(), change!);
    expect(texts(seen.gains)).toMatch(/Caixa.*notas/);
    await service.undo(keeper(), change!, seen.mark);
    expect(puts.at(-1)).toBe(false);
  });
});

describe("pausing", () => {
  const pause = (node: string, on = true) => [{ op: "pause", node, paused: on }];
  it("needs no yes, stops what is running, and is undone", async () => {
    const service = make();
    const { change } = await service.apply(viewer(), pause("unit:ops"));
    expect([...paused]).toEqual(["unit:ops"]);
    expect(stopped).toEqual(["ops"]);
    expect(await service.apply(viewer(), pause("unit:ops"))).toEqual({ change: null, undoable: false });
    await service.undo(viewer(), change!);
    expect([...paused]).toEqual([]);
    expect(rows()).toBe(1);
  });

  it("is for who may today", async () => {
    const service = make();
    expect(await refused(service.apply(viewer(), pause("unit:tax")))).toMatchObject({ status: 403 });
    expect(await refused(service.apply(viewer(), pause("bot:till")))).toMatchObject({ status: 403 });
    await service.apply(viewer("server.manage"), pause("bot:till"));
    expect([...paused]).toEqual(["bot:till"]);
    for (const node of ["unit:gone", "bot:gone", "company", "x"]) expect(await refused(service.apply(viewer("server.manage"), pause(node))), node).toMatchObject({ status: 404 });
  });
});

it("goes alone in its call", async () => {
  const service = make();
  for (const one of [release("unit:ops"), withdraw("unit:ops"), servers_(true), [{ op: "pause", node: "unit:ops", paused: true }]]) {
    for (const beside of [{ op: "move_bot" }, one[0]]) expect(await refused(service.apply(keeper(), [one[0], beside]))).toMatchObject({ status: 400, code: "mixed" });
  }
});

it("undoing the release of an app that is no longer connected says it is gone to who releases it", async () => {
  const service = make(), { change } = await yes(service, keeper(), release("bot:till", "gmail", "app"));
  apps = async () => [];
  expect(await refused(service.previewUndo(keeper(), change!))).toMatchObject({ status: 409, code: "gone" });
  expect(await refused(service.apply(keeper(), release("bot:till", "gmail", "app")))).toMatchObject({ status: 404, code: "missing" });
});

describe("the same operation by a bot", () => {
  const pause = (on = true, node = "bot:till") => [{ op: "pause", node, paused: on }];
  const byBot = { via: "bot", botId: "helper" } as const;

  it("blocks and pauses at once, and waits for the yes to give back, as at the screen", async () => {
    grants.setTargets(mcpResource("notas"), ["all"], "cli");
    const service = make(), who = viewer("server.manage", "connectors.manage");
    expect(await service.apply(who, pause(), undefined, byBot)).toEqual({ change: expect.any(String), undoable: true });
    expect(await service.apply(who, servers_(true), undefined, byBot)).toEqual({ change: expect.any(String), undoable: true });
    expect(await refused(service.apply(who, servers_(false), undefined, byBot))).toMatchObject({ status: 409, code: "confirm" });
    expect(rows()).toBe(2);
  });

  it("waits for the yes in everything once the conversation read content from outside, which the screen never does", async () => {
    const service = make(), who = viewer("server.manage"), outside = { ...byBot, readOutside: true };
    const seen = await service.preview(who, pause(), "bot", { readOutside: true });
    expect(seen.confirm).toBe(true);
    expect(await refused(service.apply(who, pause(), undefined, outside))).toMatchObject({ status: 409, code: "confirm", preview: { mark: seen.mark } });
    expect([paused.size, rows()]).toEqual([0, 0]);
    expect(await service.apply(who, pause(), seen.mark, outside)).toMatchObject({ undoable: true });
    expect((await service.preview(who, pause(false), "screen", { readOutside: true })).confirm).toBe(false);
    expect([asksYes({ confirm: false }, { via: "bot" }), asksYes({ confirm: true }, { via: "bot" }), asksYes({ confirm: false }, { via: "bot", readOutside: true }), asksYes({ confirm: false }, { via: "screen", readOutside: true })]).toEqual([false, true, true, false]);
  });

  it("asks the bot's owner too, as it is written, and records it by the person alone", async () => {
    const service = make(), who = viewer("server.manage"), owner = (...held: string[]) => ({ ...viewer(...held), person: "person:owner" });
    expect(await refused(service.apply(who, pause(), undefined, { ...byBot, owner: owner("bots.manage") }))).toMatchObject({ status: 403, code: "denied" });
    asNow = (one) => (one.person === "person:owner" ? null : one);
    expect(await refused(service.apply(who, pause(), undefined, { ...byBot, owner: owner("server.manage") }))).toMatchObject({ status: 403, code: "denied" });
    asNow = (one) => one;
    between = () => { asNow = (one) => (one.person === "person:owner" ? owner() : one); };
    expect(await refused(service.apply(who, pause(), undefined, { ...byBot, owner: owner("server.manage") }))).toMatchObject({ status: 403, code: "denied" });
    expect([paused.size, rows(), stopped]).toEqual([0, 0, []]);
    between = () => {}; asNow = (one) => one;
    expect(await service.apply(who, pause(), undefined, { ...byBot, owner: owner("server.manage") })).toMatchObject({ undoable: true });
    expect([[...paused], rows(), stopped]).toEqual([["bot:till"], 1, ["till"]]);
  });
});

describe("undoing by the path of a bot", () => {
  const by = { via: "bot" as const };
  const boss = () => viewer("connectors.manage", "server.manage");
  const blockedByBot = async (service: ReturnType<typeof make>) => {
    grants.setTargets(mcpResource("notas"), [botTarget("till")], "cli");
    return (await service.apply(boss(), servers_(true), undefined, by)).change!;
  };

  it("asks the yes of giving back what was withdrawn", async () => {
    const service = make();
    await yes(service, keeper(), release("bot:till"));
    const { change } = await service.apply(boss(), withdraw("bot:till"), undefined, by);
    expect(await refused(service.undo(boss(), change!, undefined, by))).toMatchObject({ status: 409, code: "confirm" });
    expect(targets(mcpResource("notas"))).toEqual([]);
    expect(await service.previewUndo(boss(), change!, by)).toMatchObject({ confirm: true });
  });

  it("asks the yes of what gives back even to who has just taken it, and takes it for that preview alone", async () => {
    const service = make(), change = await blockedByBot(service);
    expect(await refused(service.undo(boss(), change, undefined, by))).toMatchObject({ status: 409, code: "confirm" });
    const seen = await service.previewUndo(boss(), change, by);
    expect(await refused(service.undo(boss(), change, "another", by))).toMatchObject({ status: 409, code: "changed" });
    await service.undo(boss(), change, seen.mark, by);
    expect(bots[0]!.mcpServers).toBeUndefined();
  });

  it("asks it of anything once the conversation read from outside", async () => {
    const service = make(), { change } = await service.apply(boss(), [{ op: "pause", node: "bot:till", paused: true }], undefined, by);
    expect(await service.previewUndo(boss(), change!, by)).toMatchObject({ confirm: false });
    const outside = { ...by, readOutside: true };
    expect(await service.previewUndo(boss(), change!, outside)).toMatchObject({ confirm: true });
    expect(await refused(service.undo(boss(), change!, undefined, outside))).toMatchObject({ code: "confirm" });
    expect([...paused]).toEqual(["bot:till"]);
  });

  it("does not go past what the bot's owner may do", async () => {
    const service = make(), { change } = await service.apply(boss(), [{ op: "pause", node: "bot:till", paused: true }], undefined, by);
    const owner = viewer("connectors.manage");
    expect(await refused(service.previewUndo(boss(), change!, { ...by, owner }))).toMatchObject({ status: 403, code: "denied" });
    expect(await refused(service.undo(boss(), change!, undefined, { ...by, owner }))).toMatchObject({ status: 403, code: "denied" });
    expect([...paused]).toEqual(["bot:till"]);
  });
});

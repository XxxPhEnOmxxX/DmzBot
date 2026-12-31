import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { vi, afterEach, beforeEach, describe, expect, it } from "vitest";

import { readAudit } from "./identity/audit.ts";
import { createManages } from "./identity/manages.ts";
import { createOrg } from "./identity/org.ts";
import { createPeopleDirectory } from "./identity/people-directory.ts";
import { createUnitWork } from "./identity/unit-work.ts";
import { activePerson, temporaryIdentity } from "./identity/test-fixtures.ts";
import { createAutomationLog } from "./host/automation-log.ts";
import { createUnitReach } from "./unit-reach.ts";
import { createUnitContexts } from "./unit-context.ts";
import { createUnitDefaults } from "./unit-defaults.ts";
import { createOrgHost } from "./host/org-host.ts";
import { createOrgSetupRequests } from "./org-setup-requests.ts";
import "./server-line-packs.ts";
import { personKeyOf } from "./person-key.ts";
import type { Message, Store } from "./store.ts";
import { OWN_UNDO_MS } from "./studio/apply.ts";
import { arrangeFamily } from "./studio/arrange-operations.ts";
import { createChanges } from "./studio/changes.ts";
import { createLayout } from "./studio/layout.ts";
import type { StudioViewer } from "./studio/structure.ts";
import { watchCards } from "./studio/card-marks.ts";

let identity: ReturnType<typeof temporaryIdentity>, dir: string;
let messages: Message[];
let host: ReturnType<typeof createOrgHost>;
let makeHost: (more?: Pick<Parameters<typeof createOrgHost>[0], "work">) => typeof host;
let requests: ReturnType<typeof createOrgSetupRequests>;
type Bot = { id: string; name: string; unitId?: string; unitSubgroups?: boolean; defaultBot?: unknown };
let bots: Bot[];
const staged = new Map<string, string | null>();
/** What entering each group brings (the server's releases). */
let gains: (botId: string, from: string | null, to: string) => string[];
let under: (unitId: string, parentId: string) => string[];
const registry = () => ({
  all: () => bots,
  may: (person: string, botId: string) => person.startsWith("p_") && (botId !== "locked"),
  stage: (botId: string, unitId: string | null) => void staged.set(botId, unitId),
  unstage: () => staged.clear(),
  place: (_person: string, botId: string, at: { unitId: string | null; subgroups: boolean }) => {
    Object.assign(bots.find((one) => one.id === botId)!, { unitId: at.unitId ?? undefined, unitSubgroups: at.subgroups || undefined });
  },
});

/** What a move gives and takes, as this person may read it (server/studio/impact.ts). */
let impact: (person: string, move: object) => { gains?: string[]; losses?: string[]; hidden?: boolean };
/** How long after what was done it is. */
let later: number;
/** The bots each person does not see. */
let unseen: Map<string, Set<string>>;
/** The whole tree, arranged by who holds the structure. */
const tree = (allowed: boolean) => {
  const units = host.units();
  const node = (id: string, name: string) => ({ id, kind: id.split(":")[0]!, name, can: [{ op: "arrange", allowed }] });
  return { nodes: [node("company", "Office"), ...units.map((unit) => node(`unit:${unit.id}`, unit.name))], places: units.map((unit) => ({ node: `unit:${unit.id}`, parent: unit.parentId ? `unit:${unit.parentId}` : "company" })) };
};
const stored = () => {
  const people = createPeopleDirectory(identity.db), idOf = (key: string) => people.byKey(key)!.id;
  const family = arrangeFamily({ layout: createLayout(identity.db), transaction: (work) => host.transaction(work), tree: (viewer) => tree(host.hasStructure(viewer.person)) });
  return { changes: createChanges(identity.db), personId: idOf, now: () => Date.now() + later, studio: () => ({ family, impact: ({ person: who }: StudioViewer, move: object) => {
    const { gains = [], losses = [], hidden = false } = impact(who, move), line = (text: string) => ({ family: "mcp", meaning: "granted" as const, text });
    return { gains: gains.map(line), losses: losses.map(line), hidden, stays: "" };
  }, viewer: (key: string) => ({ person: key, visible: { bot: (id: string) => !unseen.get(key)?.has(id), thread: () => !unseen.get(key)?.has("thread") } }) as unknown as StudioViewer }) };
};
const kept = () => identity.db.prepare('SELECT "by", via, bot_id, operations, undone_at FROM org_changes ORDER BY rowid').all().map((row) => ({ by: row.by, via: row.via, bot: row.bot_id, operations: JSON.parse(String(row.operations)), undone: row.undone_at !== null }));

beforeEach(() => {
  identity = temporaryIdentity();
  dir = mkdtempSync(join(tmpdir(), "dmz-org-requests-"));
  messages = [];
  bots = [{ id: "till", name: "Caixa" }, { id: "locked", name: "Cofre" }, { id: "own", name: "DmzBot", defaultBot: { person: "x" } }];
  staged.clear();
  unseen = new Map(); later = 0;
  impact = () => ({});
  gains = () => [];
  under = () => [];
  const org = createOrg(identity.db);
  makeHost = (more = {}) => createOrgHost({ ...more, contexts: createUnitContexts(join(dir, "unit-contexts.json")), defaults: createUnitDefaults(join(dir, "unit-defaults.json")), org, manages: createManages(identity.db, org.read), people: createPeopleDirectory(identity.db), botUnit: (id) => (staged.has(id) ? staged.get(id) ?? undefined : bots.find((one) => one.id === id)?.unitId), gains: (botId, from, to) => gains(botId, from, to), gainsUnder: (unit, parent) => under(unit, parent), reach: createUnitReach(join(dir, "unit-reach.json")), botsIn: (unit) => bots.filter((bot) => (staged.has(bot.id) ? staged.get(bot.id) : bot.unitId) === unit).length, log: createAutomationLog({ file: join(dir, "log.json") }), tell: () => {} });
  host = makeHost();
  const store = {
    messagesFor: () => messages,
    appendMessage: (_threadId: string, message: Partial<Message>) => { const made = { id: `m${messages.length}`, ...message } as Message; messages.push(made); return made; },
    patchMessage: (_threadId: string, id: string, patch: Partial<Message>) => { Object.assign(messages.find((one) => one.id === id)!, patch); },
  } as unknown as Pick<Store, "messagesFor" | "appendMessage" | "patchMessage">;
  requests = createOrgSetupRequests({ org: host, store, bots: registry(), ...stored() });
});
afterEach(() => { identity.close(); rmSync(dir, { recursive: true, force: true }); });

const person = (email: string, profile = "member") => { const id = activePerson(identity.db, email, profile).id; return { id, key: personKeyOf(id), email }; };
const names = () => host.units().map((unit) => unit.name);
const card = () => messages.at(-1)!.card!;
const submit = (who: { key: string }, operations: unknown[], owner: string | null = null) =>
  requests.submit({ botId: "b1", threadId: "t1", person: who.key, owner, plan: { reason: "asked", org: operations } });

describe("the words of the card", () => {
  it("are in the language of who asked, the group's and person's names as written", () => {
    const boss = person("admin@x.test", "admin"), gina = person("gina@x.test");
    host.createUnit(boss.key, { name: "Sul" });
    const store = { messagesFor: () => messages, appendMessage: (_t: string, message: Omit<Message, "id" | "at">) => { messages.push({ ...message, id: "m", at: 1 } as Message); return messages.at(-1)!; }, patchMessage: () => {} } as unknown as Pick<Store, "messagesFor" | "appendMessage" | "patchMessage">;
    createOrgSetupRequests({ org: host, store, bots: registry(), ...stored(), language: (key) => (key === boss.key ? "pt-BR" : undefined) })
      .submit({ botId: "b1", threadId: "t1", person: boss.key, owner: null, plan: { reason: "Pedido", org: [{ op: "add_person", group: "Sul", person: gina.email }] } });
    expect(card().title).toBe("Mudar os grupos?");
    expect(card().subtitle).toContain("Motivo: Pedido");
    expect(card().subtitle).toContain(`(${gina.email}) em "Sul" como membro.`);
  });

  it("say why a confirmation could not apply in that language too", () => {
    const boss = person("admin@x.test", "admin"), gina = person("gina@x.test");
    host.createUnit(boss.key, { name: "Sul" });
    const told = createOrgSetupRequests({ org: host, bots: registry(), ...stored(), language: () => "pt-BR",
      store: { messagesFor: () => messages, appendMessage: (_t: string, message: Omit<Message, "id" | "at">) => { messages.push({ ...message, id: "m", at: 1 } as Message); return messages.at(-1)!; }, patchMessage: (_t: string, _id: string, patch: Partial<Message>) => { Object.assign(messages.at(-1)!, patch); } } as unknown as Pick<Store, "messagesFor" | "appendMessage" | "patchMessage"> });
    const asked = told.submit({ botId: "b1", threadId: "t1", person: boss.key, owner: null, plan: { reason: "Pedido", org: [{ op: "add_person", group: "Sul", person: gina.email }] } });
    identity.db.prepare("UPDATE org_units SET archived_at = 1").run();
    told.respond({ threadId: "t1", requestId: asked.requestId, behavior: "allow", person: boss.key });
    expect(card().held).toBe("Não há um grupo assim.");
  });
});

describe("what applies at once", () => {
  it("creates and renames, leaving a receipt the person can undo", () => {
    const boss = person("admin@x.test", "admin");
    const noted = vi.fn(), unwatch = watchCards(noted);
    const done = submit(boss, [{ op: "create_group", name: "Sul" }, { op: "create_group", name: "Financeiro", parent: "Sul" }]);
    expect(done).toMatchObject({ applied: true, state: "applied" });
    expect(names()).toEqual(["Sul", "Financeiro"]);
    expect(card()).toMatchObject({ answered: "allow", autoApplied: true, options: [] });
    expect(noted.mock.calls).toEqual([[{ threadId: "t1", requestId: card().requestId, nodes: host.units().map((unit) => `unit:${unit.id}`), undoable: true, change: expect.any(String) }]]);
    unwatch();
    expect(requests.undo({ threadId: "t1", requestId: card().requestId!, person: boss.key })).toMatchObject({ state: "undone" });
    expect(names()).toEqual([]);
  });

  it("still undoes after someone arranged the groups: the arrangement is not structure", () => {
    const boss = person("admin@x.test", "admin");
    submit(boss, [{ op: "create_group", name: "Sul" }]);
    const version = host.version(), node = `unit:${host.units()[0]!.id}`;
    const tree = { nodes: ["company", node].map((id) => ({ id, kind: "unit", name: id, can: [{ op: "arrange", allowed: true }] })), places: [{ node, parent: "company" }] };
    createLayout(identity.db).arrange({ by: boss.id, ...tree }, { node, parent: "company", after: null, side: "left" });
    expect(host.version()).toBe(version);
    expect(requests.undo({ threadId: "t1", requestId: card().requestId!, person: boss.key })).toMatchObject({ state: "undone" });
  });

  it("undoes with other changes since, and not once what it touched changed, nor for someone else", () => {
    const boss = person("admin@x.test", "admin"), other = person("other@x.test", "admin");
    submit(boss, [{ op: "create_group", name: "Sul" }]);
    const requestId = card().requestId!;
    expect(requests.undo({ threadId: "t1", requestId, person: other.key })).toMatchObject({ state: "invalid", status: 403 });
    const south = host.units()[0]!.id;
    host.createUnit(boss.key, { name: "Norte" });
    host.changeUnit(boss.key, south, { name: "Sudeste" });
    expect(requests.undo({ threadId: "t1", requestId, person: boss.key })).toMatchObject({ state: "invalid", stale: true, error: expect.stringContaining('"Sudeste" changed since') });
    host.changeUnit(boss.key, south, { name: "Sul" });
    expect(requests.undo({ threadId: "t1", requestId, person: boss.key })).toMatchObject({ state: "undone" });
    expect(names()).toEqual(["Norte"]);
  });

  it("changes nothing when one operation of the plan is refused", () => {
    const boss = person("admin@x.test", "admin");
    expect(() => submit(boss, [{ op: "create_group", name: "Sul" }, { op: "archive_group", group: "Nada" }])).toThrow(/no such group/);
    expect(names()).toEqual([]);
    expect(messages).toEqual([]);
  });
});

describe("what waits for a yes", () => {
  it("asks before giving a person access, and applies what was shown only for who asked", () => {
    const boss = person("admin@x.test", "admin"), gina = person("gina@x.test"), other = person("other@x.test", "admin");
    host.createUnit(boss.key, { name: "Sul" });
    const asked = submit(boss, [{ op: "add_person", group: "Sul", person: gina.email, role: "responsible" }]);
    expect(asked).toMatchObject({ applied: false, state: "pending" });
    const requestId = card().requestId!;
    expect(card().subtitle).toContain("gina@x.test");
    expect(host.view(boss.key).units[0]!.people).toEqual([]);
    expect(requests.respond({ threadId: "t1", requestId, behavior: "allow", person: other.key })).toMatchObject({ status: 403 });
    expect(requests.respond({ threadId: "t1", requestId, behavior: "allow", person: boss.key })).toMatchObject({ status: 200, body: { outcome: "allowed-once" } });
    expect(host.view(boss.key).units[0]!.people).toMatchObject([{ id: gina.id, role: "responsible" }]);
    expect(card().answered).toBe("allow");
    expect(requests.respond({ threadId: "t1", requestId, behavior: "allow", person: boss.key })).toMatchObject({ status: 200, body: { alreadySettled: true } });
  });

  it("asks before archiving and before raising the level, keeps a no as no, and checks again at the yes", () => {
    const boss = person("admin@x.test", "admin");
    const unit = host.createUnit(boss.key, { name: "Sul", defaultLevel: "view" }).id;
    expect(submit(boss, [{ op: "change_group", group: unit, level: "chat" }])).toMatchObject({ state: "pending" });
    expect(submit(boss, [{ op: "archive_group", group: unit }])).toMatchObject({ state: "pending" });
    expect(requests.respond({ threadId: "t1", requestId: card().requestId!, behavior: "deny", person: boss.key })).toMatchObject({ body: { outcome: "rejected" } });
    expect(names()).toEqual(["Sul"]);
    submit(boss, [{ op: "archive_group", group: unit }]);
    host.createUnit(boss.key, { name: "Dentro", parentId: unit });
    expect(requests.respond({ threadId: "t1", requestId: card().requestId!, behavior: "allow", person: boss.key })).toMatchObject({ status: 200, body: { outcome: "rejected" } });
    expect(names()).toEqual(["Sul", "Dentro"]);
    expect(card().expired).toBe(true);
  });

  it("asks before moving a group whose bots would get something, naming it", () => {
    const boss = person("admin@x.test", "admin");
    const sales = host.createUnit(boss.key, { name: "Vendas" }).id, stock = host.createUnit(boss.key, { name: "Estoque" }).id;
    under = (unit, parent) => (unit === stock && parent === sales ? ["erp"] : []);
    impact = () => ({ gains: ["Mesa gets erp"] });
    expect(submit(boss, [{ op: "change_group", group: "Estoque", parent: "Vendas" }])).toMatchObject({ state: "pending" });
    expect(card().subtitle).toContain("Mesa gets erp");
    expect(host.units().find((unit) => unit.id === stock)!.parentId).toBeNull();
    requests.respond({ threadId: "t1", requestId: card().requestId!, behavior: "allow", person: boss.key });
    expect(host.units().find((unit) => unit.id === stock)!.parentId).toBe(sales);
  });

  it("asks for everything in a conversation that read content from outside, and applies only with that yes", () => {
    const boss = person("admin@x.test", "admin"), south = host.createUnit(boss.key, { name: "Sul" }).id;
    host.setPerson(boss.key, south, person("gina@x.test").id, "responsible"); // or no bot could be moved into it
    const outside = (operation: object) => requests.submit({ botId: "b1", threadId: "t1", person: boss.key, owner: null, readOutside: true, plan: { reason: "asked", org: [operation] } });
    const before = JSON.stringify([host.units(), bots, kept()]);
    for (const operation of [{ op: "create_group", name: "Norte" }, { op: "change_group", group: south, name: "Sudeste" }, { op: "move_bot", bot: "till", group: south }, { op: "arrange", node: `unit:${south}`, parent: "company", side: "left" }]) {
      expect(outside(operation), operation.op).toMatchObject({ applied: false, state: "pending" });
      expect(card()).toMatchObject({ options: ["Confirm", "Cancel"], orgRequest: { person: boss.key } });
      expect(JSON.stringify([host.units(), bots, kept()]), operation.op).toBe(before);
    }
    outside({ op: "change_group", group: south, name: "Sudeste" });
    requests.respond({ threadId: "t1", requestId: card().requestId!, behavior: "allow", person: boss.key });
    expect(names()).toEqual(["Sudeste"]);
    expect(submit(boss, [{ op: "create_group", name: "Norte" }])).toMatchObject({ applied: true });
  });

  it("answers null for a card that is not its own", () => {
    expect(requests.respond({ threadId: "t1", requestId: "zz", behavior: "allow", person: "p_x" })).toBeNull();
  });
});

describe("a groups card that waits, for the map", () => {
  it("is told to who asked while they read the conversation, with what its yes would do now, and is over once answered", () => {
    const boss = person("admin@x.test", "admin"), gina = person("gina@x.test"), other = person("other@x.test", "admin");
    const unit = host.createUnit(boss.key, { name: "Sul" }).id;
    impact = () => ({ gains: ["Notas"], hidden: true });
    submit(boss, [{ op: "add_person", group: "Sul", person: gina.email, role: "responsible" }]);
    const ask = () => ({ threadId: "t1", requestId: card().requestId!, person: boss.key });
    expect(requests.pending(ask())).toMatchObject({ reason: "asked", nodes: [`unit:${unit}`], preview: { confirm: true, lines: [expect.stringContaining("gina@x.test")] } });
    expect(requests.pending({ ...ask(), person: other.key })).toBeNull();
    unseen.set(boss.key, new Set(["thread"]));
    expect(requests.pending(ask())).toBeNull();
    unseen.clear();
    expect([host.view(boss.key).units[0]!.people, kept()]).toEqual([[], []]);
    requests.respond({ ...ask(), behavior: "allow" });
    expect(requests.pending(ask())).toBe("closed");
  });

  it("shows what moving a bot gives, says that part is kept from who asks, and has no preview where it no longer applies", () => {
    const boss = person("admin@x.test", "admin");
    const unit = host.createUnit(boss.key, { name: "Sul" }).id;
    host.setPerson(boss.key, unit, person("gina@x.test").id, "responsible");
    gains = () => ["Notas"];
    impact = () => ({ gains: ["Notas"], hidden: true });
    submit(boss, [{ op: "move_bot", bot: "till", group: unit }]);
    const ask = { threadId: "t1", requestId: card().requestId!, person: boss.key };
    expect(requests.pending(ask)).toMatchObject({ nodes: ["bot:till", `unit:${unit}`], preview: { gains: [{ text: "Notas" }], hidden: true } });
    bots.splice(0, 1);
    expect(requests.pending(ask)).toMatchObject({ preview: null, nodes: [] });
  });

  it("comes without its preview, rather than failing, when reading what it would do breaks", () => {
    const boss = person("admin@x.test", "admin");
    const unit = host.createUnit(boss.key, { name: "Sul" }).id;
    host.setPerson(boss.key, unit, person("gina@x.test").id, "responsible");
    submit(boss, [{ op: "move_bot", bot: "till", group: unit }]);
    impact = () => { throw new TypeError("broken"); };
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(requests.pending({ threadId: "t1", requestId: card().requestId!, person: boss.key })).toMatchObject({ reason: "asked", preview: null, nodes: [] });
    expect(logged).toHaveBeenCalledWith(expect.stringContaining("broken"));
    logged.mockRestore();
  });
});

describe("authority", () => {
  it("refuses what the person cannot do, and what the bot's owner cannot do", () => {
    const boss = person("admin@x.test", "admin"), gina = person("gina@x.test"), ana = person("ana@x.test"), caio = person("caio@x.test");
    const south = host.createUnit(boss.key, { name: "Sul" }).id;
    host.createUnit(boss.key, { name: "Norte" });
    host.setPerson(boss.key, south, gina.id, "responsible");
    expect(() => submit(gina, [{ op: "create_group", name: "X" }])).toThrow(/do not manage/);
    expect(() => submit(gina, [{ op: "add_person", group: "Norte", person: ana.email }])).toThrow(/do not manage/);
    expect(submit(gina, [{ op: "add_person", group: "Sul", person: ana.email }])).toMatchObject({ state: "pending" });
    expect(() => submit(boss, [{ op: "create_group", name: "Y" }], caio.key)).toThrow(/do not manage/);
  });
});

describe("a bot's group", () => {
  const setUp = () => {
    const boss = person("admin@x.test", "admin"), gina = person("gina@x.test");
    const sul = host.createUnit(boss.key, { name: "Sul" }).id;
    host.setPerson(boss.key, sul, gina.id, "responsible");
    return { boss, gina, sul };
  };
  const caixa = () => bots[0]!;
  const move = (group: string, more: object = {}, bot = "Caixa") => ({ op: "move_bot", bot, group, ...more });

  it("asks before putting a bot in a group, which gives its people the bot, and places it on the yes", () => {
    const { boss, sul } = setUp();
    expect(submit(boss, [move("Sul")])).toMatchObject({ applied: false, state: "pending" });
    expect(card().subtitle).toContain("Caixa");
    expect(card().subtitle).toContain("shared conversations");
    expect(caixa().unitId).toBeUndefined();
    requests.respond({ threadId: "t1", requestId: card().requestId!, behavior: "allow", person: boss.key });
    expect(caixa().unitId).toBe(sul);
  });

  it("names on the card each resource the bot gets by entering, and records them with who moved it", () => {
    const { boss, sul } = setUp();
    gains = (_botId, from, to) => (from === null && to === sul ? ["agenda", "gmail"] : []);
    impact = (_person, asked) => (JSON.stringify(asked) === JSON.stringify({ bot: "till", to: sul, subgroups: false }) ? { gains: ["Caixa gets agenda", "Caixa gets gmail"] } : {});
    submit(boss, [move("Sul")]);
    expect(card().subtitle).toContain("Caixa gets agenda\nCaixa gets gmail");
    expect(card().subtitle).not.toContain("something you can't see");
    expect(readAudit(identity.db, { type: "org" }).events.filter((line) => line.event === "org.bot-moved")).toEqual([]);
    requests.respond({ threadId: "t1", requestId: card().requestId!, behavior: "allow", person: boss.key });
    expect(readAudit(identity.db, { type: "org" }).events.find((line) => line.event === "org.bot-moved"))
      .toMatchObject({ actor: boss.id, target: "till", details: { bot: "Caixa", resources: "agenda, gmail" } });
  });

  it("takes a bot out at once, and Undo puts it back where it was", () => {
    const { boss, sul } = setUp();
    Object.assign(caixa(), { unitId: sul, unitSubgroups: true });
    expect(submit(boss, [move("none")])).toMatchObject({ applied: true });
    expect(caixa().unitId).toBeUndefined();
    expect(requests.undo({ threadId: "t1", requestId: card().requestId!, person: boss.key })).toMatchObject({ state: "undone" });
    expect(caixa()).toMatchObject({ unitId: sul, unitSubgroups: true });
  });

  it("asks before opening a bot to the groups under it", () => {
    const { boss, sul } = setUp();
    caixa().unitId = sul;
    expect(submit(boss, [move("Sul", { subgroups: true })])).toMatchObject({ state: "pending" });
    expect(card().subtitle).toContain("groups under");
  });

  it("refuses a bot it may not move, a person's own DmzBot, an unknown bot and a group nobody answers for", () => {
    const { boss } = setUp();
    host.createUnit(boss.key, { name: "Vazio" });
    expect(() => submit(boss, [move("Sul", {}, "Cofre")])).toThrow(/do not manage/);
    expect(() => submit(boss, [move("Sul", {}, "DmzBot")])).toThrow(/no such bot/);
    expect(() => submit(boss, [move("Sul", {}, "Nada")])).toThrow(/no such bot/);
    expect(() => submit(boss, [move("Vazio")])).toThrow(/needs a responsible/);
    expect(messages).toEqual([]);
  });

  it("leaves the bot registry alone while a plan is only checked, and when a later operation is refused", () => {
    const { boss, sul } = setUp();
    caixa().unitId = sul;
    expect(() => submit(boss, [move("none"), { op: "archive_group", group: "Nada" }])).toThrow();
    expect(caixa().unitId).toBe(sul);
    submit(boss, [move("none"), { op: "archive_group", group: "Sul" }]);
    expect(caixa().unitId).toBe(sul);
  });
});

it("a plan carries neither the reach between groups nor what only the server writes", () => {
  const boss = person("admin@x.test", "admin"), before = host.units().length;
  for (const one of [{ op: "set_reach", reach: "open" }, { op: "create_group", name: "Norte", as: "x" }, { op: "move_bot", bot: "till", group: "none", led: true }]) expect(() => submit(boss, [one as never]), one.op).toThrow();
  expect([host.units().length, host.reach()]).toEqual([before, "coordinators"]);
});

describe("Undo on the card, once some time has passed", () => {
  const LATE = OWN_UNDO_MS + 60_000;
  const undo = (who: { key: string }) => requests.undo({ threadId: "t1", requestId: card().requestId!, person: who.key });
  const setUp = () => {
    const boss = person("admin@x.test", "admin"), gina = person("gina@x.test"), sul = host.createUnit(boss.key, { name: "Sul" }).id;
    host.setPerson(boss.key, sul, boss.id, "responsible");
    host.setPerson(boss.key, sul, gina.id, "member");
    bots[0]!.unitId = sul;
    host.setCoordinator(boss.key, sul, "till");
    return { boss, gina, sul };
  };
  const role = (unit: string, id: string) => host.peopleOf(unit).get(id);

  it("still goes straight when it only takes away what the change gave", () => {
    const { boss, sul } = setUp();
    submit(boss, [{ op: "create_group", name: "Norte" }]);
    later = LATE;
    expect(undo(boss)).toMatchObject({ state: "undone" });
    expect(names()).toEqual(["Sul"]);
    later = 0;
    submit(boss, [{ op: "change_group", group: sul, name: "Sudeste" }]);
    later = LATE;
    expect(undo(boss)).toMatchObject({ state: "undone" });
    expect(names()).toEqual(["Sul"]);
  });

  it("gives nothing back: neither a person, a coordinator, a bot's group nor a level", () => {
    const { boss, gina, sul } = setUp();
    const state = () => [role(sul, gina.id), host.coordinatorOf(sul), bots[0]!.unitId, host.units()[0]!.defaultLevel];
    for (const operation of [
      { op: "remove_person", group: "Sul", person: gina.email }, { op: "set_coordinator", group: "Sul", bot: "none" },
      { op: "change_group", group: "Sul", level: "view" }, { op: "move_bot", bot: "Caixa", group: "none" },
    ]) {
      const before = state();
      later = 0;
      expect(submit(boss, [operation]), operation.op).toMatchObject({ applied: true });
      const after = state();
      later = LATE;
      expect(undo(boss), operation.op).toMatchObject({ state: "invalid", status: 409, error: expect.stringMatching(/gives access back/) });
      expect([state(), card().undone]).toEqual([after, undefined]);
      // The card keeps that it is late, so it can lead to the line of the history.
      expect(card().orgRequest?.undoLate, operation.op).toBe(true);
      later = OWN_UNDO_MS - 5_000;
      expect(undo(boss), operation.op).toMatchObject({ state: "undone" });
      expect(state()).toEqual(before);
    }
  });

  it("holds back a group's return to where its bots get more, or something the person can't read", () => {
    const { boss, sul } = setUp(), norte = host.createUnit(boss.key, { name: "Norte", parentId: sul }).id;
    for (const brings of [{ gains: ["Sul's people see Norte"] }, { hidden: true }]) {
      later = 0; impact = () => ({});
      submit(boss, [{ op: "change_group", group: norte, parent: "top" }]);
      later = LATE; impact = () => brings;
      expect(undo(boss)).toMatchObject({ state: "invalid", status: 409 });
      impact = () => ({});
      expect(undo(boss)).toMatchObject({ state: "undone" });
    }
  });
});

describe("a group's coordinator, set by a bot", () => {
  const coordinate = (bot: string, group = "Sul") => ({ op: "set_coordinator", group, bot });
  const setUp = () => {
    const boss = person("admin@x.test", "admin"), gina = person("gina@x.test"), caio = person("caio@x.test");
    const sul = host.createUnit(boss.key, { name: "Sul" }).id;
    host.setPerson(boss.key, sul, gina.id, "responsible");
    host.setPerson(boss.key, sul, caio.id, "member");
    bots[0]!.unitId = sul;
    return { boss, gina, caio, sul, is: () => host.view(boss.key).units.find((unit) => unit.id === sul)!.coordinatorId ?? null };
  };

  it("waits for the person's yes, since it widens whom the bot reaches", () => {
    const { gina, is } = setUp();
    const asked = submit(gina, [coordinate("Caixa")]);
    expect(asked).toMatchObject({ applied: false, state: "pending" });
    expect(card().subtitle).toContain("Caixa");
    expect(is()).toBeNull();
    requests.respond({ threadId: "t1", requestId: asked.requestId, behavior: "allow", person: gina.key });
    expect(is()).toBe("till");
  });

  it("names the bot on the card and what it reaches under the installation's setting", () => {
    const { boss, gina } = setUp();
    const asked = () => { submit(gina, [coordinate("Caixa")]); return card().subtitle!; };
    expect(asked()).toContain('Caixa now coordinates "Sul".');
    expect(asked()).toContain("Caixa will reach the bots of this group and of the groups below it, and the coordinators of the other groups.");
    host.setReach(boss.key, "closed");
    expect(asked()).toContain("Caixa will reach the bots of this group and of the groups below it, and no other group.");
    host.setReach(boss.key, "open");
    expect(asked()).toContain("Every group's bots already reach each other on this installation");
  });

  it("takes it away at once, and Undo gives it back", () => {
    const { gina, sul, is } = setUp();
    host.setCoordinator(gina.key, sul, "till");
    expect(submit(gina, [coordinate("none")])).toMatchObject({ applied: true });
    expect(is()).toBeNull();
    expect(requests.undo({ threadId: "t1", requestId: card().requestId!, person: gina.key })).toMatchObject({ state: "undone" });
    expect(is()).toBe("till");
  });

  it("comes back with the bot that Undo returns to the group, and the card says when it does not", () => {
    const { boss, gina, sul, is } = setUp(), out = [{ op: "move_bot", bot: "Caixa", group: "none" }];
    const undo = (person: string) => requests.undo({ threadId: "t1", requestId: card().requestId!, person });
    host.setCoordinator(gina.key, sul, "till");
    submit(boss, out);
    expect(is()).toBeNull();
    expect(undo(boss.key)).toMatchObject({ state: "undone" });
    expect([bots[0]!.unitId, is(), card().undoneNote]).toEqual([sul, "till", undefined]);

    const mover = activePerson(identity.db, "mover@x.test", "member");
    submit({ key: personKeyOf(mover.id) }, out);
    expect(undo(personKeyOf(mover.id))).toMatchObject({ state: "undone" });
    expect([bots[0]!.unitId, is()]).toEqual([sul, null]);
    expect(card()).toMatchObject({ undone: true, undoneNote: expect.stringMatching(/Caixa.*"Sul".*no coordinator/) });
  });

  it("takes a bot put in the group by the same plan", () => {
    const { boss, is } = setUp();
    bots[0]!.unitId = undefined;
    const asked = submit(boss, [{ op: "move_bot", bot: "Caixa", group: "Sul" }, coordinate("Caixa")]);
    requests.respond({ threadId: "t1", requestId: asked.requestId, behavior: "allow", person: boss.key });
    expect(is()).toBe("till");
  });

  it("refuses who does not manage the group, a bot outside it and one that is not there", () => {
    const { gina, caio } = setUp();
    expect(() => submit(caio, [coordinate("Caixa")])).toThrow(/do not manage/);
    expect(() => submit(gina, [coordinate("Cofre")])).toThrow(/not in the group/);
    expect(() => submit(gina, [coordinate("Nada")])).toThrow(/no such bot/);
    expect(messages).toEqual([]);
  });
});

describe("a group's context proposed by a bot (Q788)", () => {
  const set = (text: string, group = "Sul") => ({ op: "set_group_context", group, text });
  const setUp = () => {
    const boss = person("admin@x.test", "admin"), gina = person("gina@x.test");
    const south = host.createUnit(boss.key, { name: "Sul" }).id;
    host.setPerson(boss.key, south, gina.id, "responsible");
    host.setContext(gina.key, south, "Opens at nine.");
    return { boss, gina, south, text: () => host.context(boss.key, south).text };
  };
  const yes = (who: { key: string }, requestId: string) => requests.respond({ threadId: "t1", requestId, behavior: "allow", person: who.key });

  it("always waits for the person's yes, shows the new and the current text whole, and writes exactly what was shown", () => {
    const { gina, text } = setUp();
    const next = `Opens at ten.\n${"long line ".repeat(400)}the end`;
    const asked = submit(gina, [set(next)]);
    expect(asked).toMatchObject({ applied: false, state: "pending" });
    expect(card().subtitle).toContain(next);
    expect(card().subtitle).toContain("Opens at nine.");
    expect(asked.detail).not.toContain("Opens at");
    expect(text()).toBe("Opens at nine.");
    expect(yes(gina, asked.requestId)).toMatchObject({ body: { outcome: "allowed-once" } });
    expect(text()).toBe(next);
    expect(card().orgRequest).not.toHaveProperty("undo");
  });

  it("clears it with an empty text", () => {
    const { gina, text } = setUp();
    yes(gina, submit(gina, [set("")]).requestId);
    expect(text()).toBe("");
  });

  it("refuses at the yes a person who has lost the group, and a text someone changed meanwhile", () => {
    const { boss, gina, south, text } = setUp();
    const first = submit(gina, [set("Mine.")]).requestId;
    host.setContext(boss.key, south, "Written on the screen.");
    yes(gina, first);
    expect(card().held).toContain("changed");
    expect(text()).toBe("Written on the screen.");
    const second = submit(gina, [set("Mine.")]).requestId;
    host.removePerson(boss.key, south, gina.id);
    yes(gina, second);
    expect(card().held).toBeTruthy();
    expect(text()).toBe("Written on the screen.");
  });

  it("refuses a group the person or the bot's owner does not manage, a text over the limit, and company in the plan", () => {
    const { boss, gina, text } = setUp();
    host.createUnit(boss.key, { name: "Norte" });
    const ana = person("ana@x.test");
    expect(() => submit(gina, [set("x", "Norte")])).toThrow();
    expect(() => submit(gina, [set("x")], ana.key)).toThrow();
    expect(() => submit(gina, [set("x".repeat(24_001))])).toThrow();
    expect(() => submit(boss, [set("x"), { op: "create_group", name: "Y" }])).toThrow();
    expect(() => submit(gina, [{ ...set("x"), before: "forged" }])).toThrow();
    expect(messages).toEqual([]);
    expect(text()).toBe("Opens at nine.");
  });
});

describe("going back to a group's earlier context", () => {
  const undo = { op: "undo_group_context", group: "Sul" };
  const setUp = () => {
    const boss = person("admin@x.test", "admin"), gina = person("gina@x.test");
    const south = host.createUnit(boss.key, { name: "Sul" }).id;
    host.setPerson(boss.key, south, gina.id, "responsible");
    for (const text of ["First.", "Second."]) host.setContext(gina.key, south, text);
    return { boss, gina, south, text: () => host.context(boss.key, south).text };
  };
  const yes = (who: { key: string }, requestId: string) => requests.respond({ threadId: "t1", requestId, behavior: "allow", person: who.key });

  it("waits for the yes, showing what comes back and what is there, and writes a new version", () => {
    const { gina, south, text } = setUp();
    const asked = submit(gina, [undo]);
    expect(asked.state).toBe("pending");
    expect(card().subtitle).toContain("First.");
    expect(card().subtitle).toContain("Second.");
    expect(asked.detail).not.toContain("First.");
    expect(text()).toBe("Second.");
    yes(gina, asked.requestId);
    expect(text()).toBe("First.");
    expect(host.context(gina.key, south).previous).toEqual({ version: 3, text: "Second." });
  });

  it("refuses at the yes a text changed meanwhile, even one that was changed back, and a group with nothing earlier", () => {
    const { boss, gina, south, text } = setUp();
    const asked = submit(gina, [undo]).requestId;
    host.setContext(boss.key, south, "Third.");
    host.setContext(boss.key, south, "Second.");
    yes(gina, asked);
    expect(card().held).toContain("changed");
    expect(text()).toBe("Second.");
    host.createUnit(boss.key, { name: "Norte" });
    expect(() => submit(boss, [{ op: "undo_group_context", group: "Norte" }])).toThrow();
    expect(() => submit(boss, [undo, { op: "create_group", name: "Y" }])).toThrow();
  });
});

describe("a group's defaults the agent sets", () => {
  const set = (defaults: object, group = "Sul") => ({ op: "set_group_defaults", group, defaults });
  const setUp = () => {
    const boss = person("admin@x.test", "admin"), gina = person("gina@x.test");
    const south = host.createUnit(boss.key, { name: "Sul" }).id;
    host.setPerson(boss.key, south, gina.id, "responsible");
    host.setDefaults(gina.key, south, { soul: "Old words." });
    return { boss, gina, south, own: () => host.defaults(boss.key, south).own };
  };
  const yes = (who: { key: string }, requestId: string) => requests.respond({ threadId: "t1", requestId, behavior: "allow", person: who.key });

  it("always waits for the person's yes, showing the new and the current ones whole, and writes what was shown", () => {
    const { gina, own } = setUp();
    const asked = submit(gina, [set({ soul: "New words.", approvalMode: "auto" })]);
    expect(asked.state).toBe("pending");
    for (const text of ["New words.", "Old words."]) expect(card().subtitle).toContain(text);
    expect(asked.detail).not.toContain("words");
    expect(own()).toEqual({ soul: "Old words." });
    yes(gina, asked.requestId);
    expect(own()).toEqual({ soul: "New words.", approvalMode: "auto" });
  });

  it("refuses at the yes defaults changed meanwhile, and company, strangers and tools in the plan", () => {
    const { boss, gina, south, own } = setUp();
    const asked = submit(gina, [set({ soul: "Mine." })]).requestId;
    host.setDefaults(boss.key, south, { soul: "Screen." });
    yes(gina, asked);
    expect(card().held).toContain("changed");
    expect(own()).toEqual({ soul: "Screen." });
    const ana = person("ana@x.test");
    expect(() => submit(gina, [set({})], ana.key)).toThrow();
    expect(() => submit(gina, [set({ mcpServers: ["x"] })])).toThrow();
    expect(() => submit(boss, [set({}), { op: "create_group", name: "Y" }])).toThrow();
  });
});

describe("what is kept of a change by the bot", () => {
  it("is the change, by whom and by which bot, and that it was undone", () => {
    const boss = person("admin@x.test", "admin");
    submit(boss, [{ op: "create_group", name: "Sul" }]);
    const id = host.units()[0]!.id;
    expect(kept()).toEqual([{ by: boss.id, via: "bot", bot: "b1", operations: [{ op: "create_group", name: "Sul", id }], undone: false }]);
    submit(boss, [{ op: "change_group", group: "Sul", name: "Sul" }]);
    expect(kept()).toHaveLength(1);
    submit(boss, [{ op: "change_group", group: "Sul", label: "Loja" }]);
    requests.undo({ threadId: "t1", requestId: card().requestId!, person: boss.key });
    expect(kept().map((one) => one.undone)).toEqual([false, true]);
  });

  it("waits for the yes, when there is one, and keeps nothing of what is refused", () => {
    const boss = person("admin@x.test", "admin"), gina = person("gina@x.test");
    const { id } = host.createUnit(boss.key, { name: "Sul" });
    const asked = submit(boss, [{ op: "add_person", group: "Sul", person: gina.email }]);
    expect(kept()).toEqual([]);
    requests.respond({ threadId: "t1", requestId: asked.requestId, behavior: "allow", person: boss.key });
    expect(kept()).toEqual([{ by: boss.id, via: "bot", bot: "b1", operations: [{ op: "add_person", group: id, person: gina.id, role: "member" }], undone: false }]);
    expect(() => submit(gina, [{ op: "archive_group", group: "Sul" }])).toThrow();
    expect(kept()).toHaveLength(1);
  });

  it("is not undone twice, by the conversation and by the screen", () => {
    const boss = person("admin@x.test", "admin");
    host.createUnit(boss.key, { name: "Norte" }); host.createUnit(boss.key, { name: "Sul" });
    submit(boss, [{ op: "arrange", node: `unit:${host.units()[1]!.id}`, parent: "company", after: null }]);
    createChanges(identity.db).undone(card().orgRequest!.change!, boss.id);
    expect(requests.undo({ threadId: "t1", requestId: card().requestId!, person: boss.key })).toMatchObject({ claimed: true, state: "already_undone" });
  });
});

describe("arranging by the bot", () => {
  const order = () => { const { nodes, places } = tree(true); return createLayout(identity.db).ordered(places, nodes).map((place) => [nodes.find((node) => node.id === place.node)!.name, place.side]); };
  const last = () => `unit:${host.units().find((unit) => unit.name === "Sul")!.id}`;

  it("applies at once, first when no place is said, and is undone", () => {
    const boss = person("admin@x.test", "admin");
    host.createUnit(boss.key, { name: "Norte" }); host.createUnit(boss.key, { name: "Sul" });
    expect(submit(boss, [{ op: "arrange", node: last(), parent: "company", side: "left" }])).toMatchObject({ applied: true, detail: expect.stringContaining("Sul") });
    expect(order()).toEqual([["Sul", "left"], ["Norte", undefined]]);
    expect(kept()).toMatchObject([{ via: "bot", bot: "b1", operations: [{ op: "arrange", node: last(), parent: "company", after: null, side: "left" }] }]);
    expect(requests.undo({ threadId: "t1", requestId: card().requestId!, person: boss.key })).toMatchObject({ state: "undone" });
    expect(order()).toEqual([["Norte", undefined], ["Sul", undefined]]);
    expect(kept()).toMatchObject([{ undone: true }]);
  });

  it("is refused to who may not, and does not go past the bot's owner", () => {
    const boss = person("admin@x.test", "admin"), gina = person("gina@x.test");
    host.createUnit(boss.key, { name: "Sul" });
    const asked = [{ op: "arrange", node: last(), parent: "company", after: null }];
    expect(() => submit(gina, asked)).toThrow(expect.objectContaining({ name: "OrgSetupError", status: 403 }));
    expect(() => submit(boss, asked, gina.key)).toThrow(expect.objectContaining({ status: 403 }));
    expect(() => submit(boss, [{ op: "arrange", node: "unit:gone", parent: "company", after: null }])).toThrow(expect.objectContaining({ status: 404 }));
    expect(() => submit(boss, [...asked, { op: "create_group", name: "X" }])).toThrow(/alone/);
    expect([messages, kept()]).toEqual([[], []]);
  });
});

it("takes no operation of a channel, of a resource, nor of the person's own bot", () => {
  const boss = person("admin@x.test", "admin");
  host.createUnit(boss.key, { name: "Sul" });
  for (const op of ["create_channel", "bind_channel", "release_resource", "pause", "set_preferences", "app_settings"]) {
    expect(() => submit(boss, [{ op, group: "Sul" }]), op).toThrow(expect.objectContaining({ name: "OrgSetupError", status: 400 }));
  }
});

describe("a bot the person does not see", () => {
  /** What the bot is told, for a name that is there and one that is not. */
  const told = (who: { key: string }, operation: (bot: string) => object, bot: string, owner: string | null = null) => {
    try { submit(who, [operation(bot)], owner); } catch (error) { const { name, message, code, status } = error as Error & { code?: string; status?: number }; return { name, message, code, status }; }
    throw new Error("it was not refused");
  };
  const operations: [string, (bot: string) => object][] = [
    ["move_bot", (bot) => ({ op: "move_bot", bot, group: "Sul" })],
    ["set_coordinator", (bot) => ({ op: "set_coordinator", group: "Sul", bot })],
  ];
  it.each(operations)("is answered by %s as one that does not exist, by name or id, for the person and for the bot's owner", (_op, operation) => {
    const boss = person("admin@x.test", "admin"), gina = person("gina@x.test");
    const sul = host.createUnit(boss.key, { name: "Sul" }).id;
    host.setPerson(boss.key, sul, gina.id, "responsible");
    unseen.set(gina.key, new Set(["till", "locked"]));
    for (const bot of ["Caixa", "till", "Cofre", "locked"]) expect(told(gina, operation, bot), bot).toEqual(told(gina, operation, "Nada"));
    expect(told(boss, operation, "Caixa", gina.key)).toEqual(told(boss, operation, "Nada", gina.key));
    expect([messages, kept()]).toEqual([[], []]);
  });

  it("is answered the same as a group's resource bot and as one of its kinds of work", () => {
    const boss = person("admin@x.test", "admin"), gina = person("gina@x.test"), org = createOrg(identity.db), work = createUnitWork(identity.db, org);
    work.readBotsWith((id) => { const bot = bots.find((one) => one.id === id); return bot && { name: bot.name, unitId: bot.unitId, personal: Boolean(bot.defaultBot) }; });
    host = makeHost({ work });
    const sul = host.createUnit(boss.key, { name: "Sul" }).id;
    host.setPerson(boss.key, sul, gina.id, "responsible");
    bots[0]!.unitId = sul;
    requests = createOrgSetupRequests({ org: host, store: { messagesFor: () => messages, appendMessage: () => { throw new Error("no card is shown"); }, patchMessage: () => {} } as never, bots: registry(), ...stored() });
    unseen.set(gina.key, new Set(["till"]));
    for (const operation of [(bot: string) => ({ op: "set_group_work", group: "Sul", bot }), (bot: string) => ({ op: "set_group_work", group: "Sul", types: [{ type: "Nota", bots: [bot] }] })]) {
      for (const bot of ["Caixa", "till"]) expect(told(gina, operation, bot)).toEqual(told(gina, operation, "Nada"));
      expect(() => submit(boss, [operation("Caixa")])).toThrow("no card is shown");
    }
  });

  it("does not make the name of one they see ambiguous, and is asked again at the yes", () => {
    const boss = person("admin@x.test", "admin"), gina = person("gina@x.test");
    host.setPerson(boss.key, host.createUnit(boss.key, { name: "Sul" }).id, gina.id, "responsible");
    bots.push({ id: "other-till", name: "Caixa" });
    unseen.set(boss.key, new Set(["other-till"]));
    const asked = submit(boss, [{ op: "move_bot", bot: "Caixa", group: "Sul" }]);
    unseen.set(boss.key, new Set(["till", "other-till"]));
    expect(requests.respond({ threadId: "t1", requestId: asked.requestId, behavior: "allow", person: boss.key })).toMatchObject({ body: { outcome: "rejected" } });
    expect(bots.map((bot) => bot.unitId)).toEqual([undefined, undefined, undefined, undefined]);
  });
});

describe("what a move gives and takes, told by the bot", () => {
  it("names only what the person may read, and says once, with no count, that something else changes", () => {
    const boss = person("admin@x.test", "admin"), gina = person("gina@x.test", "admin");
    const sales = host.createUnit(boss.key, { name: "Vendas" }).id;
    for (const name of ["Estoque", "Loja"]) host.createUnit(boss.key, { name });
    under = () => ["erp-secreto"];
    impact = (who) => (who === boss.key ? { gains: ["Caixa gets erp-secreto"] } : { losses: ["Mesa loses agenda"], hidden: true });
    const moves = ["Estoque", "Loja"].map((group) => ({ op: "change_group", group, parent: sales }));
    const told = (who: { key: string }) => { const asked = submit(who, moves); expect(asked.state).toBe("pending"); expect(card().subtitle).toContain(asked.detail); return asked.detail; };
    expect(told(boss)).toContain("Caixa gets erp-secreto");
    expect(told(boss)).not.toContain("can't see");
    const hers = told(gina);
    expect(hers).toContain("Mesa loses agenda");
    expect(hers).not.toContain("erp-secreto");
    expect(hers.match(/something you can't see/g)).toHaveLength(1);
  });

  it("tells on the receipt what was taken at once", () => {
    const boss = person("admin@x.test", "admin");
    const sul = host.createUnit(boss.key, { name: "Sul" }).id;
    bots[0]!.unitId = sul;
    impact = () => ({ losses: ["Caixa loses agenda"] });
    expect(submit(boss, [{ op: "move_bot", bot: "Caixa", group: "none" }])).toMatchObject({ applied: true, detail: expect.stringContaining("Caixa loses agenda") });
    expect(card().subtitle).toContain("Caixa loses agenda");
  });
});

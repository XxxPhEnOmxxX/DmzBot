import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { grantScopedApps, rememberedScopes, type ConnectorScopes } from "../../shared/connector-scopes.ts";
import type { ConnectorToolGrant } from "../../shared/wire.ts";
import { activePerson, temporaryIdentity } from "../identity/test-fixtures.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { BotRecord } from "../store.ts";
import "../server-line-packs.ts";
import { createStudioOperations, OWN_UNDO_MS, StudioRefusal, type OperationFamily } from "./apply.ts";
import { createChanges } from "./changes.ts";
import { choiceFamily, type SkillFacts } from "./choice-operations.ts";
import type { StudioViewer } from "./structure.ts";
import { forgetSkill, markArchived } from "../skill-curator/state.ts";

type Bot = { id: string; name: string; composio?: boolean; connectorScopes?: ConnectorScopes; connectorTools?: Record<string, ConnectorToolGrant>; createdBy: string };
type Skill = SkillFacts & { text: string };
let identity: ReturnType<typeof temporaryIdentity>, bossId: string, bots: Bot[], unseen: Set<string>, editable: Set<string>, connected: () => Promise<string[]>, held: Set<string>, skills: Record<string, Skill>, saves: number;

const viewer = (...permissions: string[]): StudioViewer => ({
  person: personKeyOf(bossId),
  auth: { kind: "session", via: "cookie", session: { id: "s", userId: bossId }, principal: { permissions: new Set(permissions) } } as unknown as RequestAuth,
  visible: { bot: (id: string) => !unseen.has(id), level: (id: string) => (editable.has(id) ? "edit" : "chat"), responsibleFor: () => false } as unknown as StudioViewer["visible"],
});
/** Who acts, when it is not the first person, and how long after the change. */
let actor: string | null, later: number;
/** What happens between looking at a change and making it, and what each person may do by then. */
let between: () => void, asNow: (viewer: StudioViewer) => StudioViewer | null;
/** Whether the floor of the bot lets who asks give it back. */
let opens: boolean, askedToOpen: object[];
const interrupted = (family: OperationFamily): OperationFamily => ({ ...family, rehearse: async (...args) => { const seen = await family.rehearse(...args); between(); return seen; } });
const make = () => {
  const changes = createChanges(identity.db);
  return createStudioOperations({
    families: [interrupted(choiceFamily({
      bots: () => bots as unknown as BotRecord[],
      opens: (_viewer, _bot, patch) => { askedToOpen.push(patch); return opens; },
      apps: {
        connected: () => connected(), released: (_bot, app) => !held.has(app), eachPersons: (app) => app === "calendar",
        // As the store saves it, which gives tools to every app that has a level.
        save: (_viewer, bot, next) => { saves++; const one = bots.find((each) => each.id === bot.id)!; Object.assign(one, next, next.connectorScopes && { connectorScopes: rememberedScopes(one.connectorScopes, next.connectorScopes) }); if (next.connectorScopes) grantScopedApps(one); },
      },
      skills: {
        find: (_viewer, _bot, name) => skills[name] ?? null,
        text: (_viewer, _bot, name) => skills[name]?.text || null,
        set: (_viewer, _bot, { name }, blocked) => { saves++; skills[name]!.blocked = blocked; return true; },
      },
    }))],
    asNow: (who) => asNow(who), nodeName: () => "Caixa", changes, version: () => 1, personId: () => actor ?? bossId, now: () => Date.now() + later,
  });
};
const refused = async (work: Promise<unknown>) => {
  try { await work; } catch (error) { if (error instanceof StudioRefusal) return { status: error.status, code: error.code }; throw error; }
  throw new Error("it was not refused");
};
const app = (blocked: boolean, name = "gmail", bot = "till") => [{ op: "set_bot_app", bot, app: name, blocked }];
const skill = (blocked: boolean, name = "notes", bot = "till") => [{ op: "set_bot_skill", bot, skill: name, blocked }];
const yes = async (service: ReturnType<typeof make>, who: StudioViewer, operations: object[]) => service.apply(who, operations, (await service.preview(who, operations)).mark);
const till = () => bots[0]!;

beforeEach(() => {
  identity = temporaryIdentity(); actor = null; later = 0; between = () => {}; asNow = (who) => who;
  bossId = activePerson(identity.db, "admin@x.test", "admin").id;
  bots = [{ id: "till", name: "Caixa", createdBy: "person:other" }];
  unseen = new Set(); opens = true; askedToOpen = []; editable = new Set(["till"]); held = new Set(); connected = async () => ["gmail", "slack"]; saves = 0;
  skills = {
    notes: { name: "notes", kind: "own", blocked: true, stamp: "one", text: "# Notes\nThe whole text" },
    passed: { name: "passed", kind: "library", blocked: false, stamp: "", text: "" },
  };
});
afterEach(() => identity.close());

describe("undoing what somebody took away", () => {
  const someoneElse = () => { actor = activePerson(identity.db, "other@x.test", "member").id; };

  it("is for its author while fresh, and later only for who gives apps", async () => {
    const service = make(), { change } = await service.apply(viewer(), app(true));
    later = OWN_UNDO_MS + 1000;
    expect(await refused(service.undo(viewer(), change!))).toEqual({ status: 403, code: "denied" });
    expect(till().connectorScopes?.apps).not.toHaveProperty("gmail");
    const giver = viewer("connectors.manage"), seen = await service.previewUndo(giver, change!);
    expect(seen).toMatchObject({ confirm: true, lines: [expect.stringContaining("gmail"), expect.stringMatching(/read and write/), expect.stringMatching(/every connected account/), expect.stringMatching(/connected since/)] });
    expect(await refused(service.undo(giver, change!))).toEqual({ status: 409, code: "confirm" });
    await service.undo(giver, change!, seen.mark);
    expect(till().connectorScopes).toBeUndefined();
  });

  it("is refused to another editor, and not to who gives apps", async () => {
    const service = make(), { change } = await service.apply(viewer(), app(true)), left = structuredClone(till());
    someoneElse();
    expect(await refused(service.undo(viewer(), change!))).toEqual({ status: 404, code: "missing" });
    expect(till()).toEqual(left);
    const giver = viewer("connectors.manage");
    await service.undo(giver, change!, (await service.previewUndo(giver, change!)).mark);
    expect(till().connectorScopes).toBeUndefined();
  });

  it("leaves another editor free to undo what somebody gave, which only takes away", async () => {
    const service = make();
    await service.apply(viewer(), app(true));
    const { change } = await yes(service, viewer(), app(false));
    someoneElse();
    await service.undo(viewer(), change!);
    expect(till().connectorScopes?.apps).not.toHaveProperty("gmail");
  });

  it("turns on a skill for somebody else only after they are shown its text, whatever they manage", async () => {
    skills.notes!.blocked = false;
    const service = make(), { change } = await service.apply(viewer("bots.manage"), skill(true));
    someoneElse();
    expect(await refused(service.undo(viewer("bots.manage", "connectors.manage"), change!))).toEqual({ status: 409, code: "confirm" });
    expect(skills.notes!.blocked).toBe(true);
    const who = viewer("bots.manage"), seen = await service.previewUndo(who, change!);
    expect(seen.shown).toEqual([skills.notes!.text]);
    await service.undo(who, change!, seen.mark);
    expect(skills.notes!.blocked).toBe(false);
  });
});

describe("an archived skill that is switched back on", () => {
  const stays = "It stays archived: restore it for the bot to use.";
  afterEach(() => forgetSkill("till", "notes"));

  it("is said to stay archived, also when an undo switches it on; one in use is not", async () => {
    const service = make();
    expect((await service.preview(viewer("bots.manage"), skill(false))).lines).not.toContain(stays);
    markArchived("till", "notes", { at: 1, workDays: 30 });
    expect((await service.preview(viewer("bots.manage"), skill(false))).lines).toContain(stays);
    skills.notes!.blocked = false;
    expect((await service.preview(viewer("bots.manage"), skill(true))).lines).not.toContain(stays);
    const { change } = await service.apply(viewer("bots.manage"), skill(true));
    expect((await service.previewUndo(viewer("bots.manage"), change!)).lines).toContain(stays);
  });
});

describe("what changes between looking and writing", () => {
  const meanwhile = (work: () => void) => { between = () => { between = () => {}; work(); }; };

  it("a skill whose text changed after the yes is shown again, and stays off", async () => {
    const service = make(), who = viewer("bots.manage"), { mark } = await service.preview(who, skill(false));
    meanwhile(() => { Object.assign(skills.notes!, { text: "# Other", stamp: "two" }); });
    expect(await refused(service.apply(who, skill(false), mark))).toEqual({ status: 409, code: "changed" });
    expect([skills.notes!.blocked, saves]).toEqual([true, 0]);
  });

  it("who may give apps when it is looked at, and not when it is written, does not give one back", async () => {
    const service = make(), { change } = await service.apply(viewer(), app(true)), left = structuredClone(till());
    later = OWN_UNDO_MS + 1000;
    meanwhile(() => { asNow = () => viewer(); });
    expect(await refused(service.undo(viewer("connectors.manage"), change!))).toEqual({ status: 403, code: "denied" });
    expect(till()).toEqual(left);
  });
});

describe("leaving an app out of a bot", () => {
  it("takes effect without a yes and leaves the others as they were", async () => {
    const service = make();
    expect(await service.preview(viewer(), app(true))).toMatchObject({ confirm: false, undoable: true });
    const { change } = await service.apply(viewer(), app(true));
    // The email the server gives by itself has no connection to be listed by, and stays too.
    expect(till().connectorScopes).toEqual({ apps: { slack: "write", email: "write" }, off: { gmail: { level: "write" } } });
    await service.undo(viewer(), change!);
    expect(till().connectorScopes).toBeUndefined();
  });

  it("does not give the bot an app its tool list leaves out", async () => {
    till().connectorTools = { gmail: { tools: "*" } };
    await make().apply(viewer(), app(true));
    expect(till().connectorScopes).toEqual({ apps: {}, off: { gmail: { level: "write" } } });
  });

  it("never turns on another app its tool list leaves out, blocking or unblocking", async () => {
    Object.assign(till(), { connectorScopes: { apps: { gmail: "read", slack: "write" } }, connectorTools: { gmail: { tools: "*" } } });
    const service = make();
    await service.apply(viewer(), app(true));
    expect([till().connectorScopes, Object.keys(till().connectorTools!)]).toEqual([{ apps: {}, off: { gmail: { level: "read" }, slack: { level: "write" } } }, ["gmail"]]);
    await yes(service, viewer(), app(false));
    expect([till().connectorScopes, Object.keys(till().connectorTools!)]).toEqual([{ apps: { gmail: "read" }, off: { slack: { level: "write" } } }, ["gmail"]]);
    Object.assign(till(), { connectorScopes: { apps: { gmail: "read", slack: "write" } } });
    const { change } = await service.apply(viewer(), app(true));
    await service.undo(viewer(), change!);
    expect([till().connectorScopes, Object.keys(till().connectorTools!)]).toEqual([{ apps: { gmail: "read" }, off: { slack: { level: "write" } } }, ["gmail"]]);
  });

  it("gives back the level, the accounts and the tools it had, after a yes that says so", async () => {
    till().connectorScopes = { apps: { gmail: "read", slack: "write" }, accounts: { gmail: ["ca_1"], slack: ["ca_2"] } };
    till().connectorTools = { gmail: { tools: ["GMAIL_FETCH"] }, slack: { tools: "*" } };
    const before = structuredClone(till()), service = make();
    await service.apply(viewer(), app(true));
    expect(till().connectorScopes).toEqual({ apps: { slack: "write" }, accounts: { slack: ["ca_2"] }, off: { gmail: { level: "read", accounts: ["ca_1"] } } });
    expect(till().connectorTools).toEqual(before.connectorTools);
    expect(await refused(service.apply(viewer(), app(false)))).toEqual({ status: 409, code: "confirm" });
    const seen = await service.preview(viewer(), app(false));
    expect(seen.lines.join("\n")).toMatch(/only read/);
    expect(seen.lines.join("\n")).toMatch(/1 account/);
    await service.apply(viewer(), app(false), seen.mark);
    expect(till()).toEqual(before);
  });

  it("gives only reading, in no account until someone picks them, and says so, when nothing is known of before", async () => {
    till().connectorScopes = { apps: {} };
    till().connectorTools = { slack: { tools: "*" } };
    const seen = await make().preview(viewer(), app(false));
    expect(seen.lines.join("\n")).toMatch(/only read/);
    expect(seen.lines.join("\n")).toMatch(/none of its accounts until someone picks/);
    expect(seen.lines.join("\n")).not.toMatch(/every connected account/);
    await yes(make(), viewer(), app(false));
    expect(till()).toMatchObject({ connectorScopes: { apps: { gmail: "read" }, accounts: { gmail: [] } }, connectorTools: { slack: { tools: "*" }, gmail: { tools: "*" } } });
  });

  it("asks for no account where there is none of the company's to pick, nor in an app it had in all of them", async () => {
    connected = async () => ["gmail", "calendar"];
    till().connectorScopes = { apps: {}, off: { gmail: { level: "write" } } };
    for (const name of ["calendar", "email", "gmail"]) {
      expect((await make().preview(viewer(), app(false, name))).lines.join("\n"), name).toMatch(/every connected account/);
      await yes(make(), viewer(), app(false, name));
    }
    expect(till().connectorScopes).toEqual({ apps: { calendar: "read", email: "read", gmail: "write" } });
  });

  it("changes nothing when repeated", async () => {
    const service = make();
    await service.apply(viewer(), app(true));
    expect(await service.apply(viewer(), app(true))).toEqual({ change: null, undoable: false });
    expect(saves).toBe(1);
  });

  it("is undone only while nobody changed it since", async () => {
    const service = make(), { change } = await service.apply(viewer(), app(true));
    till().connectorScopes = { apps: { slack: "read" } };
    expect(await refused(service.undo(viewer(), change!))).toEqual({ status: 409, code: "stale" });
    expect(till().connectorScopes).toEqual({ apps: { slack: "read" } });
  });

  it("is refused to who may not edit the bot, and tells nothing of a bot that is not seen", async () => {
    editable.clear();
    for (const blocked of [true, false]) expect(await refused(make().preview(viewer("bots.manage"), app(blocked)))).toEqual({ status: 403, code: "denied" });
    unseen.add("till");
    for (const bot of ["till", "nobody"]) expect(await refused(make().preview(viewer(), app(true, "gmail", bot)))).toEqual({ status: 404, code: "missing" });
    expect(saves).toBe(0);
  });

  it("knows only the apps that reach the bot, and stops when they can't be read", async () => {
    held.add("gmail");
    for (const name of ["gmail", "nothing"]) expect(await refused(make().preview(viewer(), app(true, name)))).toEqual({ status: 404, code: "missing" });
    connected = async () => { throw new Error("down"); };
    expect(await refused(make().preview(viewer(), app(true, "slack")))).toEqual({ status: 502, code: "unreachable" });
  });

  it("does not turn every app on to unblock one", async () => {
    till().composio = false;
    expect(await refused(make().preview(viewer(), app(false)))).toEqual({ status: 409, code: "apps-off" });
    expect(await make().apply(viewer(), app(true))).toEqual({ change: null, undoable: false });
  });
});

describe("leaving a skill out of a bot", () => {
  const boss = () => viewer("bots.manage");

  it("shows the whole text before it is on, and the yes is to that text", async () => {
    const service = make(), seen = await service.preview(boss(), skill(false));
    expect(seen).toMatchObject({ confirm: true, shown: [skills.notes!.text] });
    expect(await refused(service.apply(boss(), skill(false)))).toEqual({ status: 409, code: "confirm" });
    skills.notes!.text = "# Notes\nAnother text";
    expect(await refused(service.apply(boss(), skill(false), seen.mark))).toEqual({ status: 409, code: "changed" });
    await yes(service, boss(), skill(false));
    expect(skills.notes!.blocked).toBe(false);
  });

  it("is not turned on when its text can't be read", async () => {
    skills.notes!.text = "";
    expect(await refused(make().preview(boss(), skill(false)))).toEqual({ status: 409, code: "unread" });
  });

  it("blocks without a yes, and undoing never turns on a text that changed since", async () => {
    skills.notes!.blocked = false;
    const service = make(), first = await service.apply(boss(), skill(true));
    await service.undo(boss(), first.change!);
    expect(skills.notes!.blocked).toBe(false);
    const second = await service.apply(boss(), skill(true));
    skills.notes!.stamp = "two";
    expect(await refused(service.undo(boss(), second.change!))).toEqual({ status: 409, code: "stale" });
    expect(skills.notes!.blocked).toBe(true);
  });

  it("leaves one the group passes on out of this bot, and takes it back after a yes without a text", async () => {
    const service = make();
    await service.apply(boss(), skill(true, "passed"));
    expect(skills.passed!.blocked).toBe(true);
    expect(await service.preview(boss(), skill(false, "passed"))).toMatchObject({ confirm: true, shown: [] });
  });

  it("is the owner's and who manages the bot's, not who only edits it", async () => {
    expect(await refused(make().preview(viewer(), skill(true, "passed")))).toEqual({ status: 403, code: "denied" });
    till().createdBy = personKeyOf(bossId);
    expect(await make().preview(viewer(), skill(true, "passed"))).toMatchObject({ confirm: false });
    expect(await refused(make().preview(viewer(), skill(true, "nothing")))).toEqual({ status: 404, code: "missing" });
    unseen.add("till");
    expect(await refused(make().preview(boss(), skill(true, "passed")))).toEqual({ status: 404, code: "missing" });
  });

  it("changes nothing when repeated", async () => {
    expect(await make().apply(boss(), skill(true))).toEqual({ change: null, undoable: false });
    expect(saves).toBe(0);
  });
});

it("keeps neither the text of a skill nor the accounts in what was done", async () => {
  till().connectorScopes = { apps: { gmail: "read" }, accounts: { gmail: ["ca_1"] } };
  await make().apply(viewer(), app(true));
  await yes(make(), viewer("bots.manage"), skill(false));
  const rows = identity.db.prepare("SELECT operations, undo FROM org_changes").all() as { operations: string; undo: string }[];
  expect(rows).toHaveLength(2);
  expect(JSON.stringify(rows)).not.toContain("whole text");
  expect(rows.map((row) => row.operations).join()).not.toContain("ca_1");
});

it("a bot leaves out an app and a skill at once, and waits for the yes to take them back", async () => {
  const service = make(), who = viewer("connectors.manage", "bots.manage"), byBot = { via: "bot", botId: "helper" } as const;
  skills.notes!.blocked = false;
  for (const asked of [app, skill]) {
    expect(await service.apply(who, asked(true), undefined, byBot)).toEqual({ change: expect.any(String), undoable: true });
    expect(await refused(service.apply(who, asked(false), undefined, byBot))).toEqual({ status: 409, code: "confirm" });
  }
});

describe("giving an app back through a bot", () => {
  it("is refused in the preview by the floor of the bot, which the screen keeps asking as it saves", async () => {
    const who = viewer("connectors.manage"), service = make();
    await service.apply(who, app(true));
    opens = false;
    expect(await refused(service.preview(who, app(false), "bot"))).toEqual({ status: 403, code: "denied" });
    expect(askedToOpen.at(-1)).toHaveProperty("connectorScopes");
    askedToOpen = [];
    expect(await service.preview(who, app(false))).toMatchObject({ confirm: true });
    await service.preview(who, app(true), "bot");
    expect(askedToOpen).toEqual([]);
  });
});

describe("a change by a bot whose owner is not who asks", () => {
  it("asks the owner of a skill change too, and lets one who may", async () => {
    const who = viewer("connectors.manage", "bots.manage"), owner = viewer("connectors.manage", "bots.manage");
    expect(await make().apply(who, skill(true, "passed"), undefined, { via: "bot", botId: "main", owner })).toMatchObject({ change: expect.any(String) });
    expect(skills.passed!.blocked).toBe(true);
  });
});

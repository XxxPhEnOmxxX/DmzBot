import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { BotAccess } from "../../shared/bot-access.ts";
import { temporaryIdentity, activePerson } from "../identity/test-fixtures.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createStudioOperations, StudioRefusal } from "./apply.ts";
import { audienceFamily } from "./audience-operations.ts";
import { createChanges } from "./changes.ts";
import { serverLine } from "../server-lines.ts";
import { createStudioRequests } from "./requests.ts";
import type { StudioViewer } from "./structure.ts";

const [ANA, BIA, CAIO] = ["ana", "bia", "caio"].map((id) => personKeyOf(id)) as [string, string, string];

const NAMES: Record<string, string> = { [ANA]: "Ana", [BIA]: "Bia", [CAIO]: "Caio" };

type Bot = { id: string; name: string; access: BotAccess; defaultBot?: { person?: string } };

let identity: ReturnType<typeof temporaryIdentity>, bossId: string, bots: Bot[], unseen: Set<string>;
let emails: Record<string, string>, grouped: Set<string>, responsibles: Set<string>, managers: Set<string>, written: number;

beforeEach(async () => {
  identity = temporaryIdentity();
  bossId = activePerson(identity.db, "boss@example.com", "admin").id;
  unseen = new Set();
  emails = { [ANA]: "ana@acme.com" };
  grouped = new Set();
  responsibles = new Set();
  managers = new Set();
  written = 0;
  bots = [
    { id: "b-fig", name: "Fig", access: { everyone: "none", people: { [ANA]: "chat", [BIA]: "edit", [CAIO]: "chat" } } },
    { id: "b-open", name: "Open", access: { everyone: "chat", people: { [ANA]: "chat" } } },
    { id: "b-own", name: "Own", access: { everyone: "none", people: {} }, defaultBot: { person: ANA } },
  ];
});
afterEach(() => identity.close());

const viewer = (...permissions: string[]): StudioViewer => ({
  person: personKeyOf(bossId),
  auth: { kind: "session", via: "cookie", session: { id: "s", userId: bossId }, principal: { permissions: new Set(permissions) } } as unknown as RequestAuth,
  visible: { bot: (id: string) => !unseen.has(id), level: () => "edit" } as unknown as StudioViewer["visible"],
});
const keeper = () => viewer("bots.manage");
const studio = () => createStudioOperations({
  families: [audienceFamily({
    bot: (id) => (bots.find((one) => one.id === id) ?? null) as never, personName: (key) => NAMES[key] ?? null, isActive: () => true,
    email: (key) => emails[key], manages: (key) => managers.has(key),
    group: (_bot, key) => (responsibles.has(key) ? { level: "edit", name: "Sales", responds: true } : grouped.has(key) ? { level: "chat", name: "Sales" } : null),
    write: (_viewer, id, access) => { written += 1; bots.find((one) => one.id === id)!.access = access; },
  })],
  asNow: (who) => who, changes: createChanges(identity.db), version: () => 1, personId: () => bossId,
  nodeName: (_who, node) => node,
});
const audience = (bot: string, ...people: [string, string][]) => [{ op: "set_bot_audience", bot, people: people.map(([id, level]) => ({ id, level })) }];
const accessOf = (id: string) => bots.find((one) => one.id === id)!.access;
const refused = async (work: Promise<unknown>) => {
  try { await work; } catch (error) { if (error instanceof StudioRefusal) return { status: error.status, code: error.code }; throw error; }
  throw new Error("it was not refused");
};

describe("who uses a bot, asked to a bot", () => {
  it("takes one person away at once, and keeps what undoes it", async () => {
    const applied = await studio().apply(keeper(), audience("b-fig", [ANA, "none"]), undefined, { via: "bot" });
    expect(accessOf("b-fig")).toEqual({ everyone: "none", people: { [BIA]: "edit", [CAIO]: "chat" } });
    expect(applied.undoable).toBe(true);
  });

  it("waits for a yes when it reaches more than one person", async () => {
    expect(await refused(studio().apply(keeper(), audience("b-fig", [ANA, "none"], [BIA, "chat"]), undefined, { via: "bot" }))).toMatchObject({ code: "confirm" });
    expect(accessOf("b-fig").people[ANA]).toBe("chat");
  });

  it("refuses the whole call when anyone would end with more than they had", async () => {
    for (const more of [["dan", "view"], [CAIO, "edit"]] as [string, string][]) {
      expect(await refused(studio().apply(keeper(), audience("b-fig", [ANA, "none"], more), undefined, { via: "bot" }))).toMatchObject({ status: 409 });
    }
    expect(accessOf("b-fig")).toEqual({ everyone: "none", people: { [ANA]: "chat", [BIA]: "edit", [CAIO]: "chat" } });
  });

  it("is only for who manages bots, on a bot they see, and never on a person's own", async () => {
    expect(await refused(studio().apply(viewer("connectors.manage"), audience("b-fig", [ANA, "none"]), undefined, { via: "bot" }))).toMatchObject({ status: 403 });
    unseen.add("b-fig");
    expect(await refused(studio().apply(keeper(), audience("b-fig", [ANA, "none"]), undefined, { via: "bot" }))).toMatchObject({ status: 404 });
    expect(await refused(studio().apply(keeper(), audience("b-own", [ANA, "none"]), undefined, { via: "bot" }))).toMatchObject({ status: 409 });
  });

  it("is given back by a person on the screen, and not by a bot", async () => {
    const operations = studio(), { change } = await operations.apply(keeper(), audience("b-fig", [ANA, "none"]), undefined, { via: "bot" });
    expect(await refused(operations.undo(keeper(), change!, undefined, { via: "bot" }))).toMatchObject({ status: 409 });
    const preview = await operations.previewUndo(keeper(), change!);
    await operations.undo(keeper(), change!, preview.mark);
    expect(accessOf("b-fig").people[ANA]).toBe("chat");
  });
});

describe("what is left after taking from someone", () => {
  const taking = (bot: string, ...people: [string, string][]) => studio().apply(keeper(), audience(bot, ...people), undefined, { via: "bot" });
  const wordsOf = async (work: Promise<unknown>) => {
    try { await work; } catch (error) { if (error instanceof StudioRefusal) return { status: error.status, words: serverLine(undefined, error.line, error.params) }; throw error; }
    throw new Error("it was not refused");
  };
  const set = (id: string, access: BotAccess) => { bots.find((one) => one.id === id)!.access = access; };
  const kept = (because: string) => `Ana would still have access to Fig: ${because}. Change that on the bot's page in the Studio. Nothing was changed.`;

  it("says who stops using it when nothing is left", async () => {
    const lines = async (...people: [string, string][]) => (await studio().preview(keeper(), audience("b-fig", ...people), "bot", {})).lines;
    expect(await lines([ANA, "none"])).toEqual(["Ana stops using Fig."]);
    expect(await lines([BIA, "chat"])).toEqual(["Bia now has less access to Fig."]);
  });

  it("refuses, writing nothing, where the bot is open to everyone, with or without an entry", async () => {
    set("b-fig", { everyone: "chat", people: { [ANA]: "edit" } });
    for (const id of ["none", "view"]) expect(await wordsOf(taking("b-fig", [ANA, id]))).toEqual({ status: 409, words: kept("the bot is open to everyone") });
    set("b-fig", { everyone: "chat", people: {} });
    expect(await wordsOf(taking("b-fig", [ANA, "none"]))).toEqual({ status: 409, words: kept("the bot is open to everyone") });
    expect(written).toBe(0);
  });

  it("names the domain, the group or the role that keeps them", async () => {
    set("b-fig", { everyone: "none", people: { "@acme.com": "chat", [ANA]: "chat" } });
    expect((await wordsOf(taking("b-fig", [ANA, "none"]))).words).toBe(kept("it applies to everyone at acme.com"));
    set("b-fig", { everyone: "none", people: { [ANA]: "chat" } });
    grouped.add(ANA);
    expect((await wordsOf(taking("b-fig", [ANA, "none"]))).words).toBe(kept("it comes from the group Sales"));
    expect(written).toBe(0);
  });

  const configures = (because: string) => `Ana would still be able to configure Fig: ${because}. To take away only the conversation, change that on the bot's page in the Studio. Nothing was changed.`;

  it("says they would still configure it where only a role over the bot is left", async () => {
    set("b-fig", { everyone: "none", people: { [ANA]: "chat" } });
    managers.add(ANA);
    expect((await wordsOf(taking("b-fig", [ANA, "none"]))).words).toBe(configures("Ana manages the bots"));
    managers.clear();
    responsibles.add(ANA);
    expect((await wordsOf(taking("b-fig", [ANA, "none"]))).words).toBe(configures("Ana is responsible for the group Sales"));
    expect(written).toBe(0);
  });

  it("keeps saying they would have access where something else still lets them talk to it", async () => {
    managers.add(ANA);
    for (const access of [{ everyone: "chat", people: {} }, { everyone: "none", people: { "@acme.com": "chat", [ANA]: "chat" } }] as BotAccess[]) {
      set("b-fig", access);
      expect((await wordsOf(taking("b-fig", [ANA, "none"]))).words).toBe(kept("Ana manages the bots"));
    }
    set("b-fig", { everyone: "none", people: { [ANA]: "chat" } });
    grouped.add(ANA);
    expect((await wordsOf(taking("b-fig", [ANA, "none"]))).words).toBe(kept("Ana manages the bots"));
    expect(written).toBe(0);
  });

  it("refuses all when one of several would still have it", async () => {
    managers.add(BIA);
    expect((await wordsOf(taking("b-fig", [ANA, "none"], [BIA, "none"]))).words).toContain("Bia would still be able to configure");
    expect(written).toBe(0);
  });

  it("takes a person out together with what else reaches them", async () => {
    set("b-fig", { everyone: "none", people: { "@acme.com": "chat", [ANA]: "chat" } });
    const preview = await studio().preview(keeper(), audience("b-fig", [ANA, "none"], ["@acme.com", "none"]), "bot", {});
    expect(preview.lines).toEqual(["acme.com no longer gives access to Fig.", "Ana stops using Fig."]);
  });

  it("is already so for who is at what was asked by what they really have, and writes nothing", async () => {
    set("b-fig", { everyone: "chat", people: { [ANA]: "view" } });
    for (const who of [ANA, CAIO]) await taking("b-fig", [who, "chat"]);
    set("b-fig", { everyone: "none", people: {} });
    await taking("b-fig", [ANA, "none"]);
    expect(written).toBe(0);
  });
});

describe("asked in a conversation others read", () => {
  const requests = (readerEdits: boolean) => {
    const me = personKeyOf(bossId), reader = "p_reader";
    const viewerOf = (key: string) => ({ ...keeper(), person: key, visible: { bot: () => true, level: () => (key === me || readerEdits ? "edit" : "chat"), thread: () => true } as unknown as StudioViewer["visible"] });
    const nodes = bots.map((one) => ({ id: `bot:${one.id}`, kind: "bot", name: one.name, can: [] }));
    const cards: unknown[] = [];
    const asked = createStudioRequests({
      history: {} as never, changes: createChanges(identity.db), operations: studio(), viewer: viewerOf,
      read: async () => ({ version: "v", root: "company", nodes, places: [], items: [], links: [], unavailable: [] }) as never,
      readersOf: () => [me, reader], unitsAbove: () => [], ownerOf: () => me,
      store: { messagesFor: () => [], appendMessage: (_thread: string, message: object) => { cards.push(message); return { ...message, id: "m" } as never; }, patchMessage: () => null as never },
    });
    return () => asked.submit({ botId: "main", threadId: "t", person: me, owner: me, origin: "own", readOutside: false }, { reason: "Sair", operations: audience("b-fig", [ANA, "none"]) });
  };

  it("is not done where a reader may not read who the bot is shared with", async () => {
    await expect(requests(false)()).rejects.toMatchObject({ code: "elsewhere" });
    expect(accessOf("b-fig").people[ANA]).toBe("chat");
  });

  it("says nothing of who has access where a reader may not read it, a refusal included", async () => {
    bots[0]!.access = { everyone: "chat", people: {} };
    await expect(requests(false)()).rejects.toMatchObject({ code: "elsewhere" });
  });

  it("is done where every reader may", async () => {
    await requests(true)();
    expect(accessOf("b-fig").people[ANA]).toBeUndefined();
  });
});

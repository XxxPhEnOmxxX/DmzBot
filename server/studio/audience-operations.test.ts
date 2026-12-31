import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { BotAccess } from "../../shared/bot-access.ts";
import { temporaryIdentity, activePerson } from "../identity/test-fixtures.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import "../server-line-packs.ts";
import { createStudioOperations, StudioRefusal } from "./apply.ts";
import { audienceFamily } from "./audience-operations.ts";
import { createChanges } from "./changes.ts";
import { createStudioRequests } from "./requests.ts";
import type { StudioViewer } from "./structure.ts";

const [ANA, BIA, CAIO] = ["ana", "bia", "caio"].map((id) => personKeyOf(id)) as [string, string, string];

type Bot = { id: string; name: string; access: BotAccess; defaultBot?: { person?: string } };

let identity: ReturnType<typeof temporaryIdentity>, bossId: string, bots: Bot[], unseen: Set<string>;

beforeEach(async () => {
  identity = temporaryIdentity();
  bossId = activePerson(identity.db, "boss@example.com", "admin").id;
  unseen = new Set();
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
    bot: (id) => (bots.find((one) => one.id === id) ?? null) as never, personName: (key) => key, isActive: () => true,
    write: (_viewer, id, access) => { bots.find((one) => one.id === id)!.access = access; },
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
      expect(await refused(studio().apply(keeper(), audience("b-fig", [ANA, "none"], more), undefined, { via: "bot" }))).toMatchObject({ status: 403 });
    }
    expect(accessOf("b-fig")).toEqual({ everyone: "none", people: { [ANA]: "chat", [BIA]: "edit", [CAIO]: "chat" } });
  });

  it("gives nobody anything by taking a person out of a bot open to all", async () => {
    await studio().apply(keeper(), audience("b-open", [ANA, "none"]), undefined, { via: "bot" });
    expect(accessOf("b-open")).toEqual({ everyone: "chat", people: {} });
  });

  it("is only for who manages bots, on a bot they see, and never on a person's own", async () => {
    expect(await refused(studio().apply(viewer("connectors.manage"), audience("b-fig", [ANA, "none"]), undefined, { via: "bot" }))).toMatchObject({ status: 403 });
    unseen.add("b-fig");
    expect(await refused(studio().apply(keeper(), audience("b-fig", [ANA, "none"]), undefined, { via: "bot" }))).toMatchObject({ status: 404 });
    expect(await refused(studio().apply(keeper(), audience("b-own", [ANA, "none"]), undefined, { via: "bot" }))).toMatchObject({ status: 409 });
  });

  it("is given back by a person on the screen, and not by a bot", async () => {
    const operations = studio(), { change } = await operations.apply(keeper(), audience("b-fig", [ANA, "none"]), undefined, { via: "bot" });
    expect(await refused(operations.undo(keeper(), change!, undefined, { via: "bot" }))).toMatchObject({ status: 403 });
    const preview = await operations.previewUndo(keeper(), change!);
    await operations.undo(keeper(), change!, preview.mark);
    expect(accessOf("b-fig").people[ANA]).toBe("chat");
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

  it("is done where every reader may", async () => {
    await requests(true)();
    expect(accessOf("b-fig").people[ANA]).toBeUndefined();
  });
});

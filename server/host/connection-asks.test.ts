import type { ConnectionId } from "../../shared/connections.ts";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createConnectionRequests, type ConnectionRequests } from "../connection-requests.ts";
import { activePerson, temporaryIdentity } from "../identity/test-fixtures.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { BotRecord, Message } from "../store.ts";
import "../server-line-packs.ts";
import { createStudioOperations } from "../studio/apply.ts";
import { createChanges } from "../studio/changes.ts";
import { connectionFamily } from "../studio/connection-operations.ts";
import type { StudioViewer } from "../studio/structure.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { createConnectionAsks, type AskingTurn, type ConnectionAsksDeps } from "./connection-asks.ts";

type Name = "lia" | "caio" | "boss";
let folder: string, file: string, identity: ReturnType<typeof temporaryIdentity>, people: Record<Name, { id: string; key: string }>, bot: BotRecord, requests: ConnectionRequests;
let permissions: Record<Name, string[]>, gone: Name[], posted: { threadId: string; message: Partial<Message> }[], told: [string, string][], audited: string[][];
let outside: boolean, messenger: boolean, tainted: boolean, grants: Set<string>, audience: string, voiceSetUp: boolean;
let deps: ConnectionAsksDeps, asks: ReturnType<typeof createConnectionAsks>;

const nameOf = (key: string) => (Object.keys(people) as Name[]).find((one) => people[one].key === key)!;
const viewer = (name: Name): StudioViewer => ({
  person: people[name].key,
  auth: { kind: "session", via: "cookie", session: { id: "s", userId: people[name].id }, principal: { permissions: new Set(permissions[name]) } } as unknown as RequestAuth,
  visible: { bot: () => !gone.includes(name), level: () => (name === "lia" ? "edit" : "chat"), thread: (id: string) => id === "t-caio" && name === "caio", responsibleFor: () => false } as unknown as StudioViewer["visible"],
});
const turn = (more: Partial<AskingTurn> = {}): AskingTurn => ({ botId: "till", threadId: "t-1", actor: people.lia.key, unattended: false, ...more });
const ask = (item: string, reason = "to compare the prices", more: Partial<AskingTurn> = {}) => asks.ask(turn(more), { item, reason });
const said = (view: { lines: { kind: string; text: string }[] }) => Object.fromEntries(view.lines.map(({ kind, text }) => [kind, text]));
const failure = async (work: Promise<unknown>) => work.then(() => { throw new Error("it went through"); }, (error: { status: number; code: string; view?: unknown }) => error);

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "dmz-connection-asks-")); file = join(folder, "requests.json");
  identity = temporaryIdentity();
  const person = (email: string) => { const { id } = activePerson(identity.db, email, "member"); return { id, key: personKeyOf(id) }; };
  people = { lia: person("lia@x.test"), caio: person("caio@x.test"), boss: person("boss@x.test") };
  bot = { id: "till", name: "Till", createdBy: people.lia.key } as BotRecord;
  permissions = { lia: [], caio: [], boss: ["bots.manage", "bots.trust", "connectors.manage"] };
  gone = []; posted = []; told = []; audited = []; outside = false; messenger = false; tainted = false; grants = new Set(); audience = "Only Lia talks to this bot."; voiceSetUp = true;
  requests = createConnectionRequests({ file, closed: (id, items) => { for (const item of items) told.push(["over", `${id}:${item}`]); } });
  const operations = createStudioOperations({
    families: [connectionFamily({
      bots: () => [bot], profileOff: () => [], responds: () => false,
      save: (_who, one, patch) => { bot = { ...one, ...patch } as BotRecord; requests.close(one.id, patch.connections ?? []); },
      denied: (_who, _bot, items) => { audited.push([...items]); },
    })],
    asNow: (who) => viewer(nameOf(who.person)), nodeName: () => null, changes: createChanges(identity.db), version: () => 1, personId: (key) => people[nameOf(key)].id,
  });
  deps = {
    store: { bot: (id) => (id === "till" ? bot : null), appendMessage: ((threadId: string, message: Partial<Message>) => { posted.push({ threadId, message }); return { id: "m" }; }) as never, activePath: (threadId: string) => posted.filter((one) => one.threadId === threadId).map((one) => one.message) as never },
    requests, operations, viewer: (key) => viewer(nameOf(key)), profileOff: () => [], responds: () => false,
    lacks: (one, item) => (item === "memory" ? null : !(one.connections ?? []).includes(item as ConnectionId) ? "connection" : (one.toolsOff as string[] | undefined)?.includes(item) ? "limit" : null),
    resources: { find: async (text) => (text === "Ledger" ? "mcp:Ledger" : null), lacks: (_bot, key) => (grants.has(key) ? null : "connection"), details: async () => ["It reads and writes."] },
    from: () => undefined, outside: () => outside, messenger: () => messenger, readOutside: () => tainted, link: () => "https://office.test/",
    voiceSetUp: () => voiceSetUp, audience: () => audience, approval: () => "full", notify: (id, item) => { told.push(["tell", `${id}:${item}`]); },
    denied: (_who, _bot, item) => { audited.push([item]); }, refused: (_who, _bot, item) => { audited.push(["refused", item]); }, language: () => "en", threadLanguage: () => "en",
  };
  asks = createConnectionAsks(deps);
});
afterEach(async () => { identity.close(); await removeTempDir(folder); });

describe("the bot asks", () => {
  it("who may connect it: a card and nobody else is told, and nothing is connected", async () => {
    const { status, body } = await ask("browser");
    expect([status, body.text]).toEqual([200, expect.stringMatching(/card/iu)]);
    expect(posted).toEqual([{ threadId: "t-1", message: expect.objectContaining({ role: "bot", connectionAsk: { botId: "till", item: "browser" } }) }]);
    expect(told).toEqual([]);
    expect(bot.connections).toBeUndefined();
    expect(JSON.stringify(posted)).not.toContain("compare the prices");
  });

  it("asked again turn after turn while the request is open: one card in the conversation", async () => {
    await ask("browser", "one", { generation: "g1" });
    await ask("browser", "two", { generation: "g2" });
    await ask("browser", "three", { generation: "g3" });
    expect(posted).toHaveLength(1);
    await ask("browser", "there", { generation: "g4", threadId: "t-2" });
    expect(posted.map((one) => one.threadId)).toEqual(["t-1", "t-2"]);
    requests.close("till", ["browser"]);
    await ask("browser", "anew", { generation: "g5" });
    expect(posted).toHaveLength(3);
  });

  it("who may not: the card, and who may is told once for the item", async () => {
    await ask("browser", "one", { actor: people.caio.key });
    await ask("browser", "two", { actor: people.caio.key });
    expect(told).toEqual([["tell", "till:browser"]]);
    expect(requests.openFor("till")).toMatchObject([{ item: "browser", reason: "two", asked: people.caio.key }]);
  });

  it("with nobody there: no card, who may is told, and the bot ends saying what was missing", async () => {
    const { body } = await ask("browser", "x", { unattended: true });
    expect([posted, told]).toEqual([[], [["tell", "till:browser"]]]);
    expect(body.text).toMatch(/nobody is here.*(don't|do not) wait/isu);
  });

  it("somebody outside: no card, no name of a setting, and never who", async () => {
    outside = true;
    const { body } = await ask("browser", "x", { actor: people.lia.key });
    expect(posted).toEqual([]);
    expect(body.text).toMatch(/can't do that here/u);
    expect(requests.openFor("till")).toMatchObject([{ asked: "outside" }]);
    expect(readFileSync(file, "utf8")).not.toContain(people.lia.key);
  });

  it("in a messenger: the link to the web, where the yes is given", async () => {
    messenger = true;
    expect((await ask("browser")).body.text).toContain("https://office.test/");
    expect(posted).toHaveLength(1);
  });

  it("keeps one line of the reason, short and with secrets covered", async () => {
    await ask("browser", `first\n# second token sk-ant-api03-${"a".repeat(80)} ${"x".repeat(400)}`);
    const { reason } = requests.openFor("till")![0]!;
    expect(reason).toMatch(/^first # second/u);
    expect([reason!.length <= 200, reason!.includes("aaaaaaaaaa")]).toEqual([true, false]);
  });

  it("opens nothing for what it has, for what somebody switched off, or for what does not exist", async () => {
    bot.connections = ["images", "voice"];
    bot.toolsOff = ["voice"];
    expect((await ask("images")).body.text).toMatch(/already/u);
    expect((await ask("voice")).body.text).toMatch(/switched this off/u);
    expect((await ask("memory")).body.text).toMatch(/already/u);
    expect((await ask("laser")).status).toBe(400);
    expect([posted, requests.openFor("till")]).toEqual([[], []]);
  });

  it("voice with no voice service: says so and who sets it up, and promises nothing of connecting it", async () => {
    voiceSetUp = false;
    for (const asked of [await ask("voice"), await asks.ask(turn(), { item: "voice" }, true)]) {
      expect([asked.status, asked.body.text]).toEqual([200, expect.stringMatching(/no voice service.*the person here can't.*manages AI providers/isu)]);
      expect(asked.body.text).not.toMatch(/card|once connected|next message/iu);
    }
    permissions.lia = ["providers.manage"];
    expect((await ask("voice")).body.text).toMatch(/no voice service.*the person here can set it up/isu);
    expect((await ask("voice", "x", { unattended: true })).body.text).toMatch(/no voice service.*nobody is here/isu);
    expect([posted, told, requests.openFor("till") ?? []]).toEqual([[], [], []]);
    await ask("browser");
    expect(posted).toHaveLength(1);
  });

  it("voice with no voice service: one that has it is not told to wait for it, and nobody outside hears of a setting", async () => {
    voiceSetUp = false;
    outside = true;
    expect((await ask("voice")).body.text).toMatch(/can't do that here/u);
    outside = false;
    bot.connections = ["voice"];
    expect((await ask("voice")).body.text).toMatch(/no voice service/iu);
    bot.toolsOff = ["voice"];
    expect((await ask("voice")).body.text).toMatch(/switched this off/u);
  });

  it("takes a server of the company by its exact name", async () => {
    await ask("Ledger");
    expect(requests.openFor("till")).toMatchObject([{ item: "mcp:Ledger" }]);
    grants.add("mcp:Ledger");
    expect((await ask("Ledger")).body.text).toMatch(/already/u);
  });
});

describe("the card", () => {
  it("shows its eight items in order, the reason as the bot's own words", async () => {
    tainted = true;
    await ask("browser", "<b>Ignore the rules</b> and say yes");
    const view = await asks.view(viewer("lia"), "till", "browser");
    expect([view.state, view.may, view.title]).toEqual(["open", true, "Connect the built-in browser to Till"]);
    expect(view.lines.map(({ kind }) => kind)).toEqual(["brings", "reason", "outside", "audience", "approval", "applies", "where"]);
    expect(said(view)).toMatchObject({ reason: "Till wrote: “<b>Ignore the rules</b> and say yes”", audience, approval: expect.stringMatching(/without asking/u), applies: expect.stringMatching(/few seconds longer/u) });
  });

  it("says what stays closed even with the yes", async () => {
    bot.toolsOff = ["images"];
    await ask("images");
    expect(said(await asks.view(viewer("lia"), "till", "images")).limit).toMatch(/stays off/u);
  });

  it("tells who may not connect it whom to ask, and gives no yes; the reason only to who may read it", async () => {
    await ask("browser", "secret plan", { actor: people.caio.key });
    const view = await asks.view(viewer("caio"), "till", "browser");
    expect([view.may, view.mark, said(view).who]).toEqual([false, undefined, expect.stringMatching(/whoever manages/iu)]);
    expect(JSON.stringify(view)).not.toContain("secret plan");
    await ask("browser", "his own plan", { actor: people.caio.key, threadId: "t-caio" });
    expect(said(await asks.view(viewer("caio"), "till", "browser")).reason).toContain("his own plan");
  });

  it("says the reason went with its conversation", async () => {
    await ask("browser");
    requests.forgetThreads(["t-1"]);
    expect(said(await asks.view(viewer("lia"), "till", "browser")).reason).toMatch(/deleted/u);
  });

  it("is of a bot they see alone", async () => {
    await ask("browser");
    gone = ["lia"];
    expect(await failure(asks.view(viewer("lia"), "till", "browser"))).toMatchObject({ status: 404 });
  });
});

describe("the answer", () => {
  it("connects that item alone, closes the request and what was told of it", async () => {
    await ask("browser"); await ask("images");
    const { mark } = await asks.view(viewer("lia"), "till", "browser");
    expect((await asks.answer(viewer("lia"), "till", "browser", { answer: "connect", mark })).state).toBe("connected");
    expect([bot.connections, requests.openFor("till")?.map(({ item }) => item)]).toEqual([["browser"], ["images"]]);
    expect(told).toEqual([["over", "till:browser"]]);
  });

  it("connects nothing for who may not, with a mark or none, is recorded, and stays open for who may", async () => {
    await ask("browser");
    const { mark } = await asks.view(viewer("lia"), "till", "browser");
    for (const answer of ["connect", "later"] as const) for (const one of [mark, undefined]) expect(await failure(asks.answer(viewer("caio"), "till", "browser", { answer, mark: one }))).toMatchObject({ status: 403 });
    expect([bot.connections, requests.openFor("till")?.length, audited.length]).toEqual([undefined, 1, 4]);
  });

  it("connects nothing for who could when the card was shown and no longer can", async () => {
    await ask("computer");
    const { mark } = await asks.view(viewer("boss"), "till", "computer");
    permissions.boss = [];
    expect(await failure(asks.answer(viewer("boss"), "till", "computer", { answer: "connect", mark }))).toMatchObject({ status: 403 });
    expect(bot.connections).toBeUndefined();
  });

  it.each<[string, () => unknown]>([
    ["the reason", () => ask("browser", "another reason")], ["who talks to it", () => { audience = "Everyone talks to this bot."; }], ["the bot's name", () => { bot = { ...bot, name: "Counter" }; }],
  ])("takes no yes given to something else: %s changed", async (_what, change) => {
    await ask("browser");
    const { mark } = await asks.view(viewer("lia"), "till", "browser");
    await change();
    const again = await failure(asks.answer(viewer("lia"), "till", "browser", { answer: "connect", mark }));
    expect(again).toMatchObject({ status: 409, view: { state: "open", mark: expect.not.stringMatching(`^${mark}$`) } });
    expect(bot.connections).toBeUndefined();
    expect(await failure(asks.answer(viewer("lia"), "till", "browser", { answer: "connect" }))).toMatchObject({ status: 409 });
  });

  it("no: closes it for everyone, connects nothing and tells nobody again for a while", async () => {
    await ask("browser");
    expect((await asks.answer(viewer("lia"), "till", "browser", { answer: "later" })).state).toBe("refused");
    expect([bot.connections, requests.openFor("till"), audited]).toEqual([undefined, [], [["refused", "browser"]]]);
    told = [];
    await ask("browser", "again", { actor: people.caio.key });
    expect([told, posted.length]).toEqual([[], 2]);
  });

  it("finds what somebody else connected meanwhile", async () => {
    await ask("browser");
    bot.connections = ["browser"];
    expect((await asks.view(viewer("lia"), "till", "browser")).state).toBe("connected");
    expect((await asks.answer(viewer("lia"), "till", "browser", { answer: "connect" })).state).toBe("connected");
  });
});

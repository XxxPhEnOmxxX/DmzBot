import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { CACHE_TTL_MS } from "../cache-keepwarm.ts";
import { agentsServerEnv } from "../agents-turn.ts";
import { capabilitiesOff, toolsOffPart } from "../tool-groups.ts";
import { toolScopePrompt } from "../tool-scope-prompt.ts";
import { createConversationCapabilities, forkOrigin, type SwitchedBot } from "./conversation-capabilities.ts";

const DAY_MS = 24 * 60 * 60_000;
const plain: SwitchedBot = { id: "bot" }, noPages: SwitchedBot = { id: "bot", toolsOff: ["pages"] };
/** Goes without Pages by its profile, which an open conversation waits for. */
const desk: SwitchedBot = { id: "bot", capabilityProfile: "desk" };

describe("the capabilities a conversation goes by", () => {
  let dir: string, file: string, clock: number;
  const origins: Record<string, string> = {}, profiles: Record<string, string[]> = {};
  const effective = (bot: SwitchedBot): SwitchedBot => ({ ...bot, toolsOff: [...(bot.toolsOff ?? []), ...(profiles[bot.capabilityProfile ?? ""] ?? []).filter((id) => !bot.toolsOn?.includes(id))] });
  const open = () => createConversationCapabilities({ file, now: () => clock, originOf: (threadId) => origins[threadId], effective });
  const saved = () => existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "conversation-capabilities-")); file = join(dir, "conversation-capabilities.json"); clock = 1_800_000_000_000; Object.assign(profiles, { desk: ["pages"], facts: ["data"] }); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); for (const key of Object.keys(origins)) delete origins[key]; });
  const send = (host: ReturnType<typeof open>, bot: SwitchedBot, threadId: string, turn?: { reset?: boolean }) => {
    const asked = host.forTurn(bot, threadId, turn);
    host.sent(asked, threadId);
    return capabilitiesOff(asked);
  };

  it("goes by the bot's own switches from the next turn, off and on, in an open conversation, a fork and a room", () => {
    const host = open();
    expect(send(host, plain, "a")).toEqual([]);
    expect(send(host, noPages, "a")).toEqual(["pages"]);
    expect(send(host, plain, "a")).toEqual([]);
    origins.fork = "a";
    expect(send(host, noPages, "fork", { reset: true })).toEqual(["pages"]);
    send(host, { id: "other" }, "room");
    send(host, plain, "room");
    expect(send(host, noPages, "room")).toEqual(["pages"]);
    expect(send(host, { id: "other" }, "room")).toEqual([]);
  });

  it("leaves the turn that runs, and every other conversation, as they were when a switch moves", () => {
    const host = open();
    send(host, plain, "a");
    send(host, plain, "b");
    expect(host.offInTurn(noPages, "a")).toEqual([]);
    expect(send(host, noPages, "a")).toEqual(["pages"]);
    expect(host.offInTurn(noPages, "b"), "it hears of it with its own next turn").toEqual([]);
  });

  it("keeps the profile's part from the first turn sent, in both directions, and gives a new conversation the current one", () => {
    const host = open();
    expect(send(host, plain, "a")).toEqual([]);
    expect(send(host, desk, "a")).toEqual([]);
    expect(send(host, desk, "b")).toEqual(["pages"]);
    expect(send(host, plain, "b")).toEqual(["pages"]);
  });

  it("gives and takes a connection from the next turn, never as the profile's part", async () => {
    const connected = <T extends SwitchedBot>(bot: T): T => bot.connections?.includes("data") ? bot : { ...bot, toolsOff: [...(bot.toolsOff ?? []), "data"] };
    const host = createConversationCapabilities({ file, now: () => clock, originOf: () => undefined, effective, connected }), withData: SwitchedBot = { ...plain, connections: ["data"] };
    expect(host.offInTurn(plain, "a"), "before its first turn").toEqual(["data"]);
    expect(send(host, plain, "a")).toEqual(["data"]);
    await host.flush();
    expect(saved().threads.a.bot.profile).toEqual([]);
    expect(send(host, withData, "a")).toEqual([]);
    expect(send(host, plain, "a")).toEqual(["data"]);
  });

  it("takes an exception to the profile from the next turn, for it is the bot's own", () => {
    const host = open();
    expect(send(host, desk, "a")).toEqual(["pages"]);
    expect(send(host, { ...desk, toolsOn: ["pages"] }, "a")).toEqual([]);
    expect(send(host, desk, "a")).toEqual(["pages"]);
    expect(send(host, { ...desk, toolsOff: ["data"] }, "a")).toEqual(["data", "pages"]);
  });

  it("asks for exactly what the bot itself would when nothing is off, in a new, an open and a restarted conversation", () => {
    const host = open(), room = { skillAuthoring: true, sharedComputers: true, team: true, voiceNotes: true, x: true, research: true, imageGeneration: true, localVm: false };
    const request = (bot: SwitchedBot) => ({
      env: agentsServerEnv({ threadId: "a", bot, room: false, teamComputer: false, host: room }, { generation: "g", depth: 0, skillAuthoring: true }, () => "token", "http://127.0.0.1"),
      notice: toolsOffPart(bot).text,
      prompt: toolScopePrompt(undefined, capabilitiesOff(bot), false).say("Save it with memory_update. Publish it with publish_page."),
    });
    const own = request(plain);
    expect(own.notice).toBe("");
    for (const reset of [false, false, true]) {
      const asked = host.forTurn(plain, "a", { reset });
      expect(request(asked)).toEqual(own);
      host.sent(asked, "a");
    }
  });

  it("leaves an open conversation as it was when the profile itself is adjusted", () => {
    const host = open(), bot = { ...desk, toolsOff: ["voice"] };
    expect(send(host, bot, "a")).toEqual(["pages", "voice"]);
    profiles.desk = ["email"];
    expect(send(host, bot, "a")).toEqual(["pages", "voice"]);
    expect(host.offInTurn(bot, "a")).toEqual(["pages", "voice"]);
    expect(host.offInTurn(bot, "none yet")).toEqual(["voice", "email"]);
    expect(send(host, bot, "b")).toEqual(["voice", "email"]);
    expect(send(host, bot, "a", { reset: true })).toEqual(["voice", "email"]);
  });

  it("keeps nothing for a turn that was prepared and never sent", () => {
    const host = open();
    host.forTurn(plain, "a");
    expect(send(host, desk, "a")).toEqual(["pages"]);
    expect(send(host, plain, "a")).toEqual(["pages"]);
  });

  it("keeps what the turn was prepared with when the switch moves before it is sent", () => {
    const host = open(), asked = host.forTurn(plain, "a");
    host.forTurn(desk, "a");
    host.sent(asked, "a");
    expect(capabilitiesOff(host.forTurn(desk, "a"))).toEqual([]);
  });

  it("follows Memory's own switch at once, both ways, and leaves every other field live", () => {
    const host = open();
    send(host, plain, "a");
    const live = { id: "bot", memoryEnabled: false, toolsOff: ["pages"], toolScope: { deny: ["native:bash"] }, mcpServers: [] as string[] };
    const asked = host.forTurn(live, "a");
    expect(capabilitiesOff(asked)).toEqual(["memory", "pages"]);
    expect(asked).toMatchObject({ toolScope: live.toolScope, mcpServers: [] });
    host.sent(asked, "a");
    expect(send(host, plain, "a")).toEqual([]);
    origins.fork = "a";
    expect(send(host, live, "fork", { reset: true })).toEqual(["memory", "pages"]);
  });

  it("holds one list per bot in a room", () => {
    const host = open();
    send(host, plain, "room");
    send(host, { id: "other", capabilityProfile: "facts" }, "room");
    expect(capabilitiesOff(host.forTurn(desk, "room"))).toEqual([]);
    expect(capabilitiesOff(host.forTurn<SwitchedBot>({ id: "other" }, "room"))).toEqual(["data"]);
  });

  it("takes the current list when the engine's session starts over", () => {
    const host = open();
    send(host, plain, "a");
    expect(send(host, desk, "a", { reset: true })).toEqual(["pages"]);
    expect(send(host, plain, "a")).toEqual(["pages"]);
  });

  it("takes the current list an hour after the last request, and not before", () => {
    const host = open();
    send(host, plain, "a");
    clock += CACHE_TTL_MS - 1;
    expect(capabilitiesOff(host.forTurn(desk, "a"))).toEqual([]);
    clock += 1;
    expect(send(host, desk, "a")).toEqual(["pages"]);
  });

  it("counts the hour from the end of a long turn and from each keep-warm request", () => {
    const host = open();
    send(host, plain, "a");
    for (let i = 0; i < 3; i += 1) { clock += CACHE_TTL_MS - 1; host.requested("a"); }
    clock += CACHE_TTL_MS - 1;
    expect(capabilitiesOff(host.forTurn(desk, "a"))).toEqual([]);
  });

  it("answers a running turn by its own list, even past the hour", () => {
    const host = open();
    expect(host.offInTurn(desk, "a")).toEqual(["pages"]);
    send(host, plain, "a");
    clock += CACHE_TTL_MS * 2;
    expect(host.offInTurn(desk, "a")).toEqual([]);
  });

  it("starts a fork with its source's list, though its first turn starts a session of its own", () => {
    const host = open();
    send(host, plain, "a");
    origins.fork = "a";
    expect(send(host, desk, "fork", { reset: true })).toEqual([]);
    expect(send(host, desk, "fork", { reset: true })).toEqual(["pages"]);
    expect(capabilitiesOff(host.forTurn(desk, "a"))).toEqual([]);
  });

  it("gives a fork the current list when its source is gone or an hour old, or once the bot has had its turn there", async () => {
    const host = open();
    send(host, plain, "a");
    origins.fork = "a";
    host.storeChanged({ type: "thread.deleted", threadId: "a" });
    expect(capabilitiesOff(host.forTurn(desk, "fork"))).toEqual(["pages"]);
    send(host, plain, "a");
    clock += CACHE_TTL_MS;
    expect(capabilitiesOff(host.forTurn(desk, "fork"))).toEqual(["pages"]);
    send(host, plain, "a");
    send(host, plain, "fork");
    clock += CACHE_TTL_MS;
    send(host, plain, "a");
    expect(capabilitiesOff(host.forTurn(desk, "fork"))).toEqual(["pages"]);
  });

  it("holds the turn to what it was prepared with when the bot's own record changes under it", () => {
    const host = open(), live: SwitchedBot = { id: "bot" }, asked = host.forTurn(live, "a");
    live.capabilityProfile = "desk";
    host.sent(asked, "a");
    expect(capabilitiesOff(host.forTurn(live, "a"))).toEqual([]);
  });

  it("outlives a restart, in a private file with only ids and times", async () => {
    const host = open();
    send(host, desk, "a");
    await host.flush();
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(saved()).toEqual({ threads: { a: { bot: { off: ["pages"], profile: ["pages"], at: clock } } } });
    expect(capabilitiesOff(open().forTurn(plain, "a"))).toEqual(["pages"]);
  });

  it("forgets a deleted conversation and a deleted bot, and what is a day old", async () => {
    const host = open();
    send(host, desk, "old");
    clock += DAY_MS;
    for (const [bot, threadId] of [[desk, "a"], [desk, "room"], [{ id: "other" }, "room"], [desk, "b"]] as const) send(host, bot, threadId);
    host.storeChanged({ type: "thread.deleted", threadId: "b" });
    await host.flush();
    expect(Object.keys(saved().threads)).toEqual(["a", "room"]);
    host.storeChanged({ type: "bot.deleted", botId: "bot" });
    await host.flush();
    expect(saved()).toEqual({ threads: { room: { other: { off: [], profile: [], at: clock } } } });
  });

  it.each(["{", "[]", '{"threads":{"a":{"bot":{"off":"pages","at":1}}}}', '{"threads":{"a":7}}', '{"threads":{"a":{"bot":{"off":[],"at":1800000000000}}}}'])("goes by the current list when the file reads %s, and writes it again", async (text) => {
    writeFileSync(file, text);
    const host = open();
    expect(send(host, desk, "a")).toEqual(["pages"]);
    await host.flush();
    expect(saved().threads.a.bot.off).toEqual(["pages"]);
  });

  it("carries what nobody connected, less what the profile leaves out besides", () => {
    const capabilities = createConversationCapabilities({ file: join(dir, "c.json"), originOf: () => undefined,
      effective: (bot) => (bot.capabilityProfile ? { ...bot, toolsOff: ["voice"] } : bot), connected: (bot) => ({ ...bot, toolsOff: ["voice", "images"], notConnected: ["voice", "images", "browser"] }) });
    expect(capabilities.forTurn({ id: "a", capabilityProfile: "p" }, "t")).toMatchObject({ toolsOff: ["images", "voice"], notConnected: ["images", "browser"] });
    expect(capabilities.forTurn({ id: "a" }, "t2")).toMatchObject({ notConnected: ["voice", "images", "browser"] });
  });
});

describe("where a fork's list comes from", () => {
  const origin = { threadId: "a", messageId: "m1" };
  const store = (task: object | undefined, room?: { messages: object[] }) => ({
    groupByThread: () => room && { id: "room" }, groupTaskByThread: () => room && task, taskByThread: () => room ? undefined : task, messagesFor: () => room?.messages ?? [],
  }) as unknown as Parameters<typeof forkOrigin>[0];

  it("is the source until the bot has run there, and never for a conversation that is no fork", () => {
    expect(forkOrigin(store({ origin }), "fork", "bot")).toBe("a");
    expect(forkOrigin(store({ origin, lastInstanceId: "claude" }), "fork", "bot")).toBeUndefined();
    expect(forkOrigin(store({}), "fork", "bot")).toBeUndefined();
    expect(forkOrigin(store(undefined), "fork", "bot")).toBeUndefined();
  });

  it("counts, in a room, only what each bot said after the fork", () => {
    const messages = [{ id: "m0", role: "bot", kind: "text", from: { botId: "bot" } }, { id: "m1", role: "user", kind: "text" }, { id: "m2", role: "bot", kind: "text", from: { botId: "other" } }];
    expect(forkOrigin(store({ origin }, { messages }), "fork", "bot")).toBe("a");
    expect(forkOrigin(store({ origin }, { messages }), "fork", "other")).toBeUndefined();
  });
});

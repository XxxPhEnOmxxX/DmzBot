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

describe("the capabilities a conversation goes by", () => {
  let dir: string, file: string, clock: number;
  const origins: Record<string, string> = {};
  const open = () => createConversationCapabilities({ file, now: () => clock, originOf: (threadId) => origins[threadId] });
  const saved = () => existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "conversation-capabilities-")); file = join(dir, "conversation-capabilities.json"); clock = 1_800_000_000_000; });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); for (const key of Object.keys(origins)) delete origins[key]; });
  const send = (host: ReturnType<typeof open>, bot: SwitchedBot, threadId: string, turn?: { reset?: boolean }) => {
    const asked = host.forTurn(bot, threadId, turn);
    host.sent(asked, threadId);
    return capabilitiesOff(asked);
  };

  it("keeps the list from the first turn sent, in both directions, and gives a new conversation the current one", () => {
    const host = open();
    expect(send(host, plain, "a")).toEqual([]);
    expect(send(host, noPages, "a")).toEqual([]);
    expect(send(host, noPages, "b")).toEqual(["pages"]);
    expect(send(host, plain, "b")).toEqual(["pages"]);
  });

  it("asks for exactly what the bot itself would when nothing is off, in a new, an open and a restarted conversation", () => {
    const host = open(), room = { skillAuthoring: true, sharedComputers: true, team: true, voiceNotes: true, x: true, research: true, imageGeneration: true, localVm: false };
    const request = (bot: SwitchedBot) => ({
      env: agentsServerEnv({ threadId: "a", bot, room: false, teamComputer: false, host: room }, { generation: "g", depth: 0, skillAuthoring: true }, () => "token", "http://127.0.0.1"),
      notice: toolsOffPart(bot).text,
      prompt: toolScopePrompt(undefined, capabilitiesOff(bot)).say("Save it with memory_update. Publish it with publish_page."),
    });
    const own = request(plain);
    expect(own.notice).toBe("");
    for (const reset of [false, false, true]) {
      const asked = host.forTurn(plain, "a", { reset });
      expect(request(asked)).toEqual(own);
      host.sent(asked, "a");
    }
  });

  it("counts the bot's profile, and leaves an open conversation as it was when the bot changes profile or the profile changes", () => {
    let profile: string[] = ["voice"];
    const host = createConversationCapabilities({ file, now: () => clock, originOf: () => undefined, effective: (bot) => ({ ...bot, toolsOff: [...(bot.toolsOff ?? []), ...profile] }) });
    expect(send(host, noPages, "a")).toEqual(["pages", "voice"]);
    profile = ["email"];
    expect(send(host, noPages, "a")).toEqual(["pages", "voice"]);
    expect(host.offInTurn(noPages, "a")).toEqual(["pages", "voice"]);
    expect(host.offInTurn(noPages, "none yet")).toEqual(["pages", "email"]);
    expect(send(host, noPages, "b")).toEqual(["pages", "email"]);
    expect(send(host, noPages, "a", { reset: true })).toEqual(["pages", "email"]);
  });

  it("keeps nothing for a turn that was prepared and never sent", () => {
    const host = open();
    host.forTurn(plain, "a");
    expect(send(host, noPages, "a")).toEqual(["pages"]);
    expect(send(host, plain, "a")).toEqual(["pages"]);
  });

  it("keeps what the turn was prepared with when the switch moves before it is sent", () => {
    const host = open(), asked = host.forTurn(plain, "a");
    host.forTurn(noPages, "a");
    host.sent(asked, "a");
    expect(capabilitiesOff(host.forTurn(noPages, "a"))).toEqual([]);
  });

  it("follows Memory's own switch at once, both ways, and leaves every other field live", () => {
    const host = open();
    send(host, plain, "a");
    const live = { id: "bot", memoryEnabled: false, toolsOff: ["pages"], toolScope: { deny: ["native:bash"] }, mcpServers: [] as string[] };
    const asked = host.forTurn(live, "a");
    expect(capabilitiesOff(asked)).toEqual(["memory"]);
    expect(asked).toMatchObject({ toolScope: live.toolScope, mcpServers: [] });
    host.sent(asked, "a");
    expect(send(host, plain, "a")).toEqual([]);
    origins.fork = "a";
    expect(send(host, live, "fork", { reset: true })).toEqual(["memory"]);
  });

  it("holds one list per bot in a room", () => {
    const host = open();
    send(host, plain, "room");
    send(host, { id: "other", toolsOff: ["data"] }, "room");
    expect(capabilitiesOff(host.forTurn(noPages, "room"))).toEqual([]);
    expect(capabilitiesOff(host.forTurn<SwitchedBot>({ id: "other" }, "room"))).toEqual(["data"]);
  });

  it("takes the current list when the engine's session starts over", () => {
    const host = open();
    send(host, plain, "a");
    expect(send(host, noPages, "a", { reset: true })).toEqual(["pages"]);
    expect(send(host, plain, "a")).toEqual(["pages"]);
  });

  it("takes the current list an hour after the last request, and not before", () => {
    const host = open();
    send(host, plain, "a");
    clock += CACHE_TTL_MS - 1;
    expect(capabilitiesOff(host.forTurn(noPages, "a"))).toEqual([]);
    clock += 1;
    expect(send(host, noPages, "a")).toEqual(["pages"]);
  });

  it("counts the hour from the end of a long turn and from each keep-warm request", () => {
    const host = open();
    send(host, plain, "a");
    for (let i = 0; i < 3; i += 1) { clock += CACHE_TTL_MS - 1; host.requested("a"); }
    clock += CACHE_TTL_MS - 1;
    expect(capabilitiesOff(host.forTurn(noPages, "a"))).toEqual([]);
  });

  it("answers a running turn by its own list, even past the hour", () => {
    const host = open();
    expect(host.offInTurn(noPages, "a")).toEqual(["pages"]);
    send(host, plain, "a");
    clock += CACHE_TTL_MS * 2;
    expect(host.offInTurn(noPages, "a")).toEqual([]);
  });

  it("starts a fork with its source's list, though its first turn starts a session of its own", () => {
    const host = open();
    send(host, plain, "a");
    origins.fork = "a";
    expect(send(host, noPages, "fork", { reset: true })).toEqual([]);
    expect(send(host, noPages, "fork", { reset: true })).toEqual(["pages"]);
    expect(capabilitiesOff(host.forTurn(noPages, "a"))).toEqual([]);
  });

  it("gives a fork the current list when its source is gone or an hour old, or once the bot has had its turn there", async () => {
    const host = open();
    send(host, plain, "a");
    origins.fork = "a";
    host.storeChanged({ type: "thread.deleted", threadId: "a" });
    expect(capabilitiesOff(host.forTurn(noPages, "fork"))).toEqual(["pages"]);
    send(host, plain, "a");
    clock += CACHE_TTL_MS;
    expect(capabilitiesOff(host.forTurn(noPages, "fork"))).toEqual(["pages"]);
    send(host, plain, "a");
    send(host, plain, "fork");
    clock += CACHE_TTL_MS;
    send(host, plain, "a");
    expect(capabilitiesOff(host.forTurn(noPages, "fork"))).toEqual(["pages"]);
  });

  it("holds the turn to what it was prepared with when the bot's own record changes under it", () => {
    const host = open(), live: SwitchedBot = { id: "bot" }, asked = host.forTurn(live, "a");
    live.toolsOff = ["pages"];
    host.sent(asked, "a");
    expect(capabilitiesOff(host.forTurn(live, "a"))).toEqual([]);
  });

  it("outlives a restart, in a private file with only ids and times", async () => {
    const host = open();
    send(host, noPages, "a");
    await host.flush();
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(saved()).toEqual({ threads: { a: { bot: { off: ["pages"], at: clock } } } });
    expect(capabilitiesOff(open().forTurn(plain, "a"))).toEqual(["pages"]);
  });

  it("forgets a deleted conversation and a deleted bot, and what is a day old", async () => {
    const host = open();
    send(host, noPages, "old");
    clock += DAY_MS;
    for (const [bot, threadId] of [[noPages, "a"], [noPages, "room"], [{ id: "other" }, "room"], [noPages, "b"]] as const) send(host, bot, threadId);
    host.storeChanged({ type: "thread.deleted", threadId: "b" });
    await host.flush();
    expect(Object.keys(saved().threads)).toEqual(["a", "room"]);
    host.storeChanged({ type: "bot.deleted", botId: "bot" });
    await host.flush();
    expect(saved()).toEqual({ threads: { room: { other: { off: [], at: clock } } } });
  });

  it.each(["{", "[]", '{"threads":{"a":{"bot":{"off":"pages","at":1}}}}', '{"threads":{"a":7}}'])("goes by the current list when the file reads %s, and writes it again", async (text) => {
    writeFileSync(file, text);
    const host = open();
    expect(send(host, noPages, "a")).toEqual(["pages"]);
    await host.flush();
    expect(saved().threads.a.bot.off).toEqual(["pages"]);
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

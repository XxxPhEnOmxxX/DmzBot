import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ track: vi.fn(), openBot: vi.fn(), denied: [] as string[] }));
vi.mock("@/lib/use-permission", () => ({ serverDenies: (permission: string) => fixture.denied.includes(permission), serverGrants: () => false }));
vi.mock("@/lib/analytics", () => ({ track: fixture.track }));
vi.mock("@/state/thread-navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/thread-navigation")>(), openBot: fixture.openBot,
}));

import type { Action, Bot } from "@/state/store";
import { setTeamChats } from "@/state/team-chats";
import { setTeamPeople, type TeamPeople } from "@/state/team-people";
import { botLimitReason, closeBotLimit, createdPausedBot } from "./bot-limit";
import { makeNewBot, setNewBotLimitsAsker, setNewBotNameAsker, type BotDefaultsAnswer, type NewBotAnswer } from "./new-bot";

const mandate = vi.hoisted(() => ({ ask: async (_id: string, _name: string): Promise<boolean> => true }));
vi.mock("@/components/mandate/MandateDialog", () => ({ askMandate: (id: string, name: string) => mandate.ask(id, name) }));

const ME = { email: "ada@acme.test", name: "Ada", role: "member", you: true as const };
const BOB = { email: "bob@acme.test", name: "Bob", role: "admin" };
const team: TeamPeople = { people: [ME, BOB], me: ME, admin: true, needsYou: [] };

function server(answer: Partial<BotDefaultsAnswer> = {}, fail?: { on: "POST" | "PATCH"; error: string }, paused = false) {
  const calls: Array<{ method: string; path: string; body: Record<string, unknown> }> = [];
  let bot: Bot | null = null;
  const request = vi.fn(async (path: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const body = JSON.parse(String(init?.body ?? "{}"));
    calls.push({ method, path, body });
    if (path === "/api/bot-defaults") {
      return { defaults: { profile: {}, memory: {}, skills: [], routines: [] }, modelSelection: { instanceId: "claude", model: "sonnet" }, suggestedName: "Pixel", ...answer };
    }
    if (fail?.on === method) throw new Error(fail.error);
    if (path === "/api/bots" && method === "POST") {
      bot = { id: "created", threadId: "created-main", name: body.name, title: "", description: "", soul: "", color: "green", notifications: true,
        unread: false, messages: [], section: body.section, modelSelection: body.modelSelection ?? { instanceId: "", model: "" }, ...body.settings } as Bot;
      return paused ? { bot, paused: true } : { bot };
    }
    if (path === "/api/bots/created" && method === "PATCH") { bot = { ...bot!, ...body }; return { bot }; }
    return {};
  });
  return { calls, request: request as never, created: () => calls.find((call) => call.method === "POST" && call.path === "/api/bots")?.body };
}

async function newBot(request: never, action: Partial<Extract<Action, { type: "newBot" }>> = {}, bots: Bot[] = []) {
  const dispatch = vi.fn<(action: Action) => void>();
  await makeNewBot({ type: "newBot", ...action }, bots, dispatch, false, request);
  return dispatch.mock.calls.map(([sent]) => sent);
}

beforeEach(() => { fixture.denied = []; fixture.track.mockReset(); fixture.openBot.mockReset(); });
afterEach(() => { vi.unstubAllGlobals(); setTeamPeople(null); setTeamChats(null); closeBotLimit(); setNewBotNameAsker(null); setNewBotLimitsAsker(null); });

describe("New bot", () => {
  it("asks each arriving routine's mandate before turning it on, when the server applied the defaults", async () => {
    const asked: string[] = [];
    mandate.ask = async (id, name) => { asked.push(`${id} ${name}`); return id === "r1"; };
    fixture.denied = ["bots.manage"];
    const patched: string[] = [];
    const request = vi.fn(async (path: string, init?: RequestInit) => {
      if (path === "/api/bots") return { bot: { id: "created", threadId: "t" }, routinesToTurnOn: [{ id: "r1", name: "Morning" }, { id: "r2", name: "Night" }] };
      if (init?.method === "PATCH") patched.push(path);
      return {};
    });
    await newBot(request as never);
    expect(asked).toEqual(["r1 Morning", "r2 Night"]);
    expect(patched).toEqual(["/api/routines/r1"]);
  });

  it("leaves an older server's refusal of a sixth Starter bot to the popup: no error line beside it, and no onError", async () => {
    const onError = vi.fn();
    const request = vi.fn(async (path: string, init?: RequestInit) => {
      if (path === "/api/bot-defaults") return { defaults: { profile: {}, memory: {}, skills: [], routines: [] }, modelSelection: { instanceId: "claude", model: "sonnet" }, suggestedName: "Pixel" };
      if (init?.method === "POST") throw Object.assign(new Error("You've reached the 5 bots Starter includes."), { body: { code: "bot_limit" } });
      return {};
    });
    expect(await newBot(request as never, { onError })).toEqual([]);
    expect(onError).not.toHaveBeenCalled();
    expect(fixture.track).not.toHaveBeenCalled();
  });

  it("makes a Starter bot past the five awake, opens its chat, and offers to swap it in", async () => {
    const { request } = server({}, undefined, true);
    const sent = await newBot(request);
    expect(sent[0]).toMatchObject({ type: "botAdded", bot: { id: "created" } });
    expect([botLimitReason(), createdPausedBot()]).toEqual(["created", "created"]);
  });

  it("opens no popup for a bot made awake", async () => {
    await newBot(server().request);
    expect(botLimitReason()).toBeNull();
  });

  it("reads no defaults in server mode for someone who may not: the server applies its own to the bare request", async () => {
    fixture.denied = ["server.manage"];
    const { calls, request } = server();
    await newBot(request);
    expect(calls).toEqual([{ method: "POST", path: "/api/bots", body: {} }]);
  });

  it("ignores a department in a server member's quick creation, even if they read defaults", async () => {
    fixture.denied = ["bots.manage"];
    const { calls, request } = server({
      defaults: { profile: { toolScope: { deny: ["mcp:mail:send"] } }, memory: {}, skills: [], routines: [] },
    });
    await newBot(request);
    expect(calls).toEqual([{ method: "POST", path: "/api/bots", body: {} }]);
  });

  it("makes a User's own bot on a team with one bare request: no defaults read, no department, nobody named to look after it", async () => {
    setTeamPeople({ ...team, admin: false });
    const { calls, request } = server();
    const sent = await newBot(request);
    expect(calls).toEqual([{ method: "POST", path: "/api/bots", body: {} }]);
    expect(sent[0]).toMatchObject({ type: "botAdded", bot: { id: "created" } });
  });

  it("makes a bot at once from the New bot defaults and opens its chat", async () => {
    const { calls, request, created } = server();
    const sent = await newBot(request);
    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual(["GET /api/bot-defaults", "POST /api/bots"]);
    expect(created()).toMatchObject({ name: "Pixel", modelSelection: { instanceId: "claude", model: "sonnet" }, requireAvailableModel: true, useDefaults: false });
    expect(created()).not.toHaveProperty("reportsTo");
    expect(sent).toEqual([{ type: "botAdded", bot: expect.objectContaining({ id: "created", name: "Pixel" }), preserveSelection: false }]);
    expect(fixture.track.mock.calls).toEqual([["bot_created", { source: "blank" }]]);
  });

  it("on a team, asks for the bot's name before making anything, and makes nothing when the person backs out", async () => {
    setTeamPeople(team);
    const ask = vi.fn<() => Promise<NewBotAnswer | null>>()
      .mockResolvedValueOnce({ name: "Quotes", audience: "me" }).mockResolvedValueOnce(null);
    setNewBotNameAsker(ask);
    const named = server();
    const sent = await newBot(named.request);
    expect(named.created()).toMatchObject({ name: "Quotes" });
    expect(sent.slice(0, 2), "nothing is under way while the person types").toEqual([{ type: "botCreationPending", on: false }, { type: "botCreationPending", on: true }]);
    const cancelled = server();
    expect(await newBot(cancelled.request)).toEqual([{ type: "botCreationPending", on: false }]);
    expect(cancelled.calls.map((call) => call.path), "only the defaults the question reads first").toEqual(["/api/bot-defaults"]);
  });

  it("asks who can use it, and files a bot that is only the person's in no department", async () => {
    setTeamPeople(team);
    setTeamChats({ teamId: "acme", member: true, opened: [] });
    const ask = vi.fn<() => Promise<NewBotAnswer | null>>();
    setNewBotNameAsker(ask);
    ask.mockResolvedValueOnce({ name: "Notes", audience: "me" });
    const mine = server();
    await newBot(mine.request);
    expect(mine.created()).toMatchObject({ name: "Notes" });
    expect(mine.created()).not.toHaveProperty("visibility");

    ask.mockResolvedValueOnce({ name: "Herald", audience: "everyone" });
    const open = server();
    await newBot(open.request);
    expect(open.created()).toMatchObject({ name: "Herald", visibility: "everyone" });
  });

  it("makes a Lead's new bot and shares it with everyone only when asked, through the routes they may use", async () => {
    setTeamPeople({ ...team, admin: false });
    setNewBotNameAsker(async () => ({ name: "Echo", audience: "me" }));
    const lead = server();
    await newBot(lead.request);
    expect(lead.calls.map((call) => [call.method, call.path, call.body])).toEqual([
      ["POST", "/api/bots", { name: "Echo" }],
    ]);
    setNewBotNameAsker(async () => ({ name: "Herald", audience: "everyone" }));
    const open = server();
    await newBot(open.request);
    expect(open.calls.map((call) => [call.method, call.path, call.body])).toEqual([
      ["POST", "/api/bots", { name: "Herald" }],
      ["PUT", "/api/bots/created/access", { everyone: "chat", people: {} }],
    ]);
  });

  it("off a team, never asks: the bot is made at once with a suggested name", async () => {
    const ask = vi.fn(async () => ({ name: "Quotes", audience: "me" as const }));
    setNewBotNameAsker(ask);
    const { request, created } = server();
    await newBot(request);
    expect(ask).not.toHaveBeenCalled();
    expect(created()).toMatchObject({ name: "Pixel" });
  });

  it("names the bot so it never repeats one already here", async () => {
    const taken = [{ name: "Helper" }, { name: "helper 2" }] as Bot[];
    const named = server({ defaults: { profile: { name: "Helper" }, memory: {}, skills: [], routines: [] } });
    await newBot(named.request, {}, taken);
    expect(named.created()).toMatchObject({ name: "Helper 3" });
  });

  it("with no AI set up, still makes the bot, without one, for the first AI connected later", async () => {
    const { calls, request, created } = server({ modelSelection: { instanceId: "", model: "" } });
    const sent = await newBot(request);
    expect(created()).not.toHaveProperty("modelSelection");
    expect(created()).not.toHaveProperty("requireAvailableModel");
    expect(calls.map((call) => call.method)).toEqual(["GET", "POST"]);
    expect(sent.map((action) => action.type)).toEqual(["botAdded"]);
  });

  it("on a team, makes it in this place, reporting to the person every bot reports to or else to its creator, in their own chat", async () => {
    setTeamPeople(team);
    setTeamChats({ teamId: "acme", member: true, opened: [] });
    const sales = [{ id: "closer", name: "Closer", reportsTo: BOB.email }] as Bot[];
    const inSales = server();
    const sent = await newBot(inSales.request, {}, sales);
    expect(inSales.created()).toMatchObject({ reportsTo: BOB.email });
    expect(sent[0]).toMatchObject({ type: "botAdded", preserveSelection: false });
    expect(fixture.openBot).toHaveBeenCalledWith(expect.any(Function), expect.objectContaining({ id: "created" }), false);
    const general = server();
    await newBot(general.request, {}, []);
    expect(general.created()).toMatchObject({ reportsTo: ME.email });
  });

  it("keeps a dialog that asked to keep its place", async () => {
    setTeamChats({ teamId: "acme", member: true, opened: [] });
    const onCreated = vi.fn();
    const sent = await newBot(server().request, { preserveSelection: true, onCreated });
    expect(sent).toEqual([expect.objectContaining({ type: "botAdded", preserveSelection: true })]);
    expect(fixture.openBot).not.toHaveBeenCalled();
    expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ id: "created" }));
  });

  it.each(["POST", "PATCH"] as const)("a failure (%s) shows one plain error and leaves no bot behind", async (on) => {
    // At Full access the first conversation is raised after the bot is made.
    const full = { defaults: { profile: { approvalMode: "full" as const }, memory: {}, skills: [], routines: [] } };
    const { calls, request } = server(full, { on, error: "this workspace is limited to 200 bots" });
    const sent = await newBot(request);
    expect(sent).toEqual([{ type: "error", message: "Couldn't make a new bot: this workspace is limited to 200 bots" }]);
    if (on === "PATCH") expect(calls.at(-1)).toMatchObject({ method: "DELETE", path: "/api/bots/created" });
    expect(fixture.track).not.toHaveBeenCalled();
    const onError = vi.fn();
    expect(await newBot(server(full, { on, error: "offline" }).request, { onError })).toEqual([]);
    expect(onError).toHaveBeenCalledWith("Couldn't make a new bot: offline");
  });

  it("starts a bot whose defaults say Auto on this computer on Ask, and says so", async () => {
    const { calls, request } = server({ defaults: { profile: { approvalMode: "auto", computer: "local" }, memory: {}, skills: [], routines: [] } });
    const sent = await newBot(request);
    expect(calls.at(-1)).toMatchObject({ path: "/api/bots", body: { settings: { approvalMode: "ask", computer: "local" } } });
    expect(sent.at(-1)).toEqual({ type: "notice", notice: { kind: "note", botName: null,
      text: "Pixel will ask before acting. To let it act on this computer by itself, choose Approve for me in its settings." } });
  });
});

describe("New bot with limits", () => {
  const settings = { approvalMode: "ask" as const, mcpServers: [] };
  beforeEach(() => { fixture.denied = ["bots.manage"]; });

  it("asks first, makes it closed in one request, and opens it", async () => {
    const { calls, request } = server(), onCreated = vi.fn();
    setNewBotLimitsAsker(async (create) => { expect(calls).toEqual([]); await create({ name: "Caixa", settings }); });
    const sent = await newBot(request, { limits: true, onCreated });
    expect(calls).toEqual([{ method: "POST", path: "/api/bots", body: { name: "Caixa", settings } }]);
    expect(sent).toEqual([{ type: "botCreationPending", on: false }, expect.objectContaining({ type: "botAdded", bot: expect.objectContaining({ id: "created" }) })]);
    expect(onCreated).toHaveBeenCalledTimes(1);
  });

  it("makes nothing when the person gives up, or when there is nowhere to ask", async () => {
    const { calls, request } = server();
    setNewBotLimitsAsker(async () => {});
    await newBot(request, { limits: true });
    setNewBotLimitsAsker(null);
    await newBot(request, { limits: true });
    expect(calls).toEqual([]);
  });

  it("a refusal goes back to the window, which may try again, and is not also said behind it", async () => {
    const { request } = server({}, { on: "POST", error: "offline" });
    let why: unknown;
    setNewBotLimitsAsker(async (create) => { await create({ name: "Caixa", settings }).catch((cause: unknown) => { why = cause; }); });
    expect(await newBot(request, { limits: true })).toEqual([{ type: "botCreationPending", on: false }]);
    expect(why).toMatchObject({ message: "offline" });
  });

  it("the bot limit has its own popup: the window has nothing more to say", async () => {
    const request = vi.fn(async () => { throw Object.assign(new Error("full"), { body: { code: "bot_limit" } }); });
    const done = vi.fn();
    setNewBotLimitsAsker(async (create) => { await create({ name: "Caixa", settings }); done(); });
    expect(await newBot(request as never, { limits: true })).toEqual([{ type: "botCreationPending", on: false }]);
    expect(done).toHaveBeenCalled();
  });
});

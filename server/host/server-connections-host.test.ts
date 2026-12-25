// Personal connections in server mode: the plan's "what others never see or use" table, on the host itself.
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import type { Audience } from "../audience.ts";
import type { AppConfig } from "../config.ts";
import type { McpServerSpec } from "../contracts.ts";
import { McpOAuthManager } from "../mcp-oauth.ts";
import { personKeyOf } from "../person-key.ts";
import { memberComposioUser } from "../team-connections.ts";
import { createTeamConnectionsHost } from "./team-connections-host.ts";

const ADA = personKeyOf("ada"), BEN = personKeyOf("ben"), ADM = personKeyOf("admin");

const HERS = memberComposioUser("in_0123", ADA);
const AUDIENCES: Record<string, Audience> = { "ada-chat": `member:${ADA}`, "ben-chat": `member:${BEN}`, "room-chat": "room:launch", "adm-chat": `member:${ADM}` };
/** Whose bot each is. */
const OWNERS: Record<string, string | null> = { adas: ADA, bens: BEN, nobodys: null };

function setup(options: { requester?: Record<string, string>; servers?: Record<string, unknown>; ownElsewhere?: (person: string) => readonly string[]; actors?: Record<string, string>; grants?: Set<string> } = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-server-connections-"));
  const requester: Record<string, string> = { "ada-chat": ADA, "ben-chat": BEN, "room-chat": ADA, "adm-chat": ADM, ...options.requester };
  const state = { available: true, checking: false, disabled: new Set<string>(), unreadable: new Set<string>() };
  const cfg = { composio: { apiKey: "ak_company" }, mcpServers: options.servers ?? {} } as unknown as AppConfig;
  const minted: Array<{ threadId: string; connectorsFor?: string }> = [];
  const composio = {
    configured: () => true,
    mcpIntegration: vi.fn(async (made: AppConfig) => ({ command: "node", args: ["bridge"], env: { AS: (made.composio as { userId?: string }).userId ?? "company" } })),
    connectedServices: vi.fn(async () => ({})),
    verifiedConnectedServiceSlugs: vi.fn(async () => ["gmail", "slack"] as readonly string[]),
    listToolkits: vi.fn(async () => ({ cards: ["gmail", "slack", "figma"].map((slug) => ({ slug })), source: "api" as const })),
    authorizeService: vi.fn(),
    removeService: vi.fn(),
  };
  const host = createTeamConnectionsHost({
    team: { id: "in_0123", name: "this server" },
    server: {
      available: () => state.available,
      checking: () => state.checking,
      manages: (person) => person === ADM,
      active: (person) => !state.disabled.has(person),
      mayConnect: () => true, canChat: (person, botId) => !state.unreadable.has(`${person}:${botId}`),
      botOwner: (botId) => OWNERS[botId] ?? null,
      bots: () => [],
      granted: (botId, app) => options.grants?.has(`${botId}:${app}`) === true,
    },
    dataDir, cfg: () => cfg, adminOrigin: null, harnessUrl: "http://127.0.0.1:1",
    audienceOf: (threadId) => AUDIENCES[threadId] ?? "team",
    requester: (threadId) => requester[threadId] ?? null,
    turnActor: (threadId) => options.actors?.[threadId] ?? requester[threadId] ?? null,
    mint: (capability) => { minted.push(capability); return "tok"; },
    mcpOAuth: new McpOAuthManager({ file: join(dataDir, "mcp-oauth.json") }),
    botMcp: () => Object.fromEntries(Object.entries(cfg.mcpServers ?? {}).map(([name, raw]) => {
      const server = raw as { url: string; headers: Record<string, string> };
      return [name, { type: "http", url: server.url, headers: server.headers } as McpServerSpec];
    })),
    isOwnerLive: () => true,
    ...(options.ownElsewhere ? { ownElsewhere: options.ownElsewhere } : {}),
    composio: composio as never,
  });
  /** As if each had connected before: their Composio user in the company's project. */
  const connect = async (...people: string[]) => { for (const person of people) await host.people.ensureAppsAccess(person, `${person}@acme.test`); };
  const bridge = async (botId: string, threadId: string) => (await host.appsIntegrations({ id: botId, name: botId }, threadId, "gen")).composioOwn;
  const relay = (botId: string, threadId: string, connectorsFor: string) => host.relayActor({ botId, threadId, generation: "gen", connectorsFor });
  return { host, dataDir, cfg, state, minted, composio, connect, bridge, relay };
}

describe("another person", () => {
  it("gets their own bridge on the same bot, never hers, and a relay with her name is refused in their turn", async () => {
    const { connect, bridge, relay, minted } = setup();
    await connect(ADA);
    expect((await bridge("adas", "ada-chat"))?.env.AS).toBe(HERS);
    expect(minted.at(-1)?.connectorsFor).toBe(ADA);
    expect(await bridge("adas", "ben-chat")).toBeUndefined();
    expect(relay("adas", "ben-chat", ADA).refusal).toMatch(/no longer|not/i);
    expect(relay("adas", "ben-chat", ADA).access).toBeUndefined();
    expect(relay("adas", "ada-chat", ADA).access).toBeDefined();
  });
});

describe("an administrator", () => {
  it("has no more than anyone: no bridge and no relay for her, in his chat or in hers", async () => {
    const { connect, bridge, relay } = setup({ requester: { "ada-chat": ADM } });
    await connect(ADA);
    for (const thread of ["ada-chat", "adm-chat"]) {
      expect(await bridge("adas", thread), thread).toBeUndefined();
      expect(relay("adas", thread, ADA).access, thread).toBeUndefined();
    }
  });
});

describe("the bot's owner", () => {
  it("uses neither her connection on his own turn nor hers on his bot until she allows it", async () => {
    const { host, connect, bridge, relay } = setup();
    await connect(ADA);
    expect(await bridge("bens", "ben-chat"), "his turn on his bot").toBeUndefined();
    expect(await bridge("bens", "ada-chat"), "her turn on his bot, not allowed").toBeUndefined();
    expect(relay("bens", "ada-chat", ADA).refusal).toBeDefined();
    host.people.setBot(ADA, "bens", BEN, true);
    expect((await bridge("bens", "ada-chat"))?.env.AS).toBe(HERS);
    expect(await bridge("bens", "ben-chat")).toBeUndefined();
  });

  it("loses it on the next call once she takes the bot away", async () => {
    const { host, connect, relay } = setup();
    await connect(ADA);
    host.people.setBot(ADA, "bens", BEN, true);
    expect(relay("bens", "ada-chat", ADA).access).toBeDefined();
    host.people.setBot(ADA, "bens", BEN, false);
    expect(relay("bens", "ada-chat", ADA).access).toBeUndefined();
  });
});

describe("a shared place, a routine and a webhook", () => {
  it("gets no bridge in a room, and none when the turn acts for nobody", async () => {
    const { connect, bridge, relay } = setup();
    await connect(ADA);
    expect(await bridge("adas", "room-chat")).toBeUndefined();
    expect(relay("adas", "room-chat", ADA).access).toBeUndefined();
    const nobody = setup({ requester: { "ada-chat": "" } });
    await nobody.connect(ADA);
    expect(await nobody.bridge("adas", "ada-chat")).toBeUndefined();
    expect(nobody.relay("adas", "ada-chat", ADA).access).toBeUndefined();
  });
});

describe("a person who may not act any more", () => {
  it.each(["deactivated", "without the bot", "on a server that may not hold connections"])("is refused at the next call: %s", async (why) => {
    const { connect, bridge, relay, state, host } = setup();
    await connect(ADA);
    expect(relay("adas", "ada-chat", ADA).access).toBeDefined();
    if (why === "deactivated") state.disabled.add(ADA);
    else if (why === "without the bot") state.unreadable.add(`${ADA}:adas`);
    else state.available = false;
    expect(relay("adas", "ada-chat", ADA).access).toBeUndefined();
    expect(await bridge("adas", "ada-chat")).toBeUndefined();
    expect(host.turnPerson("ada-chat", "gen", "adas")).toBeNull();
  });

  it("is nobody's turn when the bot isn't named: a caller that doesn't say which gets nothing", async () => {
    const { connect, host } = setup();
    await connect(ADA);
    expect(host.turnPerson("ada-chat", "gen")).toBeNull();
  });
});

describe("whether her own sign-ins serve a bot, for another kind of connection", () => {
  it("is the same answer as for her apps: available, active, a bot she talks to, and allowed", () => {
    const { host, state } = setup();
    expect(host.serves(ADA, "adas")).toBe(true);
    expect(host.serves(ADA, "bens"), "another person's bot, not yet allowed").toBe(false);
    host.people.setBot(ADA, "bens", BEN, true);
    expect(host.serves(ADA, "bens")).toBe(true);
    state.unreadable.add(`${ADA}:bens`);
    expect(host.serves(ADA, "bens")).toBe(false);
    state.disabled.add(ADA);
    expect(host.serves(ADA, "adas")).toBe(false);
    state.disabled.clear();
    state.available = false;
    expect(host.serves(ADA, "adas")).toBe(false);
  });
});

describe("a sign-in of hers kept elsewhere (GitHub)", () => {
  const github = { ownElsewhere: (person: string) => (person === ADA ? ["GitHub"] : []) };
  it("hands her room request on to her private chat, with no app or server of hers", () => {
    expect(setup(github).host.handOnFor("room-chat", "gen")).toBe(ADA);
    expect(setup().host.handOnFor("room-chat", "gen")).toBeNull();
    expect(setup({ ...github, requester: { "room-chat": BEN } }).host.handOnFor("room-chat", "gen")).toBeNull();
  });
  it("is named where others read, with how to get it done", () => {
    const told = setup(github).host.prompt("room-chat", "gen", {}, "adas");
    expect(told).toMatch(/GitHub/);
    expect(told).toMatch(/hand that part on/);
    expect(setup().host.prompt("room-chat", "gen", {}, "adas")).not.toMatch(/GitHub|hand that part on/);
  });
  it("is named beside her mailbox, and both count", () => {
    const both = setup({ ownElsewhere: (person) => (person === ADA ? ["GitHub", "Email"] : []) });
    const told = both.host.prompt("room-chat", "gen", {}, "adas");
    expect(told).toMatch(/GitHub/);
    expect(told.match(/Email/g)).toHaveLength(1);
    expect(setup({ ownElsewhere: (person) => (person === ADA ? ["Email"] : []) }).host.handOnFor("room-chat", "gen")).toBe(ADA);
  });
  it("hands nothing on while the server may not hold connections", () => {
    const { host, state } = setup(github);
    state.available = false;
    expect(host.handOnFor("room-chat", "gen")).toBeNull();
  });
});

describe("a server that may not hold connections", () => {
  it("takes no account, writes nothing for the person and hands no access to any caller", async () => {
    const { host, state, connect, dataDir } = setup();
    state.available = false;
    expect(host.ownAppsPossible()).toBe(false);
    await connect(ADA);
    expect(existsSync(join(dataDir, "people-connections"))).toBe(false);
    state.available = true;
    await connect(ADA);
    state.available = false;
    expect(host.people.appsAccess(ADA), "drafts, pages and the calendar read it directly").toBeNull();
  });
});

describe("what the bot is told", () => {
  it("is that she has to allow this bot, not that others read the chat", async () => {
    const { host, connect } = setup();
    await connect(ADA);
    const told = host.prompt("ada-chat", "gen", {}, "bens");
    expect(told).toMatch(/My connections/);
    expect(told).not.toMatch(/Others read this chat|DmzBot Cloud/);
    expect(host.connectRefusal({ botId: "bens", threadId: "ada-chat", generation: "gen" }, ["gmail"])).toMatch(/My connections/);
  });

  it.each([[false, /bot sandbox, and it isn't on/], [true, /still checking its bot sandbox/]])(
    "is why none of them are here, in her chat and where others read (still checking: %s)", async (checking, reason) => {
    const { host, state, connect } = setup();
    await connect(ADA);
    state.available = false;
    state.checking = checking;
    for (const thread of ["ada-chat", "room-chat"]) {
      const said = [host.prompt(thread, "gen", {}, "adas"), host.connectRefusal({ botId: "adas", threadId: thread, generation: "gen" }, ["gmail"]),
        await host.callRefusal({ botId: "adas", threadId: thread, generation: "gen" }, [{ slug: "GMAIL_SEND_EMAIL" }])];
      for (const told of said) {
        expect(told).toMatch(reason);
        expect(told).not.toMatch(/hasn't connected|Connect your|Others read this chat|hand that part on/);
      }
    }
  });

  it("never sends anyone to the Cloud", async () => {
    const { host } = setup();
    expect(host.prompt("ada-chat", "gen", {}, "adas")).not.toMatch(/Cloud/);
    expect(host.connectRefusal({ botId: "adas", threadId: "ada-chat", generation: "gen" }, ["gmail"])).not.toMatch(/Cloud/);
  });
});

describe("what an administrator can read about who connected", () => {
  it("is nothing", async () => {
    const { host, connect } = setup();
    await connect(ADA);
    expect(await host.adminExtras()).toEqual({});
  });
});

describe("e-mail and calendar", () => {
  it("are each person's own, whatever the company connected", async () => {
    const { host } = setup();
    expect(host.personApps()).toEqual(["gmail", "googlecalendar", "outlook"]);
    expect(await host.settingsScope("gmail")).toBe("person");
    for (const call of ["GMAIL_FETCH_EMAILS", "GOOGLECALENDAR_EVENTS_LIST", "OUTLOOK_LIST_MESSAGES"]) {
      expect(await host.callRefusal({ botId: "adas", threadId: "room-chat", generation: "gen" }, [{ slug: call }]), call).toEqual(expect.any(String));
    }
  });
});

describe("MCP servers", () => {
  it("stay the company's until chosen: a server that wants a sign-in does not become each person's by itself", async () => {
    const server = { type: "http", url: "https://mail.example/mcp", headers: { Authorization: "" }, enabled: true };
    const { host } = setup({ servers: { mail: server } });
    host.serverAdded("mail", server as never);
    expect(host.personMcp()).toEqual([]);
    expect(Object.keys(await host.turnMcp({ id: "adas", name: "adas" }, "ada-chat", "gen"))).toEqual(["mail"]);
  });
});

describe("who manages the company's connections", () => {
  it("is whoever holds connectors.manage, not a roster's role", () => {
    const { host } = setup({ requester: { "adm-chat": ADM } });
    expect(host.actsForAdmin("adm-chat")).toBe(true);
    expect(host.actsForAdmin("ada-chat")).toBe(false);
  });
});

describe("who may change what is the company's from a turn", () => {
  // A routine's turn: nobody asked for it in the chat, and it acts for its author.
  const routine = (author?: string) => setup({ requester: { "adm-chat": "" }, actors: author ? { "adm-chat": author } : {} });

  it("is a routine's author who holds the permission, and nobody else", () => {
    expect(routine(ADM).host.actsForAdmin("adm-chat", "gen")).toBe(true);
    expect(routine(ADA).host.actsForAdmin("adm-chat", "gen"), "an author without it").toBe(false);
    expect(routine().host.actsForAdmin("adm-chat", "gen"), "no person at all").toBe(false);
    const off = routine(ADM);
    off.state.disabled.add(ADM);
    expect(off.host.actsForAdmin("adm-chat", "gen"), "deactivated").toBe(false);
  });

  it("lends the routine none of its author's own connections", async () => {
    const { host, connect, bridge } = routine(ADM);
    await connect(ADM);
    expect(await bridge("adas", "adm-chat")).toBeUndefined();
    expect(host.turnPerson("adm-chat", "gen")).toBeNull();
    expect(host.handOnFor("adm-chat", "gen")).toBeNull();
  });
});

describe("a connected app of the company", () => {
  const CAPABILITY = { botId: "nobodys", threadId: "ben-chat", generation: "gen" };
  const CONNECTED = { notion: { connected: true }, slack: { connected: true } };

  async function company(released: string[]) {
    const grants = new Set(released.map((app) => `nobodys:${app}`));
    const made = setup({ grants });
    made.composio.connectedServices.mockResolvedValue(CONNECTED as never);
    made.composio.verifiedConnectedServiceSlugs.mockResolvedValue(Object.keys(CONNECTED));
    const mounted = async () => {
      made.composio.mcpIntegration.mockClear();
      const bridge = (await made.host.appsIntegrations({ id: "nobodys", name: "Scout" }, "ben-chat", "gen", "dotted")).composio;
      const context = (made.composio.mcpIntegration.mock.calls[0] as unknown as [unknown, { connectorTools?: Record<string, unknown> }])[1];
      return { bridge, connectorTools: context.connectorTools };
    };
    return { ...made, grants, mounted };
  }

  it("reaches a turn's bridge only as far as it was released to the bot", async () => {
    const none = await company([]);
    expect(Object.keys((await none.mounted()).connectorTools!), "only the apps each person connects").toEqual(["gmail", "googlecalendar", "outlook"]);
    const some = await company(["notion"]);
    expect(Object.keys((await some.mounted()).connectorTools!)).toContain("notion");
    expect(Object.keys((await some.mounted()).connectorTools!)).not.toContain("slack");
    const all = await company(["notion", "slack"]);
    expect((await all.mounted()).connectorTools, "nothing withheld: the bot's own choice, as before").toBeUndefined();
  });

  it("is refused at the relay until it is released, and again once it is taken back", async () => {
    const { host, grants } = await company([]);
    const call = [{ slug: "NOTION_SEARCH" }];
    expect(await host.callRefusal(CAPABILITY, call)).toContain("Notion");
    grants.add("nobodys:notion");
    expect(await host.callRefusal(CAPABILITY, call)).toBeNull();
    expect(host.releaseStill(CAPABILITY, call)).toBe(true);
    grants.delete("nobodys:notion");
    expect(host.releaseStill(CAPABILITY, call), "taken back while the call waited").toBe(false);
  });

  it("keeps code that can call any app away from a bot with one withheld", async () => {
    const code = [{ slug: "COMPOSIO_PROXY_EXECUTE" }];
    expect(await (await company(["notion"])).host.callRefusal(CAPABILITY, code)).toContain("Slack");
    const unread = await company(["notion", "slack"]);
    unread.composio.verifiedConnectedServiceSlugs.mockRejectedValue(new Error("down"));
    expect(await unread.host.callRefusal(CAPABILITY, code)).not.toBeNull();
  });

  it("leaves a member's own apps as they were", async () => {
    const { host, connect, composio } = await company([]);
    await connect(ADA);
    composio.connectedServices.mockResolvedValue({ gmail: { connected: true } } as never);
    expect(await host.callRefusal({ botId: "adas", threadId: "ada-chat", generation: "gen", connectorsFor: ADA }, [{ slug: "GMAIL_FETCH_EMAILS" }])).toBeNull();
    expect(host.appReleased("adas", "gmail")).toBe(true);
    expect(host.appReleased("adas", "slack")).toBe(false);
  });
});

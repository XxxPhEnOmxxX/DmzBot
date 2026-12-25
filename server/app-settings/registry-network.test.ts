// The agents' internet access changed by asking (2026-12-14-28, F8): the same saving function as the screen, the person's
// own private conversation with agents.network, and widening refused in a conversation that read outside content.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { scopedPerson } from "../admin-activity.ts";
import type { AgentNetwork } from "../agent-network/policy.ts";
import type { BotRecord } from "../store.ts";
import { createAppSettings } from "./host.ts";
import { createSettingsRegistry } from "./registry.ts";

const ANA = "p_aaaaaaaaaaaaaaaaaaaaaa";
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); });

function fixture(options: { policy?: AgentNetwork; asked?: boolean; readOutside?: boolean; seen?: string[] } = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), "network-settings-"));
  dirs.push(dataDir);
  let policy: AgentNetwork = options.policy ?? { mode: "free", destinations: [] };
  const bots = [{ id: "kiwi", name: "Kiwi" }, { id: "clive", name: "Clive", networkAllow: ["a.example.com"] }] as unknown as BotRecord[];
  const saves: { actor: string | undefined; next: AgentNetwork }[] = [];
  const lists: { actor: string | undefined; botId: string; list: string[] }[] = [];
  const messages: Array<Record<string, any>> = [];
  const entries = createSettingsRegistry({
    cfg: () => ({}) as never, bots: () => [], credentials: () => ({}), engines: () => [],
    window: { read: () => undefined, write: () => null },
    network: {
      policy: () => policy,
      savePolicy: (actor: string, next: AgentNetwork) => { saves.push({ actor, next }); policy = next; },
      reached: async () => ({ destinations: [{ host: "x.example.com", port: 443, bot: "kiwi", person: ANA, count: 3, lastAt: "2026-12-24T10:00:00.000Z" }] }),
      sees: (_person: string, bot: string) => (options.seen ?? ["kiwi", "clive"]).includes(bot),
      bots: () => bots,
      saveBotList: async (botId: string, list: string[]) => {
        lists.push({ actor: scopedPerson(), botId, list });
        const bot = bots.find((one) => one.id === botId)!;
        bot.networkAllow = list.length ? list : undefined;
        return null;
      },
    },
  } as never);
  const asked = options.asked === false ? null : ANA;
  const host = createAppSettings({
    store: {
      appendMessage: (threadId: string, message: Record<string, unknown>) => { const row = { ...message, id: `m${messages.length + 1}`, threadId }; messages.push(row); return row; },
      bot: (id: string) => bots.find((bot) => bot.id === id), messagesFor: () => messages,
      patchMessage: (_t: string, id: string, patch: Record<string, unknown>) => { Object.assign(messages.find((one) => one.id === id)!, patch); return null; },
    } as never,
    dataDir, entries, turnOwner: () => null,
    server: { refusal: () => "server-permission", asker: () => asked, shows: () => true, person: () => asked, ownBot: () => null,
      decidedBy: () => ({ kind: "session", sessionId: "", userId: "u-ana", label: "Ana" }) } as never,
    readOutside: () => options.readOutside === true,
    requestCredential: async () => ({ status: 201, body: {} }), connectorThread: () => null, language: () => undefined,
  });
  const turn = { botId: "kiwi", threadId: "t-kiwi", generation: "gen-1" };
  const set = (id: string, value: unknown) => host.handle({ action: "set", id, value }, turn);
  const get = async (id: string) => JSON.parse(String((await host.handle({ action: "get", id }, turn)).body.text)) as { value: string; where: string };
  const undo = () => host.undo({ threadId: turn.threadId, requestId: String(messages.at(-1)!.card.requestId), may: () => true, person: ANA });
  return { host, turn, set, get, undo, saves, lists, bots, messages, policy: () => policy };
}

const NETWORK_IDS = ["agents.network.mode", "agents.network.destinations", "bots.network", "agents.network.reached"];

describe("who changes the agents' internet access by asking", () => {
  it("takes agents.network, and not server.manage, to read or change", () => {
    const { host, turn } = fixture();
    for (const id of NETWORK_IDS) expect(host.needs({ action: "get", id }, turn), id).toEqual(["agents.network"]);
    expect(host.needs({ action: "set", id: "agents.network.mode", value: "allowlist" }, turn)).toEqual(["agents.network"]);
  });

  it("is the person's own request in their own private conversation: a room, a routine or a webhook changes nothing", async () => {
    const { set, saves, lists } = fixture({ asked: false });
    for (const [id, value] of [["agents.network.mode", "allowlist"], ["agents.network.destinations", { add: ["a.example.com"] }], ["bots.network", { botId: "kiwi", add: ["a.example.com"] }]] as const) {
      expect(await set(id, value), id).toMatchObject({ status: 403 });
    }
    expect([saves, lists]).toEqual([[], []]);
  });
});

describe("the server's policy", () => {
  it("saves through the screen's function, as the person who asked, and Undo sets it back", async () => {
    const { set, undo, saves, policy } = fixture({ policy: { mode: "free", destinations: ["a.example.com"] } });
    expect(await set("agents.network.mode", "allowlist")).toMatchObject({ status: 200 });
    expect(await set("agents.network.destinations", { add: [" B.example.com "], remove: ["a.example.com"] })).toMatchObject({ status: 200 });
    expect(policy()).toEqual({ mode: "allowlist", destinations: ["b.example.com"] });
    expect(saves.map((save) => save.actor)).toEqual(["u-ana", "u-ana"]);
    expect(await undo()).toMatchObject({ state: "undone" });
    expect(policy().destinations).toEqual(["a.example.com"]);
  });

  it("refuses a destination that is not a public one, and saves nothing", async () => {
    const { set, saves } = fixture();
    const refused = await set("agents.network.destinations", { add: ["10.0.0.5"] });
    expect(refused.status).toBe(409);
    expect(String(refused.body.error)).toContain("10.0.0.5");
    expect(saves).toEqual([]);
  });

  it("refuses to widen where the conversation read outside content, and still narrows", async () => {
    const { set, saves, lists, policy } = fixture({ policy: { mode: "allowlist", destinations: ["a.example.com", "b.example.com"] }, readOutside: true });
    for (const [id, value] of [["agents.network.mode", "free"], ["agents.network.destinations", { add: ["c.example.com"] }],
      ["bots.network", { botId: "clive", add: ["c.example.com"] }], ["bots.network", { botId: "clive", remove: ["a.example.com"] }]] as const) {
      const refused = await set(id, value);
      expect(refused.status, `${id} ${JSON.stringify(value)}`).toBe(403);
      expect(String(refused.body.error)).toContain("Settings → Security");
    }
    expect([saves, lists]).toEqual([[], []]);
    expect(await set("agents.network.destinations", { remove: ["b.example.com"] })).toMatchObject({ status: 200 });
    expect(await set("bots.network", { botId: "kiwi", add: ["a.example.com"] })).toMatchObject({ status: 200 });
    expect(policy().destinations).toEqual(["a.example.com"]);
    expect(lists).toEqual([{ actor: "u-ana", botId: "kiwi", list: ["a.example.com"] }]);
  });
});

describe("a bot's own list", () => {
  it("adds and takes off, never of a bot the person does not see", async () => {
    const { set, lists, get } = fixture({ seen: ["clive"] });
    expect(await set("bots.network", { botId: "kiwi", add: ["a.example.com"] })).toMatchObject({ status: 409 });
    expect(await set("bots.network", { botId: "clive", add: ["b.example.com"] })).toMatchObject({ status: 200 });
    expect(lists).toEqual([{ actor: "u-ana", botId: "clive", list: ["a.example.com", "b.example.com"] }]);
    expect((await get("bots.network")).value).toBe("Clive (clive): a.example.com, b.example.com");
  });
});

describe("reading", () => {
  it("answers the mode, the list and the destinations reached, and where the screen is", async () => {
    const { get, host, turn } = fixture({ policy: { mode: "allowlist", destinations: ["a.example.com"] } });
    expect(await get("agents.network.mode")).toMatchObject({ value: "allowlist", where: expect.stringContaining("Settings → Security → Agents' internet access") });
    expect((await get("agents.network.destinations")).value).toBe("a.example.com");
    expect((await get("agents.network.reached")).value).toContain("x.example.com:443");
    const found = JSON.parse(String((await host.handle({ action: "find", query: "internet access" }, turn, () => true)).body.text)) as { id: string }[];
    expect(found.map((hit) => hit.id)).toContain("agents.network.mode");
  });
});

// Who a release or a withdrawal by the conversation is made as, in the Studio's history (2026-12-27-91).
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

import { botTarget, mcpResource } from "../../shared/resource-grants.ts";
import { createResourceGrants } from "../identity/resource-grants.ts";
import { temporaryIdentity } from "../identity/test-fixtures.ts";
import { personKeyOf } from "../person-key.ts";
import { createMcpShareHost, type McpShareHostDeps } from "./mcp-share-host.ts";

const closes: (() => void)[] = [];
afterEach(() => { for (const close of closes.splice(0)) close(); });

const BOT = { id: "b-fig", name: "Fig" };

function fixture({ inactive = false, broken = false, bots = [] as object[] } = {}) {
  const { db, close } = temporaryIdentity();
  closes.push(close);
  const grants = createResourceGrants(db);
  grants.readGroupsWith({ botIds: () => [BOT.id], lineOf: () => [], nameOf: () => undefined });
  grants.setTargets(mcpResource("erp"), [botTarget(BOT.id)], "cli");
  const asked: string[] = [], made: string[] = [];
  const shareFor = createMcpShareHost({
    store: { bot: () => BOT, bots: bots.length ? bots : [BOT] },
    cfg: { mcpServers: { erp: { type: "http", url: "https://erp.example/mcp", enabled: true } } },
    teamConnections: { turnPerson: () => null, personApps: () => [] },
    mcpServersHost: { cutTakesEffect: () => "now" },
    identity: {
      resourceGrants: grants, org: { read: () => ({ units: new Map() }) },
      people: { permissionsOf: () => new Set(), byKey: () => null, isActive: () => !inactive },
    },
    mandates: () => ({ unattended: () => null, ask: () => ({ kind: "not-unattended" }) }),
    readOutside: () => false,
    turns: { turnActorOf: (threadId: string, generation: string) => `key:${threadId}/${generation}` },
    studio: () => ({
      viewer: (key: string) => { asked.push(key); return { person: key } as never; },
      operations: {
        preview: async () => { if (broken) throw new TypeError("broken"); return { mark: "m" } as never; },
        apply: async (viewer: { person: string }) => { made.push(viewer.person); return { change: "c", undoable: true }; },
      } as never,
    }),
  } as unknown as McpShareHostDeps);
  const share = (generation?: string) => shareFor(BOT as never, "t1", generation, { propose: () => ({ text: "card" }), language: () => undefined });
  return { share, grants, asked, made };
}

describe("who goes without a server released to every bot", () => {
  it("is every bot that is not hidden, named only where everyone who sees the chat may see it", () => {
    const blocking = (id: string, name: string, extra: object = {}) => ({ id, name, mcpServers: [], ...extra });
    const t = fixture({ bots: [blocking("b-kiwi", "Kiwi"), blocking("b-boss", "Boss", { visibility: "admins" }), blocking("b-gone", "Gone", { hidden: true })] });
    t.grants.setTargets(mcpResource("erp"), ["all"], "cli");
    expect(t.share("g1").releaseOf("erp")).toEqual({ releasedTo: ["all"], except: ["Kiwi", "another bot"] });
  });

  it("says nothing of somebody else's own bot, not even in the count", () => {
    const t = fixture({ bots: [{ id: "b-ana", name: "DmzBot", mcpServers: [], defaultBot: { person: "ana@aurora.test" }, visibility: "admins" }] });
    t.grants.setTargets(mcpResource("erp"), ["all"], "cli");
    expect(t.share("g1").releaseOf("erp")).toEqual({ releasedTo: ["all"] });
  });
});

describe("who the Studio's history says made it", () => {
  it("is who the turn acts for, in the conversation", async () => {
    const t = fixture();
    await t.share("g1").act("withdraw", { name: "erp", bots: ["Fig"] });
    expect(t.made).toEqual(["key:t1/g1"]);
  });

  it("is who answered, by their id, on a card", async () => {
    const t = fixture();
    await t.share("g1").act("release_address", {});
    t.grants.setTargets(mcpResource("erp"), [], "cli");
    const share = t.share();
    await share.act("release", { name: "erp", bots: ["Fig"] });
    const hash = await import("node:crypto").then(({ createHash }) => createHash("sha256").update("https://erp.example/mcp").digest("hex"));
    await share.apply({ name: "erp", targetHash: hash, bots: [BOT.id], action: "release" }, "person-bo");
    expect(t.made).toEqual([personKeyOf("person-bo")]);
  });

  it("is nobody who is no longer active: the resource is written as before", async () => {
    const t = fixture({ inactive: true });
    await t.share("g1").act("withdraw", { name: "erp", bots: ["Fig"] });
    expect([t.asked, t.made]).toEqual([[], []]);
    expect(t.grants.list()).toEqual([]);
  });
});

describe("what the map is told a release card would do", () => {
  it("comes without its preview, rather than failing, when reading it breaks", async () => {
    const t = fixture({ broken: true });
    t.grants.setTargets(mcpResource("erp"), [], "cli");
    const targetHash = createHash("sha256").update("https://erp.example/mcp").digest("hex");
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await t.share().seen({ name: "erp", targetHash, bots: [BOT.id], action: "release" }, "person-bo")).toBeNull();
    expect(logged).toHaveBeenCalledWith(expect.stringContaining("broken"));
    logged.mockRestore();
  });
});

// The relocation guard's scan is the only VPS call this route makes; the mocked scan stands in for SSH
// and lets each test mutate the store mid-scan deterministically.
import { rmSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ConnectorScopes } from "../../shared/connector-scopes.ts";
import type { WireBot } from "../../shared/wire.ts";
import { VPS_BOT_ALIAS_CHANGE_ERROR, VPS_BOT_ALIAS_LIFECYCLE_ERROR, VPS_BOT_ALIAS_RESOURCES_ERROR } from "../cloud-backend.ts";
import { DATA_DIR, type AppConfig } from "../config.ts";
import type { ModelSelection, ProviderInstance } from "../contracts.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { Store, type BotRecord } from "../store.ts";
import * as vps from "../vps-computer.ts";
import type { ManagedVpsInventory } from "../vps-computer.ts";
import { stillHeldUnread } from "../host/room-reads.ts";
import { createBotPatchRoutes, type BotPatchRouteDeps } from "./bot-patch.ts";
import { PASS, type RouteContext } from "./table.ts";
import { ownerTestSession } from "../testing/session.ts";

vi.mock("../vps-computer.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../vps-computer.ts")>();
  return { ...actual, listManagedVpsComputers: vi.fn(), vpsLifecycleBusy: vi.fn() };
});

const scan = vi.mocked(vps.listManagedVpsComputers);
const lifecycleBusy = vi.mocked(vps.vpsLifecycleBusy);
const sonnet: ModelSelection = { instanceId: "claude", model: "claude-sonnet-5" };

const emptyInventory = (): ManagedVpsInventory => ({
  configured: true,
  available: true,
  vpsAliases: ["production-vps"],
  problem: null,
  instances: [],
});

beforeEach(() => {
  rmSync(DATA_DIR, { recursive: true, force: true });
  scan.mockReset();
  scan.mockResolvedValue(emptyInventory());
  lifecycleBusy.mockReset();
  lifecycleBusy.mockReturnValue(false);
});

function fixture(extra: Partial<BotPatchRouteDeps> = {}) {
  const store = new Store(() => sonnet);
  const bot = store.createBot({ name: "Scout" });
  const cfg = { vps: { sshAlias: "production-vps" } } as AppConfig;
  const activeVpsThreads = new Set<string>();
  const privateThreads = new Set<string>();
  // Only what a vpsAlias patch touches; any other dependency is absent, and a route that reached for one would throw.
  const deps = {
    store,
    cfg,
    requestedTaskBot: () => null,
    sessions: { isLive: () => true },
    activeVpsThreads,
    wireBot: (record: BotRecord) => record as unknown as WireBot,
    broadcast: () => {},
    audienceChanged: () => {},
    assertTeamComputerChangeIdle: () => {},
    // A member's session may chat with this bot: the level that still can't move it or change what it may do.
    levelOf: () => "chat",
    mainThreadTasks: (botId: string) => store.tasks(botId).filter((task) => !privateThreads.has(task.threadId)),
    activeGroupTurnForBot: () => null,
    ...extra,
  } as unknown as BotPatchRouteDeps;
  const handler = createBotPatchRoutes(deps);
  const patch = async (botId: string, body: Record<string, unknown>, as: { auth?: RequestAuth; headers?: Record<string, string> } = {}) => {
    const sent: Array<{ status: number; body: any }> = [];
    const out = await handler({
      req: { headers: as.headers ?? {} } as unknown as IncomingMessage,
      res: {} as ServerResponse,
      url: new URL(`http://localhost/api/bots/${botId}`),
      path: `/api/bots/${botId}`,
      method: "PATCH",
      auth: as.auth ?? ownerTestSession(),
      json: ((_res: ServerResponse, status: number, response: unknown) => {
        sent.push({ status, body: response });
      }) as RouteContext["json"],
      readBody: (async () => body) as RouteContext["readBody"],
    });
    expect(out).not.toBe(PASS);
    expect(sent).toHaveLength(1);
    return sent[0]!;
  };
  return { store, bot, activeVpsThreads, privateThreads, patch };
}

it("Ipê keeps a picture sent together with a collection choice", async () => {
  const { bot, patch } = fixture({ storedAvatarExists: () => true });
  const avatarId = "estacao-ipe.joca.chef";
  expect((await patch(bot.id, { avatarId, avatarUrl: "/api/attachments/new.png", avatarCrop: "rounded" })).status).toBe(200);
  expect(bot).toMatchObject({ avatarId, avatarUrl: "/api/attachments/new.png", avatarCrop: "rounded", lastImageCrop: "rounded" });
});

it("Ipê rejects invalid changes atomically and restores the exact image after reload", async () => {
  const { bot, patch } = fixture({ storedAvatarExists: () => true });
  const image = { avatarUrl: "/api/attachments/old.gif", avatarCrop: "square", avatarZoom: 2, avatarFocusX: 0.3, avatarFocusY: 0.7 };
  expect((await patch(bot.id, image)).status).toBe(200);
  expect((await patch(bot.id, { avatarId: "unknown", name: "Changed" })).status).toBe(400);
  expect(bot.name).toBe("Scout");
  const avatarId = "estacao-ipe.lupi.mare";
  expect((await patch(bot.id, { avatarId })).status).toBe(200);
  const restored = new Store(() => sonnet);
  const saved = restored.bot(bot.id)!;
  expect(saved).toMatchObject({ ...image, avatarId, avatarCrop: "mascot", lastImageCrop: "square" });
  expect(restored.patchBotProfile(bot.id, { avatarCrop: saved.lastImageCrop })).toMatchObject(image);
  expect(restored.patchBotProfile(bot.id, { avatarUrl: "/api/attachments/next.jpg", avatarCrop: "rounded" })?.lastImageCrop).toBe("rounded");
  expect(restored.patchBotProfile(bot.id, { avatarUrl: undefined })?.lastImageCrop).toBeUndefined();
});

describe("PATCH /api/bots/:id who sees the bot", () => {
  const ANA = personKeyOf("ana"), DIEGO = personKeyOf("diego"), GONE = personKeyOf("gone");
  const person = (permissions: string[]) => ({ kind: "session", session: { id: "s1" }, principal: { permissions: new Set(permissions) } }) as unknown as RequestAuth;

  it("on a server takes people by key, keeps the owner in, and moves the levels with it", async () => {
    const { store, bot, patch } = fixture({ serverPeople: { permissionsOf: () => null, isActive: (key) => key === ANA } });
    store.patchBot(bot.id, { createdBy: DIEGO });
    const manager = { auth: person(["bots.manage"]) };
    expect((await patch(bot.id, { visibility: { people: [ANA] } }, manager)).status).toBe(200);
    expect(store.bot(bot.id)).toMatchObject({ access: { everyone: "none", people: { [ANA]: "chat" } }, visibility: { people: [DIEGO, ANA] } });
    for (const people of [["ana@acme.test"], [GONE]]) expect((await patch(bot.id, { visibility: { people } }, manager)).status).toBe(400);
    expect((await patch(bot.id, { visibility: "admins" }, manager)).status).toBe(200);
    expect(store.bot(bot.id)).toMatchObject({ access: { everyone: "none", people: {} }, visibility: { people: [DIEGO] } });
  });

  it("on a server is refused to the bot's own editor", async () => {
    const { store, bot, patch } = fixture({ serverPeople: { permissionsOf: () => null, isActive: () => true }, levelOf: () => "edit" });
    expect((await patch(bot.id, { visibility: "everyone" }, { auth: person(["bots.create"]) })).status).toBe(403);
    expect(store.bot(bot.id)!.access).toBeUndefined();
  });

});

describe("PATCH /api/bots/:id the bot's own network list (2026-12-14-28)", () => {
  const person = (permissions: string[]) => ({ kind: "session", session: { id: "s1", userId: "u1" }, principal: { permissions: new Set(permissions) } }) as unknown as RequestAuth;

  it("is refused without bots.manage or agents.network, even to the bot's own editor", async () => {
    const changed = vi.fn();
    const { store, bot, patch } = fixture({ levelOf: () => "edit", networkListChanged: changed });
    expect((await patch(bot.id, { networkAllow: ["api.example.com"] }, { auth: person(["bots.create", "bots.trust"]) })).status).toBe(403);
    expect(store.bot(bot.id)).not.toHaveProperty("networkAllow");
    expect(changed).not.toHaveBeenCalled();
  });

  it("is saved, shown on the wire, reported and taken away", async () => {
    const changed = vi.fn();
    const { store, bot, patch } = fixture({ networkListChanged: changed });
    for (const permissions of [["agents.network"], ["bots.manage"]]) {
      const auth = person(permissions);
      expect(await patch(bot.id, { networkAllow: [" API.example.com ", "api.example.com"] }, { auth })).toMatchObject({ status: 200, body: { bot: { networkAllow: ["api.example.com"] } } });
      expect(store.bot(bot.id)!.networkAllow).toEqual(["api.example.com"]);
      expect(changed).toHaveBeenLastCalledWith(auth, expect.objectContaining({ id: bot.id }), [], ["api.example.com"]);
      expect((await patch(bot.id, { networkAllow: [] }, { auth })).status).toBe(200);
      expect(store.bot(bot.id)!.networkAllow).toBeUndefined();
      expect(changed).toHaveBeenLastCalledWith(auth, expect.objectContaining({ id: bot.id }), ["api.example.com"], []);
    }
    expect((await patch(bot.id, { networkAllow: null }, { auth: person(["agents.network"]) })).status).toBe(200);
  });

  it("gives agents.network this field and no other", async () => {
    const { store, bot, patch } = fixture({ levelOf: () => "chat" });
    expect((await patch(bot.id, { networkAllow: ["api.example.com"], name: "Other" }, { auth: person(["agents.network"]) })).status).toBe(403);
    expect(store.bot(bot.id)).toMatchObject({ name: "Scout" });
    expect(store.bot(bot.id)).not.toHaveProperty("networkAllow");
  });

  it.each([["10.0.0.5"], ["localhost"], ["https://example.com/a"], [42], ["a".repeat(301)]])("refuses %j and saves nothing", async (entry) => {
    const { store, bot, patch } = fixture({});
    expect((await patch(bot.id, { networkAllow: ["ok.example.com", entry] }, { auth: person(["bots.manage"]) })).status).toBe(400);
    expect((await patch(bot.id, { networkAllow: "ok.example.com" }, { auth: person(["bots.manage"]) })).status).toBe(400);
    expect(store.bot(bot.id)).not.toHaveProperty("networkAllow");
  });
});

describe("PATCH /api/bots/:id memory model", () => {
  it("saves a model from the bot's OpenRouter connection and restores Automatic on null", async () => {
    const memoryModel = { instanceId: "router", model: "vendor/memory" };
    const provider = { openRouter: true, enabled: true, models: { options: [{ id: memoryModel.model }] } } as ProviderInstance;
    const { store, bot, patch } = fixture({ registry: { get: () => provider } });
    const chatModel = { instanceId: "router", model: "vendor/chat" };
    store.patchBot(bot.id, { modelSelection: chatModel });

    expect((await patch(bot.id, { memoryModel: { ...memoryModel, instanceId: "other" } })).status).toBe(400);
    expect((await patch(bot.id, { memoryModel: { ...memoryModel, model: "vendor/unknown" } })).status).toBe(400);
    expect(await patch(bot.id, { memoryModel })).toMatchObject({ status: 200, body: { bot: { modelSelection: chatModel, memoryModel } } });
    expect(new Store(() => sonnet).bot(bot.id)?.memoryModel).toEqual(memoryModel);
    expect((await patch(bot.id, { memoryModel: null })).status).toBe(200);
    expect(new Store(() => sonnet).bot(bot.id)?.memoryModel).toBeUndefined();
  });
});

describe("PATCH /api/bots/:id image model", () => {
  const chosen = (raw: unknown): { ok: true; selection: ModelSelection } => {
    const row = raw as ModelSelection;
    return { ok: true, selection: { instanceId: row.instanceId, model: row.model } };
  };

  it("saves an image-capable model and clears it with null", async () => {
    const claude = { instanceId: "claude", driverKind: "claudeAgent", enabled: true, adapter: { capabilities: { images: true, nativeImageInput: true } } } as unknown as ProviderInstance;
    const codex = { instanceId: "codex", driverKind: "codex", enabled: true, adapter: { capabilities: { images: true, nativeImageInput: true } } } as unknown as ProviderInstance;
    const { store, bot, patch } = fixture({
      registry: { get: (id: string) => id === "claude" ? claude : id === "codex" ? codex : null },
      checkedModelSelection: chosen,
      supportsApprovalMode: () => true,
    } as unknown as Partial<BotPatchRouteDeps>);

    const saved = await patch(bot.id, { imageModelSelection: { instanceId: "codex", model: "gpt-6" } });
    expect(saved.status).toBe(200);
    expect(store.bot(bot.id)?.imageModelSelection).toEqual({ instanceId: "codex", model: "gpt-6" });

    expect((await patch(bot.id, { imageModelSelection: null })).status).toBe(200);
    expect(store.bot(bot.id)?.imageModelSelection).toBeUndefined();
  });

  it("refuses an engine that never receives images", async () => {
    const claude = { instanceId: "claude", driverKind: "claudeAgent", enabled: true, adapter: { capabilities: { images: true, nativeImageInput: true } } } as unknown as ProviderInstance;
    const textOnly = { instanceId: "text", driverKind: "claudeAgent", enabled: true, adapter: { capabilities: { images: true } } } as unknown as ProviderInstance;
    const { store, bot, patch } = fixture({
      registry: { get: (id: string) => id === "claude" ? claude : id === "text" ? textOnly : null },
      checkedModelSelection: chosen,
      supportsApprovalMode: () => true,
    } as unknown as Partial<BotPatchRouteDeps>);

    expect(await patch(bot.id, { imageModelSelection: { instanceId: "text", model: "claude-sonnet-5" } }))
      .toEqual({ status: 400, body: { error: "This AI cannot receive images." } });
    expect(store.bot(bot.id)?.imageModelSelection).toBeUndefined();
  });

  it("reuses the backup compatibility rule for workspace and tools", async () => {
    const claude = { instanceId: "claude", driverKind: "claudeAgent", enabled: true, adapter: { capabilities: { images: true, nativeImageInput: true, composioMcp: true } } } as unknown as ProviderInstance;
    const openai = { instanceId: "openai", driverKind: "openai-compat", enabled: true, adapter: { capabilities: { images: true, nativeImageInput: true } } } as unknown as ProviderInstance;
    const { bot, patch } = fixture({
      registry: { get: (id: string) => id === "claude" ? claude : id === "openai" ? openai : null },
      checkedModelSelection: chosen,
      supportsApprovalMode: () => true,
    } as unknown as Partial<BotPatchRouteDeps>);

    expect(await patch(bot.id, { imageModelSelection: { instanceId: "openai", model: "gpt-5" } }))
      .toEqual({ status: 400, body: { error: "This backup can't continue work in the same project folder (chat-only model)." } });
  });

  it("refuses an image engine that cannot hold the bot's approval level", async () => {
    const claude = { instanceId: "claude", driverKind: "claudeAgent", enabled: true, adapter: { capabilities: { images: true, nativeImageInput: true } } } as unknown as ProviderInstance;
    const codex = { instanceId: "codex", driverKind: "codex", enabled: true, adapter: { capabilities: { images: true, nativeImageInput: true } } } as unknown as ProviderInstance;
    const { bot, patch } = fixture({
      registry: { get: (id: string) => id === "claude" ? claude : id === "codex" ? codex : null },
      checkedModelSelection: chosen,
      supportsApprovalMode: () => false,
    } as unknown as Partial<BotPatchRouteDeps>);

    expect(await patch(bot.id, { imageModelSelection: { instanceId: "codex", model: "gpt-6" } }))
      .toEqual({ status: 400, body: { error: "This image AI does not support this bot's approval level." } });
  });

  it("stores nothing when the image model is the main one", async () => {
    const claude = { instanceId: "claude", driverKind: "claudeAgent", enabled: true, adapter: { capabilities: { images: true, nativeImageInput: true } } } as unknown as ProviderInstance;
    const { store, bot, patch } = fixture({
      registry: { get: () => claude },
      checkedModelSelection: chosen,
      supportsApprovalMode: () => true,
    } as unknown as Partial<BotPatchRouteDeps>);

    expect((await patch(bot.id, { imageModelSelection: { instanceId: "claude", model: "claude-sonnet-5" } })).status).toBe(200);
    expect(store.bot(bot.id)?.imageModelSelection).toBeUndefined();
  });
});

describe("PATCH /api/bots/:id vpsAlias relocation guard", () => {
  it("skips the guard when pinning a bot to the host it already uses", async () => {
    const { bot, patch } = fixture();

    const pinned = await patch(bot.id, { vpsAlias: "production-vps" });

    expect(pinned.status).toBe(200);
    expect(pinned.body.bot.vpsAlias).toBe("production-vps");
    expect(scan).not.toHaveBeenCalled();
  });

  it("skips the guard when clearing an override equal to the default", async () => {
    const { store, bot, patch } = fixture();
    store.patchBot(bot.id, { vpsAlias: "production-vps" });

    const cleared = await patch(bot.id, { vpsAlias: null });

    expect(cleared.status).toBe(200);
    expect(cleared.body.bot.vpsAlias).toBeUndefined();
    expect(scan).not.toHaveBeenCalled();
  });

  it("still scans a real move and refuses a busy bot before scanning", async () => {
    const { store, bot, patch } = fixture();

    const moved = await patch(bot.id, { vpsAlias: "gamma-vps" });

    expect(moved.status).toBe(200);
    expect(moved.body.bot.vpsAlias).toBe("gamma-vps");
    expect(moved.body.notice).toBeUndefined();
    expect(scan).toHaveBeenCalledTimes(1);
    expect(scan.mock.calls[0]?.[0]).toEqual({ vps: { sshAlias: "production-vps" } });

    store.patchBot(bot.id, { busy: true });
    const refused = await patch(bot.id, { vpsAlias: "delta-vps" });

    expect(refused.status).toBe(409);
    expect(refused.body.error).toBe(VPS_BOT_ALIAS_CHANGE_ERROR);
    expect(scan).toHaveBeenCalledTimes(1);
    expect(store.bot(bot.id)?.vpsAlias).toBe("gamma-vps");
  });

  it("moves a bot off a server that cannot be reached, and says what may be left there", async () => {
    const { store, bot, patch } = fixture();
    scan.mockResolvedValue({
      ...emptyInventory(),
      available: false,
      problem: "Docker over SSH could not list managed computers on production-vps: ssh: Could not resolve hostname production-vps",
    });

    const moved = await patch(bot.id, { vpsAlias: "gamma-vps" });

    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    expect(store.bot(bot.id)?.vpsAlias).toBe("gamma-vps");
    expect(moved.body.notice).toContain("production-vps could not be reached");
    expect(moved.body.notice).toContain(`docker -H ssh://production-vps rm -f ${vps.vpsContainerName(bot.id)}`);
  });

  it("never lets a member's session choose a bot's server", async () => {
    const { store, bot, patch } = fixture();
    const member = { kind: "session", via: "bearer", session: { id: "s", label: "Laptop", } } as unknown as RequestAuth;

    const fromMember = await patch(bot.id, { vpsAlias: "gamma-vps" }, { auth: member });

    expect(fromMember.status).toBe(403);
    expect(fromMember.body.error).toMatch(/not "vpsAlias"/);
    expect(scan).not.toHaveBeenCalled();
    expect(store.bot(bot.id)?.vpsAlias).toBeUndefined();
  });

  it("still refuses the move while the bot's computer lives on the old server", async () => {
    const { bot, patch } = fixture();
    scan.mockResolvedValue({
      ...emptyInventory(),
      instances: [{
        name: vps.vpsContainerName(bot.id),
        state: "running",
        vpsAlias: "production-vps",
        ownerBotId: bot.id,
        ownerName: bot.name,
        orphaned: false,
        inUse: false,
      }],
    });

    const blocked = await patch(bot.id, { vpsAlias: "gamma-vps" });

    expect(blocked.status).toBe(409);
    expect(blocked.body.error).toBe(VPS_BOT_ALIAS_RESOURCES_ERROR);
  });

  it("refuses while a VPS computer action is still running, before or during the scan", async () => {
    const { store, bot, patch } = fixture();
    lifecycleBusy.mockReturnValue(true);

    const before = await patch(bot.id, { vpsAlias: "gamma-vps" });

    expect(before.status).toBe(409);
    expect(before.body.error).toBe(VPS_BOT_ALIAS_LIFECYCLE_ERROR);
    expect(scan).not.toHaveBeenCalled();

    lifecycleBusy.mockReturnValue(false);
    scan.mockImplementation(async () => {
      lifecycleBusy.mockReturnValue(true);
      return emptyInventory();
    });
    const during = await patch(bot.id, { vpsAlias: "gamma-vps" });

    expect(during.status).toBe(409);
    expect(scan).toHaveBeenCalledTimes(1);
    expect(store.bot(bot.id)?.vpsAlias).toBeUndefined();
  });

  it("rescans when the stored alias changes mid-scan", async () => {
    const { store, bot, patch } = fixture();
    scan.mockImplementationOnce(async () => {
      store.patchBot(bot.id, { vpsAlias: "delta-vps" });
      return emptyInventory();
    });

    const moved = await patch(bot.id, { vpsAlias: "gamma-vps" });

    expect(moved.status).toBe(200);
    expect(scan).toHaveBeenCalledTimes(2);
    expect(store.bot(bot.id)?.vpsAlias).toBe("gamma-vps");
  });

  it("refuses when a turn starts mid-scan and keeps the stored alias", async () => {
    const { store, bot, activeVpsThreads, patch } = fixture();
    scan.mockImplementationOnce(async () => {
      store.patchBot(bot.id, { busy: true });
      activeVpsThreads.add(bot.id);
      return emptyInventory();
    });

    const refused = await patch(bot.id, { vpsAlias: "gamma-vps" });

    expect(refused.status).toBe(409);
    expect(refused.body.error).toBe(VPS_BOT_ALIAS_CHANGE_ERROR);
    expect(store.bot(bot.id)?.vpsAlias).toBeUndefined();
  });

  it("gives up after three unstable attempts", async () => {
    const { store, bot, patch } = fixture();
    let flip = false;
    scan.mockImplementation(async () => {
      flip = !flip;
      store.patchBot(bot.id, { vpsAlias: flip ? "delta-vps" : "epsilon-vps" });
      return emptyInventory();
    });

    const refused = await patch(bot.id, { vpsAlias: "gamma-vps" });

    expect(refused.status).toBe(409);
    expect(refused.body.error).toBe(VPS_BOT_ALIAS_CHANGE_ERROR);
    expect(scan).toHaveBeenCalledTimes(3);
  });

  it("notifies vpsServerSwitched only when a committed patch changes the resolved SSH alias", async () => {
    const switched: Array<string | undefined> = [];
    const { store, bot, patch } = fixture({
      vpsServerSwitched: (updated) => { switched.push(updated.vpsAlias); },
    });

    expect((await patch(bot.id, { vpsAlias: "production-vps" })).status).toBe(200);
    expect((await patch(bot.id, { vpsAlias: null })).status).toBe(200);
    expect(switched).toEqual([]);

    expect((await patch(bot.id, { vpsAlias: "gamma-vps" })).status).toBe(200);
    expect(switched).toEqual(["gamma-vps"]);

    scan.mockResolvedValueOnce({
      ...emptyInventory(),
      instances: [{
        name: vps.vpsContainerName(bot.id),
        state: "running",
        vpsAlias: "gamma-vps",
        ownerBotId: bot.id,
        ownerName: bot.name,
        orphaned: false,
        inUse: false,
      }],
    });
    expect((await patch(bot.id, { vpsAlias: "delta-vps" })).status).toBe(409);
    expect((await patch(bot.id, { vpsAlias: "delta-vps", toolsOff: ["browser"] })).status).toBe(400);
    store.patchBot(bot.id, { busy: true });
    expect((await patch(bot.id, { vpsAlias: "delta-vps" })).status).toBe(409);
    expect(switched).toEqual(["gamma-vps"]);

    store.patchBot(bot.id, { busy: false });
    expect((await patch(bot.id, { vpsAlias: null })).status).toBe(200);
    expect(switched).toEqual(["gamma-vps", undefined]);
  });
  it("notifies vpsServerSwitched for a committed alias even when the profile save that follows throws", async () => {
    const switched: Array<string | undefined> = [];
    const { store, bot, patch } = fixture({
      vpsServerSwitched: (updated) => { switched.push(updated.vpsAlias); },
    });
    vi.spyOn(store, "patchBotProfile").mockImplementation(() => { throw new Error("saveBots failed"); });

    await expect(patch(bot.id, { vpsAlias: "gamma-vps", soul: "New instructions" })).rejects.toThrow("saveBots failed");
    expect(store.bot(bot.id)?.vpsAlias).toBe("gamma-vps");
    expect(switched).toEqual(["gamma-vps"]);
  });
});

describe("PATCH /api/bots/:id defaultBot: null", () => {
  it("demotes a hidden DmzBot to a regular bot that shows in the sidebar again", async () => {
    const { store, bot, patch } = fixture();
    store.patchBot(bot.id, { defaultBot: {}, sidebarHidden: true });
    expect((await patch(bot.id, { defaultBot: null })).status).toBe(200);
    expect(store.bot(bot.id)?.defaultBot).toBeUndefined();
    expect(store.bot(bot.id)?.sidebarHidden).toBeUndefined();
  });
});

describe("PATCH /api/bots/:id toolsOff", () => {
  it("stores known groups once each in one order, clears them with null or an empty list, and refuses anything else", async () => {
    const { store, bot, patch } = fixture();
    expect((await patch(bot.id, { toolsOff: ["pages", "automations", "data", "pages"] })).status).toBe(200);
    expect(store.bot(bot.id)?.toolsOff).toEqual(["data", "pages", "automations"]);
    const refused = await patch(bot.id, { toolsOff: ["browser"] });
    expect(refused.status).toBe(400);
    expect(refused.body.error).toBe("toolsOff must be a list of data, pages, automations, teamwork, conversations, skill-authoring, setup, credentials, cards, images, voice, email, research, files, web, subagents");
    for (const toolsOff of ["pages", ["meetings"], ["memory"], ["mcp:crm"]]) expect((await patch(bot.id, { toolsOff })).status, String(toolsOff)).toBe(400);
    expect((await patch(bot.id, { toolsOff: ["pages", "memory"] })).body.error).toContain("toolsOff must be a list of data, pages");
    expect(store.bot(bot.id)?.toolsOff).toEqual(["data", "pages", "automations"]);
    expect((await patch(bot.id, { toolsOff: [] })).status).toBe(200);
    expect(store.bot(bot.id)?.toolsOff).toBeUndefined();
    await patch(bot.id, { toolsOff: ["data"] });
    expect((await patch(bot.id, { toolsOff: null })).status).toBe(200);
    expect(store.bot(bot.id)?.toolsOff).toBeUndefined();
  });
});

describe("PATCH /api/bots/:id capabilityProfile and toolsOn", () => {
  it("ties a bot to a ready-made profile and lets it go, with the exceptions it had", async () => {
    const { store, bot, patch } = fixture();
    expect((await patch(bot.id, { capabilityProfile: "analyst", toolsOn: ["voice", "data", "voice"] })).status).toBe(200);
    expect(store.bot(bot.id)).toMatchObject({ capabilityProfile: "analyst", toolsOn: ["data", "voice"] });
    expect(new Store(() => sonnet).bot(bot.id)).toMatchObject({ capabilityProfile: "analyst", toolsOn: ["data", "voice"] });
    expect((await patch(bot.id, { capabilityProfile: "chief" })).status).toBe(200);
    expect(store.bot(bot.id)?.toolsOn, "another profile keeps the exceptions").toEqual(["data", "voice"]);
    expect((await patch(bot.id, { capabilityProfile: null })).status).toBe(200);
    expect(store.bot(bot.id)?.capabilityProfile).toBeUndefined();
    expect(store.bot(bot.id)?.toolsOn).toBeUndefined();
  });

  it("refuses a profile or an exception there is not", async () => {
    const { store, bot, patch } = fixture();
    for (const body of [{ capabilityProfile: "mine" }, { capabilityProfile: 1 }, { toolsOn: "voice" }, { toolsOn: ["browser"] }, { toolsOn: ["memory"] }, { toolsOn: ["mcp:crm"] }]) expect((await patch(bot.id, body)).status, JSON.stringify(body)).toBe(400);
    expect(store.bot(bot.id)?.capabilityProfile).toBeUndefined();
    expect(store.bot(bot.id)?.toolsOn).toBeUndefined();
  });
});

describe("PATCH /api/bots/:id lightPeerTurns", () => {
  it("is off when absent, saves true and false, and refuses anything but a boolean", async () => {
    const { store, bot, patch } = fixture();
    expect(store.bot(bot.id)?.lightPeerTurns).toBeUndefined();
    const saved = await patch(bot.id, { lightPeerTurns: true });
    expect(saved.status).toBe(200);
    expect(saved.body.bot.lightPeerTurns).toBe(true);
    expect(store.bot(bot.id)?.lightPeerTurns).toBe(true);
    const refused = await patch(bot.id, { lightPeerTurns: "sim" });
    expect(refused.status).toBe(400);
    expect(refused.body.error).toBe("lightPeerTurns must be true or false");
    expect(store.bot(bot.id)?.lightPeerTurns).toBe(true);
    expect((await patch(bot.id, { lightPeerTurns: false })).status).toBe(200);
    expect(store.bot(bot.id)?.lightPeerTurns).toBe(false);
  });

  it("closes the bot's live consult conversations when its choice or its instance changes, and only then", async () => {
    const { store, bot, patch } = fixture({ threadBusy: () => false, requestedTaskBot: (id: string) => store.bot(id), checkedModelSelection: (selection: ModelSelection) => ({ ok: true, selection }) } as never);
    const peer = store.createBot({ name: "Redatora" });
    const consult = () => store.createTask(bot.id, "@Redatora · consult", false, undefined,
      { botId: peer.id, name: peer.name, threadId: "peer-chat", kind: "consult", at: 1 }, undefined, { instanceId: "claude", model: "claude-haiku-5-5" })!;
    const closed = (threadId: string) => store.taskByThread(bot.id, threadId)?.closedBy;
    await patch(bot.id, { lightPeerTurns: true });
    const kept = consult();
    expect((await patch(bot.id, { lightPeerTurns: true, name: "Contador" })).status).toBe(200);
    expect(closed(kept.threadId)).toBeUndefined();
    await patch(bot.id, { lightPeerTurns: false });
    expect(closed(kept.threadId)).toMatchObject({ botId: peer.id });
    const onOther = consult();
    expect((await patch(bot.id, { threadId: bot.threadId, modelSelection: { instanceId: "codex", model: "gpt-5.5" } })).status).toBe(200);
    expect(closed(onOther.threadId)).toMatchObject({ botId: peer.id });
  });
});

describe("PATCH /api/bots/:id voicePlaybackRate", () => {
  it("saves a supported per-bot speed, rejects unsupported speeds, and clears back to workspace", async () => {
    const { store, bot, patch } = fixture();
    const saved = await patch(bot.id, { voicePlaybackRate: 1.5 });
    expect(saved.status).toBe(200);
    expect(saved.body.bot.voicePlaybackRate).toBe(1.5);
    expect(store.bot(bot.id)?.voicePlaybackRate).toBe(1.5);

    expect((await patch(bot.id, { voicePlaybackRate: 1.1 })).status).toBe(400);
    expect(store.bot(bot.id)?.voicePlaybackRate).toBe(1.5);
    expect((await patch(bot.id, { voicePlaybackRate: null })).status).toBe(200);
    expect(store.bot(bot.id)?.voicePlaybackRate).toBeUndefined();
  });
});

describe("PATCH /api/bots/:id liveVoice", () => {
  it.each(["nuri", "juni", "flitz", "brise", "sillage", "nira", "harema", "shida", "noeul"])("saves %s as the bot's Live call voice", async (liveVoice) => {
    const { store, bot, patch } = fixture();
    const response = await patch(bot.id, { liveVoice });
    expect(response.status).toBe(200);
    expect(response.body.bot.liveVoice).toBe(liveVoice);
    expect(store.bot(bot.id)?.liveVoice).toBe(liveVoice);
  });

  it("gives one bot its own Live call voice, leaves the others on the app's, clears it, and refuses a voice that is not a Live one", async () => {
    const { store, bot, patch } = fixture();
    const other = store.createBot({ name: "Echo" });
    expect((await patch(bot.id, { liveVoice: "cedar" })).status).toBe(200);
    expect(store.bot(bot.id)?.liveVoice).toBe("cedar");
    expect(store.bot(other.id)?.liveVoice).toBeUndefined();
    expect((await patch(bot.id, { liveVoice: "Kore" })).status).toBe(200);
    expect(store.bot(bot.id)?.liveVoice).toBe("Kore");
    for (const liveVoice of ["robot", "kore", 7, "cedar ".repeat(3)]) {
      const refused = await patch(bot.id, { liveVoice });
      expect(refused.status, String(liveVoice)).toBe(400);
      expect(refused.body.error).toBe("liveVoice must be a GPT-Live or Gemini Live voice, or empty");
    }
    expect(store.bot(bot.id)?.liveVoice).toBe("Kore");
    expect((await patch(bot.id, { liveVoice: "" })).status).toBe(200);
    expect(store.bot(bot.id)?.liveVoice).toBeUndefined();
    await patch(bot.id, { liveVoice: "ash" });
    expect((await patch(bot.id, { liveVoice: null })).status).toBe(200);
    expect(store.bot(bot.id)?.liveVoice).toBeUndefined();
  });
});

describe("PATCH /api/bots/:id alwaysAllow", () => {
  it("stores the list once each, and refuses a list over the limit instead of cutting it", async () => {
    const { store, bot, patch } = fixture();
    const keys = Array.from({ length: 200 }, (_, i) => `tool_${i}`);
    expect((await patch(bot.id, { alwaysAllow: [...keys, keys[0]] })).status).toBe(200);
    expect(store.bot(bot.id)?.alwaysAllow).toEqual(keys);
    const refused = await patch(bot.id, { alwaysAllow: [...keys, "tool_200"] });
    expect(refused.status).toBe(400);
    expect(refused.body.errorKey).toBe("serverError.bot.alwaysAllowFull");
    expect(store.bot(bot.id)?.alwaysAllow).toEqual(keys);
  });
});

describe("PATCH /api/bots/:id while the bot works", () => {
  const owner = { headers: { origin: "http://localhost:5173" } };

  it("saves MCP servers and tool selection for the next turn, widened or narrowed, while the bot works", async () => {
    const { store, bot, patch } = fixture();
    store.patchBot(bot.id, { mcpServers: ["notes"], busy: true });

    const added = await patch(bot.id, { mcpServers: ["notes", "docs"] }, owner);
    const narrowed = await patch(bot.id, { mcpServers: ["docs"] });
    const scoped = await patch(bot.id, { toolScope: { deny: ["mcp:docs:delete"] } });

    expect([added.status, narrowed.status, scoped.status]).toEqual([200, 200, 200]);
    expect(store.bot(bot.id)?.mcpServers).toEqual(["docs"]);
    expect(store.bot(bot.id)?.toolScope).toEqual({ deny: ["mcp:docs:delete"] });
  });
});

describe("PATCH /api/bots/:id MCP servers", () => {
  const owner = { headers: { origin: "http://localhost:5173" } };
  const names = (count: number) => Array.from({ length: count }, (_, i) => `server${i}`);

  it("saves more than 20 servers, up to as many as the install holds", async () => {
    const { store, bot, patch } = fixture();

    expect((await patch(bot.id, { mcpServers: names(30) }, owner)).status).toBe(200);
    expect(store.bot(bot.id)?.mcpServers).toHaveLength(30);
    expect((await patch(bot.id, { mcpServers: names(100) }, owner)).status).toBe(200);
    expect(await patch(bot.id, { mcpServers: names(101) }, owner)).toEqual({ status: 400, body: { error: "Select at most 100 MCP servers." } });
    expect(store.bot(bot.id)?.mcpServers).toHaveLength(100);
  });
});

describe("PATCH /api/bots/:id connectorScopes", () => {
  it("lets a signed-in session widen and narrow while another bot works in a room", async () => {
    let roomBotId = "";
    const { store, bot, patch } = fixture({
      activeGroupTurnForBot: (botId: string) => (botId === roomBotId ? { group: {} as never, threadId: "room-thread" } : null),
    });
    roomBotId = store.createBot({ name: "Room worker" }).id;
    const firstAndSecond: ConnectorScopes = { apps: { gmail: "read" }, accounts: { gmail: ["first", "second"] } };
    const firstOnly: ConnectorScopes = { apps: { gmail: "read" }, accounts: { gmail: ["first"] } };
    store.patchBot(bot.id, { connectorScopes: firstAndSecond });

    const widened = await patch(bot.id, { connectorScopes: { apps: { gmail: "read" }, accounts: { gmail: ["first", "second", "third"] } } });

    expect(widened.status).toBe(200);
    expect(store.bot(bot.id)?.connectorScopes).toEqual({ apps: { gmail: "read" }, accounts: { gmail: ["first", "second", "third"] } });

    const narrowed = await patch(bot.id, { connectorScopes: firstOnly });

    expect(narrowed.status).toBe(200);
    expect(store.bot(bot.id)?.connectorScopes).toEqual(firstOnly);
  });
});

describe("PATCH /api/bots/:id mainThreadChoice", () => {
  it("stores the conversation the person chose, clears it with null, and refuses a routine run or another bot's thread", async () => {
    const { store, bot, patch } = fixture();
    const chosen = store.createTask(bot.id, "Chosen", false)!;
    const run = store.createTask(bot.id, "Run", false)!;
    store.patchTask(bot.id, run.threadId, { routineRunId: "run-1" });
    const other = store.createBot({ name: "Other" });

    expect((await patch(bot.id, { mainThreadChoice: chosen.threadId })).status).toBe(200);
    expect(store.bot(bot.id)?.mainThreadChoice).toBe(chosen.threadId);

    for (const refused of [run.threadId, other.threadId, "missing", 7]) {
      expect((await patch(bot.id, { mainThreadChoice: refused })).status).toBe(400);
    }
    expect(store.bot(bot.id)?.mainThreadChoice).toBe(chosen.threadId);

    expect((await patch(bot.id, { mainThreadChoice: null })).status).toBe(200);
    expect(store.bot(bot.id)?.mainThreadChoice).toBeUndefined();
  });

  it("refuses a conversation the main-thread resolver can't pick, the same way as an unknown id", async () => {
    const { store, bot, patch, privateThreads } = fixture();
    const hidden = store.createTask(bot.id, "Private", false)!;
    privateThreads.add(hidden.threadId);
    const refused = await patch(bot.id, { mainThreadChoice: hidden.threadId });
    const unknown = await patch(bot.id, { mainThreadChoice: "missing" });
    expect(refused).toEqual(unknown);
    expect(refused.status).toBe(400);
    expect(store.bot(bot.id)?.mainThreadChoice).toBeUndefined();
  });

  it("refuses a client session", async () => {
    const { store, bot, patch } = fixture();
    const client = await patch(bot.id, { mainThreadChoice: bot.threadId }, { auth: { kind: "session", via: "bearer", session: { id: "s-member", email: "member@example.com", label: "Front desk" } } as unknown as RequestAuth });
    expect(client.status).toBe(403);
    expect(store.bot(bot.id)?.mainThreadChoice).toBeUndefined();
  });
});

describe("PATCH /api/bots/:id unread", () => {
  it("holds a mark made right after a reply was inserted mid-history, until a reply written later comes", async () => {
    const { store, bot, patch } = fixture();
    const first = store.appendMessage(bot.threadId, { role: "bot", kind: "text", text: "First answer." });
    store.appendMessage(bot.threadId, { role: "user", kind: "text", text: "Thanks.", at: 1 });
    store.insertMessageAfter(bot.threadId, first.id, { role: "bot", kind: "text", text: "A late note under the first answer." });
    expect((await patch(bot.id, { unread: true })).status).toBe(200);
    const held = () => stillHeldUnread(store.activePath(bot.threadId), store.taskByThread(bot.id, bot.threadId)?.heldUnread, store.messagesFor(bot.threadId));
    expect(held(), "the inserted reply was there when the person marked").toBe(true);
    store.appendMessage(bot.threadId, { role: "bot", kind: "text", text: "A new answer.", at: 0 });
    expect(store.taskByThread(bot.id, bot.threadId)?.heldUnread, "a reply written after it ends it, whatever its clock").toBeUndefined();
  });

  it("marks the open main conversation, not a routine run on screen", async () => {
    const { store, bot, patch } = fixture();
    const openThreadId = bot.threadId;
    const routine = store.createTask(bot.id, "Daily check", true)!;
    store.patchTask(bot.id, routine.threadId, { routineRunId: "run-1", unread: false });
    expect(store.bot(bot.id)!.threadId).toBe(routine.threadId);
    expect((await patch(bot.id, { unread: true })).status).toBe(200);
    expect(store.taskByThread(bot.id, routine.threadId)?.unread).toBe(false);
    expect(store.taskByThread(bot.id, openThreadId)?.unread).toBe(true);
    expect(store.taskByThread(bot.id, openThreadId)?.heldUnread).toBeDefined();
    expect(store.bot(bot.id)?.unread).toBe(true);
  });
});

describe("PATCH /api/bots/:id memoryLearnAboutMe", () => {
  it("saves the switch for learning into About me only as true or false, and leaves what was saved on a bad value", async () => {
    const { store, bot, patch } = fixture();
    expect(store.bot(bot.id)?.memoryLearnAboutMe).toBeUndefined();
    expect((await patch(bot.id, { memoryLearnAboutMe: false })).status).toBe(200);
    expect(store.bot(bot.id)?.memoryLearnAboutMe).toBe(false);
    expect((await patch(bot.id, { memoryLearnAboutMe: "off" })).status).toBe(400);
    expect(store.bot(bot.id)?.memoryLearnAboutMe).toBe(false);
    expect((await patch(bot.id, { memoryLearnAboutMe: true })).status).toBe(200);
    expect(store.bot(bot.id)?.memoryLearnAboutMe).toBe(true);
  });
});

describe("PATCH /api/bots/:id fallback", () => {
  it("checks a backup's reasoning as a model choice is checked, saves what that check returns, and passes plain rows as before", async () => {
    const engine = { instanceId: "codex", driverKind: "codex", enabled: true, adapter: { capabilities: {} } } as unknown as ProviderInstance;
    const checkedModelSelection = vi.fn((raw: unknown) => {
      const row = raw as ModelSelection;
      return row.effort === ("turbo" as never)
        ? { ok: false as const, status: 400, error: `effort "turbo" is not recognized` }
        : { ok: true as const, selection: { instanceId: row.instanceId, model: row.model.trim(), ...(row.effort ? { effort: row.effort } : {}), ...(row.variant ? { variant: row.variant } : {}) } };
    });
    const { store, bot, patch } = fixture({ registry: { get: () => engine }, checkedModelSelection } as unknown as Partial<BotPatchRouteDeps>);

    const refused = await patch(bot.id, { fallback: [{ instanceId: "codex", model: "gpt-6", effort: "turbo" }] });
    expect(refused.status).toBe(400);
    expect(store.bot(bot.id)?.fallback).toBeUndefined();

    const saved = await patch(bot.id, { fallback: [
      { instanceId: "codex", model: "gpt-6-mini", effort: "low" },
      { instanceId: "codex", model: "gpt-6", variant: "medium" },
      { instanceId: "codex", model: "gpt-6-nano" },
    ] });
    expect(saved.status).toBe(200);
    expect(store.bot(bot.id)?.fallback).toEqual([
      { instanceId: "codex", model: "gpt-6-mini", effort: "low" },
      { instanceId: "codex", model: "gpt-6", variant: "medium" },
      { instanceId: "codex", model: "gpt-6-nano" },
    ]);
    // A row with no reasoning is saved as it was, without the model check a reasoning choice needs.
    expect(checkedModelSelection).toHaveBeenCalledTimes(3);
  });

  it("refuses a new backup that cannot take over the bot's workspace", async () => {
    const claude = { instanceId: "claude", driverKind: "claudeAgent", enabled: true, adapter: { capabilities: {} } } as unknown as ProviderInstance;
    const openai = { instanceId: "openai", driverKind: "openai-compat", enabled: true, adapter: { capabilities: {} } } as unknown as ProviderInstance;
    const { store, bot, patch } = fixture({ registry: { get: (id: string) => id === "claude" ? claude : id === "openai" ? openai : null } } as unknown as Partial<BotPatchRouteDeps>);

    const refused = await patch(bot.id, { fallback: [{ instanceId: "openai", model: "gpt-5" }] });
    expect(refused).toEqual({ status: 400, body: { error: "This backup can't continue work in the same project folder (chat-only model)." } });
    expect(store.bot(bot.id)?.fallback).toBeUndefined();

    expect((await patch(bot.id, { fallback: [{ instanceId: "claude", model: "claude-haiku-5" }] })).status).toBe(200);
  });

  it("names the chat-only primary when refusing a workspace-capable backup", async () => {
    const openai = { instanceId: "openai", driverKind: "openai-compat", enabled: true, adapter: { capabilities: {} } } as unknown as ProviderInstance;
    const claude = { instanceId: "claude", driverKind: "claudeAgent", enabled: true, adapter: { capabilities: {} } } as unknown as ProviderInstance;
    const { store, bot, patch } = fixture({
      registry: { get: (id: string) => id === "openai" ? openai : id === "claude" ? claude : null },
      checkedModelSelection: (selection: { instanceId: string; model: string }) => ({ ok: true as const, selection }),
    } as unknown as Partial<BotPatchRouteDeps>);
    store.patchBot(bot.id, { modelSelection: { instanceId: "openai", model: "gpt-5" } });

    const refused = await patch(bot.id, { fallback: [{ instanceId: "claude", model: "claude-haiku-5" }] });
    expect(refused).toEqual({
      status: 400,
      body: { error: "This AI can't keep a project folder (chat-only model), so a backup that works in files can't take over." },
    });
  });

  it("refuses a new backup that drops a tool the primary uses", async () => {
    const claude = { instanceId: "claude", driverKind: "claudeAgent", enabled: true, adapter: { capabilities: { composioMcp: true } } } as unknown as ProviderInstance;
    const bare = { instanceId: "other-claude", driverKind: "claudeAgent", enabled: true, adapter: { capabilities: { composioMcp: false } } } as unknown as ProviderInstance;
    const { bot, patch } = fixture({ registry: { get: (id: string) => id === "claude" ? claude : id === "other-claude" ? bare : null } } as unknown as Partial<BotPatchRouteDeps>);

    const refused = await patch(bot.id, { fallback: [{ instanceId: "other-claude", model: "claude-haiku-5" }] });
    expect(refused).toEqual({ status: 400, body: { error: "This backup can't continue work: it lacks this AI's tools or attachments." } });
  });

  it("keeps an already-saved incompatible backup editable", async () => {
    const claude = { instanceId: "claude", driverKind: "claudeAgent", enabled: true, adapter: { capabilities: {} } } as unknown as ProviderInstance;
    const openai = { instanceId: "openai", driverKind: "openai-compat", enabled: true, adapter: { capabilities: {} } } as unknown as ProviderInstance;
    const { store, bot, patch } = fixture({ registry: { get: (id: string) => id === "claude" ? claude : id === "openai" ? openai : null } } as unknown as Partial<BotPatchRouteDeps>);
    store.patchBot(bot.id, { fallback: [{ instanceId: "openai", model: "gpt-5" }] });

    const saved = await patch(bot.id, { fallback: [{ instanceId: "openai", model: "gpt-5" }, { instanceId: "claude", model: "claude-haiku-5" }] });
    expect(saved.status).toBe(200);
    expect(store.bot(bot.id)?.fallback).toEqual([{ instanceId: "openai", model: "gpt-5" }, { instanceId: "claude", model: "claude-haiku-5" }]);
  });
});

describe("PATCH /api/bots/:id This computer vs AI that needs Full access", () => {
  const claude = {
    instanceId: "claude", driverKind: "claudeAgent", enabled: true,
    adapter: { capabilities: { localComputerMcp: true } },
  } as unknown as ProviderInstance;
  const grok = {
    instanceId: "grok-build", driverKind: "grok-build", enabled: true,
    adapter: { capabilities: { localComputerMcp: "full-access" } },
  } as unknown as ProviderInstance;
  const engines = { get: (id: string) => id === "claude" ? claude : id === "grok-build" ? grok : null };
  const chosen = (raw: unknown): { ok: true; selection: ModelSelection } => {
    const row = raw as ModelSelection;
    return { ok: true, selection: { instanceId: row.instanceId, model: row.model } };
  };

  it("keeps a saved This computer through a model or level change, so it is never moved to Auto", async () => {
    const { store, bot, patch } = fixture({
      registry: engines,
      checkedModelSelection: chosen,
      supportsApprovalMode: () => true,
    } as unknown as Partial<BotPatchRouteDeps>);
    store.patchBot(bot.id, { computer: "local", approvalMode: "full", modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } });

    expect((await patch(bot.id, { modelSelection: { instanceId: "grok-build", model: "grok-code" } })).status).toBe(200);
    expect((await patch(bot.id, { approvalMode: "ask" })).status).toBe(200);
    expect(store.bot(bot.id)?.computer).toBe("local");
    expect((await patch(bot.id, { computer: "local" })).status, "still accepted as written").toBe(200);
  });

});

it("no longer takes a department Chief from a change", async () => {
  const { bot, patch } = fixture();
  const reply = await patch(bot.id, { name: "Renamed", chiefOfStaff: true, managedSections: ["Sales"] });
  expect(reply.status).toBe(200);
  expect(bot.name).toBe("Renamed");
  expect(Object.keys(bot).filter((key) => key === "chiefOfStaff" || key === "managedSections")).toEqual([]);
});

describe("PATCH /api/bots/:id how often the bot asks again", () => {
  it("keeps a count and its days, and null goes back to the usual", async () => {
    const { store, bot, patch } = fixture();
    const followUps = { max: 2, days: [2, 5] };
    expect((await patch(bot.id, { followUps })).status).toBe(200);
    expect(store.bot(bot.id)?.followUps).toEqual(followUps);
    expect(new Store(() => sonnet).bot(bot.id)?.followUps).toEqual(followUps);
    expect((await patch(bot.id, { followUps: null })).status).toBe(200);
    expect(store.bot(bot.id)?.followUps).toBeUndefined();
  });

  it.each([{ max: 6, days: [1] }, { max: 2, days: [] }, { max: 2, days: [31] }, { max: 2, days: [1], note: "x" }, 3])("refuses %o and changes nothing", async (followUps) => {
    const { bot, patch } = fixture();
    expect((await patch(bot.id, { followUps, name: "Changed" })).status).toBe(400);
    expect(bot).toMatchObject({ name: "Scout" });
    expect(bot.followUps).toBeUndefined();
  });
});

describe("PATCH /api/bots/:id outbound: null", () => {
  const person = (permissions: string[]) => ({ kind: "session", session: { id: "s1" }, principal: { permissions: new Set(permissions) } }) as unknown as RequestAuth;

  it("takes the bot's own rule away, so its sends follow the approval level again", async () => {
    const { store, bot, patch } = fixture();
    store.patchBot(bot.id, { outbound: { policy: "ask" } });
    expect((await patch(bot.id, { outbound: null }, { auth: person(["bots.manage"]) })).status).toBe(200);
    expect(store.bot(bot.id)!.outbound).toBeUndefined();
    expect((await patch(bot.id, { outbound: "ask" }, { auth: person(["bots.manage"]) })).status).toBe(400);
  });

  // Security invariant: no rule may send freely at Full access, so it is said by who may say `allow`, and nobody else.
  it("is refused to whoever edits the bot without managing it, who may not say allow either", async () => {
    const { store, bot, patch } = fixture({ levelOf: () => "edit" });
    store.patchBot(bot.id, { outbound: { policy: "ask" } });
    for (const outbound of [{ policy: "allow" }, null]) expect((await patch(bot.id, { outbound }, { auth: person(["bots.create"]) })).status).toBe(403);
    expect(store.bot(bot.id)!.outbound).toEqual({ policy: "ask" });
  });
});

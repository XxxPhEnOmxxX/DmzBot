import { botBox } from "../bot-box/box.ts";
import { readUnitReachWith } from "../unit-reach.ts";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import type { AppConfig } from "../config.ts";
import { flushDecisionLog, readDecisions } from "../decision-log.ts";
import { UNDO_STALE } from "../direct-apply.ts";
import type { BotRecord } from "../store.ts";
import { createSidebarFolders } from "../sidebar-folders.ts";
import type { FolderSettingDeps } from "./registry-folders.ts";
import { createAppSettings, WRITE_BUDGET, type TurnOwnerRefusal } from "./host.ts";
import { createSettingsRegistry } from "./registry.ts";
import { watchCards } from "../studio/card-marks.ts";
import { suggestedAddresses } from "../address-suggestions.ts";

const OPENAI_KEY = "sk-live-9f8e7d6c5b4a3210";
const GATEWAY_KEY = "sk-gateway-0a1b2c3d";
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

function fixture(options: { profileOff?: string[]; owner?: boolean; ownerRefusal?: TurnOwnerRefusal; group?: boolean; window?: boolean; pictureRefusal?: string; patchRefusal?: string; patchRefusalFor?: (botId: string) => string | null; emptyRegistryBots?: boolean; tts?: AppConfig["tts"]; server?: { refusal: string | null; asker: string | null; person?: string }; readOutside?: boolean; folders?: FolderSettingDeps; connectFirst?: Parameters<typeof createAppSettings>[0]["connectFirst"]; seesBot?: (person: string, botId: string) => boolean } = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), "app-settings-"));
  dirs.push(dataDir);
  const bots: BotRecord[] = [
    { id: "kiwi", name: "Kiwi", color: "green", threadId: "t-kiwi", approvalMode: "full", section: "Sales", modelSelection: { instanceId: "claude", model: "opus" } } as unknown as BotRecord,
    { id: "clive", name: "Clive", color: "blue", threadId: "t-clive", approvalMode: "ask", modelSelection: { instanceId: "claude", model: "sonnet" }, assignedSkills: ["notes"] } as unknown as BotRecord,
  ];
  const cfg = { language: "en", rooms: { turnTimeoutMinutes: 30 }, mcp: {}, threads: { maxConcurrentPerBot: 3 }, openai: { key: OPENAI_KEY }, anthropic: { url: "https://api.anthropic.com" },
    ...(options.tts ? { tts: options.tts } : {}),
    instances: { "openai-compat-gw": { driver: "openai-compat", displayName: "Gateway", config: { key: GATEWAY_KEY, url: "https://gw.example/v1" } } } } as unknown as AppConfig;
  const engineCalls: unknown[] = [];
  const engines = [{ instanceId: "claude", name: "Claude", working: true }, { instanceId: "openai-compat-gw", name: "Gateway", working: true }];
  const botPatches: Array<{ botId: string; body: Record<string, unknown> }> = [];
  const routeCalls: unknown[] = [];
  const saved: Record<string, unknown>[] = [];
  const messages: Array<Record<string, any>> = [];
  const windowValues = new Map<string, unknown>(options.window === false ? [] : [["appearance.skin", "daylight"]]);
  const store = {
    appendMessage: (threadId: string, message: Record<string, unknown>) => {
      const row = { ...message, id: `m${messages.length + 1}`, threadId };
      messages.push(row);
      return row as never;
    },
    bot: (id: string) => bots.find((bot) => bot.id === id),
    messagesFor: (threadId: string) => messages.filter((message) => message.threadId === threadId) as never,
    patchMessage: (threadId: string, messageId: string, patch: Record<string, unknown>) => {
      const row = messages.find((message) => message.threadId === threadId && message.id === messageId);
      if (row) Object.assign(row, patch);
      return null;
    },
  };
  const credentialCards: Record<string, unknown>[] = [];
  const pictureFiles: { taken: string[]; discarded: string[] } = { taken: [], discarded: [] };
  const entries = createSettingsRegistry({
    cfg: () => cfg,
    saveConfig: async (patch) => {
      if (patch.anthropic && typeof patch.anthropic === "object" && (patch.anthropic as { url?: string }).url === "https://refused.example") return "the provider refused it";
      saved.push(patch);
      Object.assign(cfg, patch);
      return null;
    },
    bots: () => (options.emptyRegistryBots ? [] : bots),
    profileOff: () => (options.profileOff ?? []) as never,
    restoreThreadMode: () => {},
    reorderBots: async (botIds) => { bots.sort((a, b) => botIds.indexOf(a.id) - botIds.indexOf(b.id)); return null; },
    patchBot: async (botId, body) => { const refusal = options.patchRefusal ?? options.patchRefusalFor?.(botId); if (refusal) return refusal; botPatches.push({ botId, body }); Object.assign(bots.find((bot) => bot.id === botId)!, body); return null; },
    call: async (route, method, path, body) => { routeCalls.push({ route, method, path, body }); return null; },
    read: async (_route, path) => (path === "/api/skills-library" ? { skills: [{ name: "notes", enabled: false, everyBot: false }] } : null),
    pinBot: async (botId, pinned) => { (bots.find((bot) => bot.id === botId) as { pinned?: boolean }).pinned = pinned || undefined; return null; },
    credentials: () => cfg,
    window: {
      read: (id) => windowValues.get(id),
      write: (id, value) => { if (!windowValues.size) return "Open DmzBot first; this setting applies in an open page."; windowValues.set(id, value); return null; },
    },
    engines: () => engines,
    addEngine: async (path, body) => {
      engineCalls.push({ add: path, body });
      const instanceId = `openai-compat-${engines.length}`;
      engines.push({ instanceId, name: String(body.displayName), working: true });
      (cfg.instances as Record<string, unknown>)[instanceId] = { driver: "openai-compat", displayName: body.displayName, config: { url: body.url, key: body.key } };
      return null;
    },
    removeEngine: async (instanceId) => { engineCalls.push({ remove: instanceId }); engines.splice(engines.findIndex((engine) => engine.instanceId === instanceId), 1); return null; },
    declarations: { state: () => "missing", save: async () => null },
    ...(options.folders ? { folders: options.folders } : {}),
    ...(options.seesBot ? { seesBot: options.seesBot } : {}),
  });
  const host = createAppSettings({
    store: store as never, dataDir, entries,
    turnOwner: () => (options.owner === false ? null : "owner"),
    ownerRefusal: () => (options.owner === false ? (options.ownerRefusal ?? null) : null),
    ...(options.connectFirst ? { connectFirst: options.connectFirst } : {}),
    ...(options.server ? { server: { refusal: () => options.server!.refusal, asker: () => options.server!.asker, shows: () => true, decidedBy: () => undefined, ownBot: () => null, person: () => options.server!.person ?? options.server!.asker } as never } : {}),
    requestCredential: async (_bot, _threadId, body) => { credentialCards.push(body); return { status: 201, body: { messageId: "secret-1", label: "OpenAI API key" } }; },
    connectorThread: () => ({ group: options.group ? { id: "g", name: "Room" } as never : undefined }),
    language: () => undefined,
    readOutside: () => options.readOutside === true,
    pictures: {
      take: async (_turn, path) => {
        pictureFiles.taken.push(path);
        return options.pictureRefusal ? { refusal: options.pictureRefusal } : { avatarUrl: `/api/attachments/stored-${pictureFiles.taken.length}.png` };
      },
      discard: (avatarUrl) => { pictureFiles.discarded.push(avatarUrl); },
    },
  });
  const turn = { botId: "kiwi", threadId: "t-kiwi", generation: "gen-1" };
  const set = (id: string, value?: unknown, generation = turn.generation) => host.handle({ action: "set", id, ...(value === undefined ? {} : { value }) }, { ...turn, generation });
  const cards = () => messages.filter((message) => message.card?.appSettingRequest);
  /** Undo on the newest applied card. */
  const undo = () => host.undo({ threadId: turn.threadId, requestId: String(cards().at(-1)!.card.requestId) });
  return { host, cfg, saved, messages, cards, credentialCards, windowValues, bots, turn, set, undo, dataDir, engineCalls, botPatches, routeCalls, engines, pictureFiles };
}

describe("a change that switches on what nobody connected", () => {
  it("is answered by the connection's card: nothing is written, and there is nothing to undo", async () => {
    const asked: unknown[] = [];
    const fx = fixture({ connectFirst: async (turn, setting, value) => { asked.push([turn.botId, setting, value]); return { status: 200, body: { ok: true, text: "Nothing changed yet." } }; } });
    expect(await fx.set("bots.tools", JSON.stringify({ botId: "kiwi", turnOn: ["images"] }))).toEqual({ status: 200, body: { ok: true, text: "Nothing changed yet." } });
    expect(asked).toEqual([["kiwi", "bots.tools", { botId: "kiwi", turnOn: ["images"] }]]);
    expect([fx.botPatches, fx.cards()]).toEqual([[], []]);
  });

  it("is made as ever when there is nothing to connect", async () => {
    const fx = fixture({ connectFirst: async () => null });
    expect((await fx.set("bots.tools", JSON.stringify({ botId: "kiwi", turnOn: ["images"] }))).status).toBe(200);
    expect(fx.cards()).toHaveLength(1);
  });
});

describe("reads", () => {
  it("find lists matches with tier, value and where; get adds help and allowed values", async () => {
    const { host, turn } = fixture();
    const found = await host.handle({ action: "find", query: "dark mode" }, turn);
    const hits = JSON.parse(String(found.body.text)) as Array<Record<string, unknown>>;
    expect(hits[0]).toMatchObject({ id: "appearance.skin", tier: "safe", value: "daylight", where: "Settings → Appearance → Theme" });
    const got = await host.handle({ action: "get", id: "rooms.turnTimeoutMinutes" }, turn);
    expect(JSON.parse(String(got.body.text))).toMatchObject({ id: "rooms.turnTimeoutMinutes", value: "30", allowed: "1 to 1440 minutes", change: "set applies at once, with Undo on the card" });
  });

  it("names the per-bot connected apps switch as the bot panel does, so find reaches it by those words", async () => {
    const { host, turn } = fixture();
    const found = JSON.parse(String((await host.handle({ action: "find", query: "connected apps" }, turn)).body.text)) as Array<{ id: string }>;
    expect(found.map((hit) => hit.id)).toContain("bots.settings");
    const got = JSON.parse(String((await host.handle({ action: "get", id: "bots.settings" }, turn)).body.text)) as { help: string };
    expect(got.help).toContain("connected apps");
    expect(got.help).not.toContain("Composio apps");
  });

  it("names real places only: find falls back to where a thing is, places lists them all", async () => {
    const { host, turn } = fixture();
    const owner = await host.handle({ action: "get", id: "people.signIn" }, turn);
    expect(JSON.parse(String(owner.body.text))).toMatchObject({ where: expect.stringContaining("Settings → People → Members"), change: expect.stringContaining("only the person, in Settings → People → Members") });
    const none = await host.handle({ action: "find", query: "invoice" }, turn);
    expect(none.body.text).toMatch(/^No setting you can change matches "invoice"\. Try other words, or use action places\./);
    expect((await host.handle({ action: "places", query: "spending" }, turn)).body.text).toMatch(/^Settings → Spending$/m);
    expect((await host.handle({ action: "places", query: "storage" }, turn)).body.text).toMatch(/^Settings → Data.*\(shown in Advanced mode; the switch is at the bottom of Settings\)$/m);
    const every = String((await host.handle({ action: "places" }, turn)).body.text).split("\n");
    expect(every[0]).toMatch(/^Settings opens from/);
    expect(every).toContain("Settings → AI → Other services");
    expect(every.join("\n")).not.toMatch(/API keys|Computers\b/);
  });

  it("works in a turn that is not the owner's, where writes are refused", async () => {
    const { host, turn, set, saved } = fixture({ owner: false });
    expect((await host.handle({ action: "get", id: "general.language" }, turn)).status).toBe(200);
    const refused = await set("general.language", "de");
    expect(refused.status).toBe(403);
    expect(refused.body.error).toContain("owner's own conversation");
    expect(saved).toEqual([]);
  });

  it("says why a turn is not the owner's own and what the person can do instead, and still changes nothing", async () => {
    const said = async (options: Parameters<typeof fixture>[0]) => {
      const { host, turn, set, saved } = fixture(options);
      const where = (JSON.parse(String((await host.handle({ action: "get", id: "general.language" }, turn)).body.text)) as { where: string }).where;
      const refused = await set("general.language", "de");
      expect(refused.status).toBe(403);
      expect(saved).toEqual([]);
      const error = String(refused.body.error);
      const opening = options?.ownerRefusal === "shared" ? "Bots can't change settings on this server" : "Settings change only in the owner's own conversation";
      const prefix = `${opening}. Nothing changed; you may still read settings. `;
      expect(error.slice(0, prefix.length)).toBe(prefix);
      expect(error).toContain(`The person can change it themselves in ${where}.`);
      return error;
    };
    expect(await said({ owner: false, ownerRefusal: "shared" })).toContain("Several people share this server");
    expect(await said({ owner: false, ownerRefusal: "service" })).toContain("set up as a shared or hosted server");
    const someoneElse = await said({ owner: false, ownerRefusal: "someone-else" });
    expect(someoneElse).toContain("asking again here won't work");
    expect(someoneElse).toContain("a new conversation with this bot that only they write in");
    expect(await said({ owner: false, ownerRefusal: "not-owner" })).toContain("started by someone other than the owner");
    expect(await said({ owner: false, ownerRefusal: "memory-changed" })).toContain("tap Mark reviewed");
    expect(await said({ owner: false, ownerRefusal: "unproven" })).toContain("can't be tied to a message the owner sent here");
    // No reason given: the plain words, still refused.
    expect(await said({ owner: false })).toContain("can't be tied to a message the owner sent here");
  });

  it("on a shared server, a refused bot setting says it is each bot's own and where to change it", async () => {
    const { host, turn, set, botPatches } = fixture({ owner: false, ownerRefusal: "shared" });
    const where = (JSON.parse(String((await host.handle({ action: "get", id: "bots.settings" }, turn)).body.text)) as { where: string }).where;
    const refused = await set("bots.settings", JSON.stringify({ botIds: "all", replyStyle: "conversational" }));
    expect(refused.status).toBe(403);
    expect(botPatches).toEqual([]);
    const error = String(refused.body.error);
    // The block covers every chat on the server, the owner's own 1:1 chat too, so it must not send them to another chat.
    expect(error).toMatch(/^Bots can't change settings on this server\. Nothing changed; you may still read settings\. /);
    expect(error).not.toContain("owner's own conversation");
    expect(error).toContain("Several people share this server, so bots never change settings in any chat on it, a room or a 1:1 chat, not even a bot's own. Asking again in another chat won't help.");
    expect(error).toContain(`The person can change it themselves in ${where}.`);
    expect(error).toContain("It is set for each bot on its own, so they change it on every bot they want it for.");
    // A server-wide setting keeps the plain words.
    const serverWide = String((await set("general.language", "de")).body.error);
    expect(serverWide).toMatch(/^Bots can't change settings on this server\. /);
    expect(serverWide).toContain("Several people share this server, so bots never change its settings in any chat on it. Asking again in another chat won't help.");
    expect(serverWide).not.toContain("for each bot on its own");
  });

  it("refuses an unknown id and a value the schema rejects", async () => {
    const { set, saved } = fixture();
    expect((await set("nope.nothing", 1)).status).toBe(404);
    const bad = await set("rooms.turnTimeoutMinutes", 100_000);
    expect(bad.status).toBe(400);
    expect(bad.body.error).toContain("1 to 1440 minutes");
    expect(saved).toEqual([]);
  });
  it("reads numbers and JSON lists from the text the tool sends", async () => {
    const { set, saved } = fixture();
    expect((await set("rooms.turnTimeoutMinutes", "45")).status).toBe(200);
    expect((await set("rooms.turnTimeoutMinutes", "lots")).status).toBe(400);
    expect(saved).toHaveLength(1);
  });
});

describe("safe tier", () => {
  it("applies at once, posts an applied card with Undo, and logs a decision", async () => {
    const { set, saved, cards, dataDir } = fixture();
    const noted = vi.fn(), unwatch = watchCards(noted);
    const result = await set("rooms.turnTimeoutMinutes", 45);
    expect(result.status).toBe(200);
    // Not a bot's setting: nothing on the map changed.
    expect(noted).not.toHaveBeenCalled();
    unwatch();
    expect(result.body.text).toContain("Changed Room turn timeout from 30 to 45");
    expect(saved).toEqual([{ rooms: { turnTimeoutMinutes: 45 } }]);
    expect(cards()[0]!.card).toMatchObject({ autoApplied: true, answered: "allow", options: [], tool: "app_settings", appSettingRequest: { settingId: "rooms.turnTimeoutMinutes", before: "30", after: "45", tier: "safe" } });
    await flushDecisionLog(dataDir);
    expect(readDecisions(dataDir, 10)).toMatchObject([{ decision: "auto-approved", source: "app-settings", tool: "app_settings", summary: "rooms.turnTimeoutMinutes: 30 → 45", botId: "kiwi" }]);
  });

  it("undo restores the earlier value only while the current one is still the applied one", async () => {
    const { host, set, cfg, cards, turn, saved } = fixture();
    await set("rooms.turnTimeoutMinutes", 45);
    const requestId = String(cards()[0]!.card.requestId);
    cfg.rooms = { turnTimeoutMinutes: 60 };
    expect(await host.undo({ threadId: turn.threadId, requestId })).toMatchObject({ claimed: true, state: "invalid", error: UNDO_STALE, stale: true });
    cfg.rooms = { turnTimeoutMinutes: 45 };
    expect(await host.undo({ threadId: turn.threadId, requestId })).toEqual({ claimed: true, state: "undone" });
    expect(saved.at(-1)).toEqual({ rooms: { turnTimeoutMinutes: 30 } });
    expect(cards()[0]!.card.undone).toBe(true);
    expect(await host.undo({ threadId: turn.threadId, requestId })).toEqual({ claimed: true, state: "already_undone" });
  });

  it("a setting never saved reads as the default the app runs on, so Undo of its first change sets that default back", async () => {
    const { host, set, cfg, cards, turn, saved } = fixture();
    delete cfg.rooms; delete cfg.threads; cfg.mcp = {};
    for (const [id, value] of [["rooms.turnTimeoutMinutes", 45], ["mcp.callTimeoutMinutes", 20], ["threads.maxConcurrentPerBot", 7]] as const) {
      const before = cards().length;
      expect((await set(id, value)).status).toBe(200);
      const card = cards()[before]!.card;
      expect(card.appSettingRequest.before, id).toMatch(/^\d+$/);
      expect(await host.undo({ threadId: turn.threadId, requestId: String(card.requestId) }), id).toEqual({ claimed: true, state: "undone" });
    }
    expect(saved.slice(-1)).toEqual([{ threads: { maxConcurrentPerBot: Number(cards()[2]!.card.appSettingRequest.before) } }]);
    expect(saved).toContainEqual({ rooms: { turnTimeoutMinutes: 5 } });
    expect(saved).toContainEqual({ mcp: { callTimeoutMinutes: 10 } });
  });

  it("reorders bots through the registry, with typed values kept for undo", async () => {
    const { host, set, bots, cards, turn } = fixture();
    expect((await set("bots.order", ["clive", "kiwi"])).status).toBe(200);
    expect(bots.map((bot) => bot.id)).toEqual(["clive", "kiwi"]);
    expect(await host.undo({ threadId: turn.threadId, requestId: String(cards()[0]!.card.requestId) })).toEqual({ claimed: true, state: "undone" });
    expect(bots.map((bot) => bot.id)).toEqual(["kiwi", "clive"]);
  });

  it("pins and unpins bots from the full list sent, refuses an unknown id, and Undo restores the earlier pins", async () => {
    const { host, set, bots, cards, turn } = fixture();
    const pins = () => bots.filter((bot) => bot.pinned).map((bot) => bot.id);
    expect((await set("bots.pinned", JSON.stringify(["clive"]))).body.text).toMatch(/^Changed Pinned bots from not set to Clive\./);
    expect(pins()).toEqual(["clive"]);
    expect((await set("bots.pinned", ["kiwi"])).status).toBe(200);
    expect(pins()).toEqual(["kiwi"]);
    expect(await host.undo({ threadId: turn.threadId, requestId: String(cards()[1]!.card.requestId) })).toEqual({ claimed: true, state: "undone" });
    expect(pins()).toEqual(["clive"]);
    expect((await set("bots.pinned", ["ghost"])).body.error).toContain("No bot has the id ghost");
    expect(pins()).toEqual(["clive"]);
  });

  it("a window preference refuses until a window has reported, then pushes the change", async () => {
    const closed = fixture({ window: false });
    const refused = await closed.set("appearance.skin", "midnight");
    expect(refused.status).toBe(409);
    expect(refused.body.error).toContain("Open DmzBot first");
    const open = fixture();
    expect((await open.set("appearance.skin", "midnight")).status).toBe(200);
    expect(open.windowValues.get("appearance.skin")).toBe("midnight");
    expect((await open.set("appearance.skin", "neon")).status).toBe(400);
  });

  it(`stops after ${WRITE_BUDGET} writes in one turn and allows the next turn`, async () => {
    const { set } = fixture();
    for (let index = 0; index < WRITE_BUDGET; index += 1) expect((await set("rooms.turnTimeoutMinutes", 10 + index)).status).toBe(200);
    const over = await set("rooms.turnTimeoutMinutes", 99);
    expect(over.status).toBe(429);
    expect(over.body.error).toContain(`${WRITE_BUDGET} settings`);
    expect((await set("rooms.turnTimeoutMinutes", 99, "gen-2")).status).toBe(200);
  });
});

describe("AI engines", () => {
  it("get lists the engines by id with no key, and find reaches them", async () => {
    const { host, turn } = fixture();
    const got = JSON.parse(String((await host.handle({ action: "get", id: "engines" }, turn)).body.text));
    expect(got).toMatchObject({ tier: "safe", value: "claude: Claude (removed only in Settings); openai-compat-gw: Gateway at https://gw.example/v1" });
    expect(JSON.stringify(got)).not.toContain(GATEWAY_KEY);
    const found = JSON.parse(String((await host.handle({ action: "find", query: "add ollama engine" }, turn)).body.text));
    expect(found[0].id).toBe("engines");
  });

  it("adds a local server at once with a card naming kind, name and address, and Undo removes it", async () => {
    const fx = fixture();
    const added = await fx.set("engines", JSON.stringify({ kind: "ollama", url: "http://127.0.0.1:11434" }));
    expect(added.body.text).toMatch(/^Done: Add the engine "Ollama" \(Ollama on http:\/\/127\.0\.0\.1:11434\)\. AI engines now: .*The user can undo it/);
    expect(fx.engineCalls).toEqual([{ add: "openai-compat", body: { displayName: "Ollama", url: "http://127.0.0.1:11434", key: "ollama", catalog: "ollama" } }]);
    expect(fx.cards()[0]!.card).toMatchObject({ title: "Changed AI engines", subtitle: "Add the engine \"Ollama\" (Ollama on http://127.0.0.1:11434)", options: [], autoApplied: true,
      appSettingRequest: { settingId: "engines", tier: "safe", after: "Add the engine \"Ollama\" (Ollama on http://127.0.0.1:11434)" } });
    expect(fx.cards()[0]!.card.appSettingRequest).not.toHaveProperty("before");
    expect(await fx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(fx.engineCalls.at(-1)).toEqual({ remove: "openai-compat-2" });
    expect(fx.engines.map((engine) => engine.instanceId)).toEqual(["claude", "openai-compat-gw"]);
  });

  it("refuses a local server already added at the same address, so Settings never lists it twice", async () => {
    const fx = fixture();
    await fx.set("engines", JSON.stringify({ kind: "lmstudio", url: "http://127.0.0.1:1234/v1" }));
    const again = await fx.set("engines", JSON.stringify({ kind: "lmstudio", url: "http://127.0.0.1:1234/v1/" }));
    expect(again).toMatchObject({ status: 409, body: { error: "\"LM Studio\" at http://127.0.0.1:1234/v1 is already an engine (openai-compat-2). Use that one; do not add it again." } });
    expect(fx.engineCalls).toHaveLength(1);
    expect(fx.cards()).toHaveLength(1);
    // Another address is another server.
    await fx.set("engines", JSON.stringify({ kind: "lmstudio", url: "http://127.0.0.1:1235/v1" }));
    expect(fx.engineCalls).toHaveLength(2);
  });

  it("an engine that needs a key takes only a saved key's id, which the server reads as it adds it; the key is shown nowhere", async () => {
    const fx = fixture();
    const missing = await fx.set("engines", JSON.stringify({ kind: "openai-compat", name: "Proxy", url: "https://proxy.example/v1", keyFrom: "mistralApiKey" }));
    expect(missing).toMatchObject({ status: 409, body: { error: "Your Mistral API key is not saved yet. Call set on keys.mistralApiKey with no value first (a secure card asks the user for it), then add the engine." } });
    for (const field of ["key", "apiKey", "token"]) {
      const inline = await fx.set("engines", JSON.stringify({ kind: "openai-compat", name: "Proxy", url: "https://proxy.example/v1", [field]: OPENAI_KEY }));
      expect(inline.status, field).toBe(400);
      expect(inline.body.error, field).toContain("Never put a key or token in the value");
    }
    expect(fx.cards()).toEqual([]);
    const result = await fx.set("engines", JSON.stringify({ kind: "openai-compat", name: "Proxy", url: "https://proxy.example/v1", keyFrom: "openaiApiKey" }));
    expect(fx.cards()[0]!.card.subtitle).toBe("Add the engine \"Proxy\" (OpenAI-compatible) at https://proxy.example/v1, sending it your saved OpenAI API key");
    expect(fx.engineCalls).toEqual([{ add: "openai-compat", body: { displayName: "Proxy", url: "https://proxy.example/v1", key: OPENAI_KEY } }]);
    await flushDecisionLog(fx.dataDir);
    expect(JSON.stringify([missing, result, fx.messages, readDecisions(fx.dataDir, 20)])).not.toContain(OPENAI_KEY);
  });

  it("never removes an engine: the bot is told in one line that the person does that in Settings", async () => {
    const fx = fixture();
    const refused = await fx.set("engines", JSON.stringify({ kind: "remove", instanceId: "openai-compat-gw" }));
    expect(refused).toMatchObject({ status: 409, body: { error: "Removing an AI engine is changed only by the person, in Settings → AI → Providers. Tell them where in one line; do not try another way." } });
    expect(fx.engineCalls).toEqual([]);
    expect(fx.cards()).toEqual([]);
  });
});

describe("secret tier", () => {
  it("never takes a value, posts the secret card instead, and shows keys only as set or not set", async () => {
    const { host, set, credentialCards, messages, turn, dataDir } = fixture();
    const withValue = await set("keys.openaiApiKey", OPENAI_KEY);
    expect(withValue.status).toBe(400);
    expect(credentialCards).toEqual([]);
    const carded = await set("keys.openaiApiKey");
    expect(carded.status).toBe(200);
    expect(credentialCards).toEqual([{ credentialId: "openaiApiKey", reason: undefined }]);
    const got = await host.handle({ action: "get", id: "keys.openaiApiKey" }, turn);
    expect(JSON.parse(String(got.body.text))).toMatchObject({ tier: "secret", value: "set" });
    const found = await host.handle({ action: "find", query: "anthropic key" }, turn);
    expect(JSON.parse(String(found.body.text))).toContainEqual(expect.objectContaining({ id: "keys.anthropicApiKey", value: "not set" }));
    await flushDecisionLog(dataDir);
    const everything = JSON.stringify([withValue, carded, got, found, messages, readDecisions(dataDir, 10)]);
    expect(everything).not.toContain(OPENAI_KEY);
  });
});

describe("owner-only tier", () => {
  it("explains and refuses with where to change it: sign-in, logins, the domain", async () => {
    const { host, set, turn, cards, saved, routeCalls } = fixture();
    const got = await host.handle({ action: "get", id: "vault.logins" }, turn);
    expect(JSON.parse(String(got.body.text))).toMatchObject({ tier: "owner-only", change: "only the person, in Settings → Vault" });
    for (const id of ["cloud.account", "vault.logins", "people.signIn", "remote.domain"]) {
      const refused = await set(id, "on");
      expect(refused.status, id).toBe(403);
      expect(refused.body.error, id).toMatch(/ is changed only by the person, in Settings → .+\. Tell them where in one line; do not try another way\.$/);
    }
    expect([cards(), saved, routeCalls]).toEqual([[], [], []]);
  });
});

describe("the bots' sandbox", () => {
  it("is read in chat, with why it is not running, and never switched from there", async () => {
    const { host, set, turn, cards } = fixture();
    const found = JSON.parse(String((await host.handle({ action: "find", query: "sandbox" }, turn)).body.text)) as Array<{ id: string; tier: string; value: string }>;
    expect(found).toContainEqual(expect.objectContaining({ id: "sandbox.bots", tier: "owner-only", value: "not reported on this server" }));
    const spy = vi.spyOn(botBox, "sandboxStatus").mockReturnValue({ state: "refusing", reason: "no-bwrap", required: false, checks: null });
    expect(JSON.parse(String((await host.handle({ action: "get", id: "sandbox.bots" }, turn)).body.text)).value).toBe("refusing (no-bwrap): bots' own programs are not run");
    spy.mockReturnValue({ state: "off", reason: "switched-off", required: false, checks: null });
    expect(JSON.parse(String((await host.handle({ action: "get", id: "sandbox.bots" }, turn)).body.text)).value).toBe("off (DMZ_BOT_BOX=0): bots can read this server's settings and keys");
    spy.mockReturnValue({ state: "on", reason: null, required: false, checks: null });
    expect(JSON.parse(String((await host.handle({ action: "get", id: "sandbox.bots" }, turn)).body.text)).value).toBe("on");
    spy.mockRestore();
    expect((await set("sandbox.bots", "off")).status).toBe(403);
    expect(cards()).toEqual([]);
  });
});

describe("pictures from a file the bot names", () => {
  const MASCOT = { avatarUrl: null, avatarCrop: "mascot", avatarZoom: 1, avatarFocusX: 0.5, avatarFocusY: 0.5 };

  it("gives a bot the stored picture in a circle, with Undo back to its mascot face", async () => {
    const fx = fixture();
    const done = await fx.set("bots.picture", JSON.stringify({ botId: "clive", path: "/work/clive.png" }));
    expect(done.body.text).toBe("Done: Give Clive the picture clive.png. Bot picture now: Kiwi: mascot face; Clive: /api/attachments/stored-1.png. The user can undo it from the card in the conversation.");
    expect(fx.pictureFiles.taken).toEqual(["/work/clive.png"]);
    expect(fx.botPatches).toEqual([{ botId: "clive", body: { avatarUrl: "/api/attachments/stored-1.png", avatarCrop: "circle", avatarZoom: 1, avatarFocusX: 0.5, avatarFocusY: 0.5 } }]);
    expect(fx.cards()[0]!.card).toMatchObject({ subtitle: "Give Clive the picture clive.png", appSettingRequest: { settingId: "bots.picture", after: "Give Clive the picture clive.png" } });
    expect(await fx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(fx.botPatches[1]).toEqual({ botId: "clive", body: { ...MASCOT, avatarUrl: null } });
  });

  it("keeps a bot's own crop, takes a picture off with an empty path, and Undo puts the earlier picture back", async () => {
    const fx = fixture();
    Object.assign(fx.bots[0]!, { avatarUrl: "/api/attachments/earlier.webp", avatarCrop: "rounded", avatarZoom: 2 });
    await fx.set("bots.picture", { botId: "kiwi", path: "new.gif" });
    expect(fx.botPatches[0]!.body).toMatchObject({ avatarUrl: "/api/attachments/stored-1.png", avatarCrop: "rounded", avatarZoom: 1 });
    const off = await fx.set("bots.picture", { botId: "kiwi", path: "" });
    expect(off.body.text).toMatch(/^Done: Take Kiwi's picture off; it shows its mascot face again\./);
    expect(fx.botPatches[1]!.body).toEqual(MASCOT);
    expect(fx.pictureFiles.taken).toEqual(["new.gif"]);
    expect(await fx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(fx.botPatches[2]!.body).toEqual({ avatarUrl: "/api/attachments/stored-1.png", avatarCrop: "rounded", avatarZoom: 1, avatarFocusX: 0.5, avatarFocusY: 0.5 });
    expect(await fx.set("bots.picture", { botId: "clive", path: "" })).toMatchObject({ status: 409, body: { error: "Clive has no picture; it already shows its mascot face." } });
  });

  it("sets and takes off the person's photo through the config route, with Undo", async () => {
    const fx = fixture();
    const done = await fx.set("profile.photo", { path: "/work/me.jpg" });
    expect(done.body.text).toMatch(/^Done: Make me\.jpg your photo\. Your photo now: \/api\/attachments\/stored-1\.png\./);
    expect(fx.saved).toEqual([{ profile: { avatarUrl: "/api/attachments/stored-1.png" } }]);
    expect(await fx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(fx.saved[1]).toEqual({ profile: { avatarUrl: "" } });
    expect(await fx.set("profile.photo", { path: "" })).toMatchObject({ status: 409, body: { error: "The person has no photo to take off." } });
  });

  it("stores nothing when the turn may not change settings, the bot is unknown or the file is refused", async () => {
    const notOwner = fixture({ owner: false });
    expect((await notOwner.set("bots.picture", { botId: "kiwi", path: "a.png" })).status).toBe(403);
    expect((await notOwner.set("profile.photo", { path: "a.png" })).status).toBe(403);
    expect(notOwner.pictureFiles.taken).toEqual([]);

    const fx = fixture({ pictureRefusal: "a.png is not a PNG, JPEG, GIF or WebP picture." });
    expect(await fx.set("bots.picture", { botId: "nobody", path: "a.png" })).toMatchObject({ status: 409, body: { error: "No bot has the id nobody. Use list_bots for the ids." } });
    expect(await fx.set("bots.picture", { botId: "kiwi", path: "a.png" })).toEqual({ status: 400, body: { error: "a.png is not a PNG, JPEG, GIF or WebP picture." } });
    expect(await fx.set("bots.picture", { botId: "kiwi", avatarUrl: "/api/attachments/x.png" })).toMatchObject({ status: 400 });
    expect([fx.botPatches, fx.saved, fx.cards()]).toEqual([[], [], []]);
  });

  it("takes back the stored copy when the route refuses the change", async () => {
    const fx = fixture({ patchRefusal: "avatarUrl must reference an existing stored image" });
    expect(await fx.set("bots.picture", { botId: "kiwi", path: "a.png" })).toEqual({ status: 409, body: { error: "avatarUrl must reference an existing stored image" } });
    expect(fx.pictureFiles.discarded).toEqual(["/api/attachments/stored-1.png"]);
    expect(fx.cards()).toEqual([]);
  });
});

describe("Simple mode: a bot changes settings in the background and never switches the mode", () => {
  const simple = () => { const fx = fixture(); fx.windowValues.set("appearance.advanced", false); return fx; };

  it("changes a setting only Advanced mode shows while the app stays on Simple", async () => {
    const fx = simple();
    const got = JSON.parse(String((await fx.host.handle({ action: "get", id: "threads.maxConcurrentPerBot" }, fx.turn)).body.text)) as { where: string; inSimple: string };
    expect(got).toMatchObject({ where: expect.stringMatching(/\(shown in Advanced mode; the switch is at the bottom of Settings\)$/), inSimple: "set it as usual; never switch modes for it" });
    expect(got.where).not.toContain("appearance.advanced");
    const found = JSON.parse(String((await fx.host.handle({ action: "find", query: "parallel threads" }, fx.turn)).body.text)) as Array<{ id: string; inSimple?: string }>;
    expect(found.find((hit) => hit.id === "threads.maxConcurrentPerBot")?.inSimple).toBe("set it as usual; never switch modes for it");
    const personOnly = JSON.parse(String((await fx.host.handle({ action: "get", id: "remote.domain" }, fx.turn)).body.text)) as Record<string, unknown>;
    expect(personOnly.change).toMatch(/^only the person, in Settings → .* \(shown in Advanced mode; /);
    expect(personOnly).not.toHaveProperty("inSimple");
    expect((await fx.set("threads.maxConcurrentPerBot", "5")).status).toBe(200);
    expect(fx.cfg.threads?.maxConcurrentPerBot).toBe(5);
    expect(fx.windowValues.get("appearance.advanced")).toBe(false);
    expect(fx.cards().map((card) => card.card.appSettingRequest.settingId)).toEqual(["threads.maxConcurrentPerBot"]);
  });

  it("tells a bot to change the mode only when the person asks for it by name, and still changes it then", async () => {
    const fx = simple();
    const got = JSON.parse(String((await fx.host.handle({ action: "get", id: "appearance.advanced" }, fx.turn)).body.text)) as { help: string };
    expect(got.help).toContain("only when the person asks for Simple or Advanced mode by name, never to reach another setting");
    expect((await fx.set("appearance.advanced", "true")).status).toBe(200);
    expect(fx.windowValues.get("appearance.advanced")).toBe(true);
  });

  it("lists threads in Simple when asked, with no word of Advanced, and Undo puts Simple back as it was", async () => {
    const fx = simple();
    fx.windowValues.set("appearance.showThreads", false);
    const applied = await fx.set("appearance.showThreads", "true");
    expect(applied).toMatchObject({ status: 200, body: { text: expect.stringMatching(/^Done: List each bot's threads in the sidebar\. /) } });
    expect(fx.windowValues.get("appearance.showThreads")).toBe(true);
    expect(fx.windowValues.get("appearance.advanced")).toBe(false);
    expect(fx.cards().at(-1)!.card.subtitle).toBe("List each bot's threads in the sidebar");
    expect(await fx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(fx.windowValues.get("appearance.showThreads")).toBe(false);
  });

  it.each([
    ["appearance.usageIndicator", "ring", "ring"], ["appearance.composerOrder", JSON.stringify(["mic", "send"]), ["mic", "send"]],
  ])("changes %s in Simple too, since both modes draw it, without switching modes", async (id, value, stored) => {
    const fx = simple();
    expect((await fx.set(id, value)).status).toBe(200);
    expect(fx.windowValues.get(id)).toEqual(stored);
    expect(fx.windowValues.get("appearance.advanced")).toBe(false);
  });

  it("refuses a composer order that names a button twice or one that is not there", async () => {
    const fx = simple();
    for (const value of [JSON.stringify(["send", "send"]), JSON.stringify(["keyboard"])]) expect((await fx.set("appearance.composerOrder", value)).status).toBe(400);
    expect(fx.windowValues.has("appearance.composerOrder")).toBe(false);
  });

  it.each([
    ["appearance.toolsLayout", "toolbar", "toolbar", "Show the sidebar's tools as a toolbar of icons"],
    ["appearance.pinnedCircles", "true", true, "Show pinned bots as circles"],
    ["appearance.pinnedPages", JSON.stringify([{ name: "Docs", url: "https://example.com" }]), [{ name: "Docs", url: "https://example.com" }], "Pin these pages beside the chat: Docs (https://example.com)"],
  ])("saves %s in Simple, which keeps its own layout for it, and the card says it shows in Advanced mode", async (id, value, saved, line) => {
    const fx = simple();
    const applied = await fx.set(id, value);
    expect(applied.status).toBe(200);
    expect(applied.body.text).toContain(`Done: ${line} (shows in Advanced mode).`);
    expect(fx.windowValues.get(id)).toEqual(saved);
    expect(fx.windowValues.get("appearance.advanced")).toBe(false);
    expect(fx.cards().map((card) => card.card.subtitle)).toEqual([`${line} (shows in Advanced mode)`]);
    fx.windowValues.set("appearance.advanced", true);
    expect((await fx.set(id, value)).body.text).toContain(`Done: ${line}.`);
  });
});

describe("a provider address whose key is saved", () => {
  const withSavedKey = () => {
    const fx = fixture();
    fx.cfg.anthropic = { ...(fx.cfg.anthropic as object), key: "sk-ant-saved" } as AppConfig["anthropic"];
    return fx;
  };

  it("is the person's to change, because it decides where their saved key is sent", async () => {
    const fx = withSavedKey();
    const before = JSON.stringify(fx.saved);

    const refused = await fx.set("providers.anthropic.url", "https://elsewhere.example/v1");

    expect(refused).toMatchObject({ status: 409 });
    expect(String(refused.body.error)).toContain("only by the person");
    expect(JSON.stringify(fx.saved)).toBe(before);
  });

  it("can still be cleared while the key is saved, since clearing sends the key nowhere new", async () => {
    const fx = withSavedKey();

    const cleared = await fx.set("providers.anthropic.url", "");

    expect(cleared.status).toBe(200);
    expect(fx.saved).toEqual([{ anthropic: { key: "sk-ant-saved", url: "" } }]);
  });
});

describe("every other setting applies at once with Undo, Full access or not", () => {
  const written = (fx: ReturnType<typeof fixture>) => JSON.stringify([fx.botPatches, fx.saved, fx.routeCalls, [...fx.windowValues]]);

  it.each([
    ["a bot's own setting", "bots.name", { botId: "clive", name: "Clover" }, "Rename Clive to \"Clover\"",
      (fx: ReturnType<typeof fixture>) => expect(fx.botPatches).toEqual([{ botId: "clive", body: { name: "Clover" } }, { botId: "clive", body: { name: "Clive" } }])],
    ["a server setting", "profile.name", "Ada", "not set → Ada", (fx: ReturnType<typeof fixture>) => expect(fx.saved).toEqual([{ profile: { name: "Ada" } }, { profile: { name: "" } }])],
    ["a provider address", "providers.anthropic.url", "https://proxy.example/v1", "https://api.anthropic.com → https://proxy.example/v1",
      (fx: ReturnType<typeof fixture>) => expect(fx.saved).toEqual([{ anthropic: { url: "https://proxy.example/v1" } }, { anthropic: { url: "https://api.anthropic.com" } }])],
    ["a library skill", "skills.library", { name: "notes", enabled: true }, "Turn on the library skill notes",
      (fx: ReturnType<typeof fixture>) => expect(fx.routeCalls).toEqual([{ route: "skills", method: "PATCH", path: "/api/skills-library/notes", body: { enabled: true } }, { route: "skills", method: "PATCH", path: "/api/skills-library/notes", body: { enabled: false } }])],
    ["a library skill given to a group", "skills.library", { name: "notes", groups: ["u1"] }, "Give the library skill notes to every bot in u1",
      (fx: ReturnType<typeof fixture>) => expect(fx.routeCalls).toEqual([{ route: "skills", method: "PATCH", path: "/api/skills-library/notes", body: { groups: ["u1"] } }, { route: "skills", method: "PATCH", path: "/api/skills-library/notes", body: { groups: [] } }])],
    ["a window preference", "general.notificationFeed", true, "Keep a feed of bot updates", (fx: ReturnType<typeof fixture>) => expect(fx.windowValues.get("general.notificationFeed")).toBe(false)],
  ])("%s applies with no card to answer, and Undo puts it back", async (_kind, id, value, subtitle, check) => {
    const fx = fixture();
    fx.windowValues.set("general.notificationFeed", false);
    const before = written(fx);
    const result = await fx.set(id, typeof value === "string" ? value : JSON.stringify(value));
    expect(result.status).toBe(200);
    expect(result.body.text).toContain("The user can undo it from the card");
    expect(written(fx)).not.toBe(before);
    expect(fx.cards()[0]!.card).toMatchObject({ options: [], answered: "allow", autoApplied: true, subtitle, appSettingRequest: { settingId: id, tier: "safe" } });
    expect(await fx.undo()).toEqual({ claimed: true, state: "undone" });
    check(fx);
    await flushDecisionLog(fx.dataDir);
    expect(readDecisions(fx.dataDir, 10)).toMatchObject([{ decision: "auto-approved", source: "app-settings", tool: "app_settings", summary: expect.stringMatching(new RegExp(`^${id.replaceAll(".", "\\.")}: `)) }]);
  });

  it("reads, updates, and clears voice.baseUrl without re-sending saved tts keys", async () => {
    const fx = fixture({
      tts: { provider: "elevenlabs", key: "el-secret", fishKey: "fish-secret", geminiKey: "gem-secret", baseUrl: "http://127.0.0.1:4123" },
    });
    const got = JSON.parse(String((await fx.host.handle({ action: "get", id: "voice.baseUrl" }, fx.turn)).body.text));
    expect(got).toMatchObject({ tier: "safe", value: "http://127.0.0.1:4123" });
    expect((await fx.set("voice.baseUrl", "http://127.0.0.1:5000")).status).toBe(200);
    expect(fx.cards()[0]!.card.subtitle).toBe("http://127.0.0.1:4123 → http://127.0.0.1:5000");
    expect((await fx.set("voice.baseUrl", "")).status).toBe(200);
    expect(await fx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(fx.saved).toEqual([
      { tts: { baseUrl: "http://127.0.0.1:5000" } },
      { tts: { baseUrl: "" } },
      { tts: { baseUrl: "http://127.0.0.1:5000" } },
    ]);
  });

  it("an approval mode change says what it allows and applies at once; Undo restores the earlier mode", async () => {
    const fx = fixture();
    const got = JSON.parse(String((await fx.host.handle({ action: "get", id: "bots.approvalModes" }, fx.turn)).body.text));
    expect(got).toMatchObject({ tier: "safe", value: "Kiwi: Full access; Clive: Ask for approval" });
    expect((await fx.set("bots.approvalModes", JSON.stringify({ botId: "clive", mode: "full" }))).status).toBe(200);
    expect(fx.cards()[0]!.card.subtitle).toBe("Let Clive act without asking (Full access)");
    expect(await fx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(fx.botPatches).toEqual([{ botId: "clive", body: { approvalMode: "full", applyToAllThreads: true } }, { botId: "clive", body: { approvalMode: "ask", applyToAllThreads: true } }]);
  });

  it("refuses an unknown bot, an invalid mode and Custom", async () => {
    const fx = fixture();
    expect((await fx.set("bots.approvalModes", JSON.stringify({ botId: "ghost", mode: "ask" })))).toMatchObject({ status: 409, body: { error: "No bot has the id ghost. Use list_bots for the ids." } });
    expect((await fx.set("bots.name", JSON.stringify({ botId: "ghost", name: "Boo" }))).status).toBe(409);
    expect((await fx.set("bots.approvalModes", JSON.stringify({ botId: "clive", mode: "custom" }))).status).toBe(400);
    // One rule for Custom, whoever asks: it is set in Settings, by someone allowed to change bots' trust.
    expect(String((await fx.host.handle({ action: "get", id: "bots.approvalModes" }, fx.turn)).body.text)).toContain("(Full access). Custom: in Settings, needs bots' trust");
    (fx.bots[1] as { approvalMode?: string }).approvalMode = "custom";
    expect((await fx.set("bots.approvalModes", JSON.stringify({ botId: "clive", mode: "ask" }))).body.error).toBe("Clive is on Custom approval; a person with bots' trust permission changes it in Clive's Settings. Tell the user where.");
    delete (fx.bots[1] as { approvalMode?: string }).approvalMode;
    expect((await fx.set("bots.model", JSON.stringify({ botId: "clive", instanceId: "nowhere", model: "x" }))).body.error).toContain("No engine has the id nowhere");
    expect(fx.cards()).toEqual([]);
    expect(fx.botPatches).toEqual([]);
  });

  it("never takes a key or token in a value", async () => {
    const fx = fixture();
    for (const [id, value] of [["bots.settings", { botId: "kiwi", apiKey: OPENAI_KEY }], ["ai.routing", { enabled: true, openrouterKey: OPENAI_KEY }], ["ai.images", { key: OPENAI_KEY }]] as const) {
      const refused = await fx.set(id, JSON.stringify(value));
      expect(refused.status, id).toBe(400);
      expect(refused.body.error, id).toContain("Never put a key or token in the value");
    }
    expect(fx.cards()).toEqual([]);
    expect(JSON.stringify(fx.messages)).not.toContain(OPENAI_KEY);
  });

  it("picks a custom decision endpoint with Undo, but never sets its address", async () => {
    const { set, saved } = fixture();
    expect((await set("ai.routing", JSON.stringify({ provider: "custom", customModel: "m-1", customApi: "decisions" }))).status).toBe(200);
    expect(saved).toEqual([{ decider: { provider: "custom", customModel: "m-1", customApi: "decisions" } }]);
    expect((await set("ai.routing", JSON.stringify({ customBaseUrl: "https://elsewhere.example.com" }))).status).toBe(400);
    expect(saved).toHaveLength(1);
  });

  it("sends each decision timeout edit as its own config patch", async () => {
    const { set, saved } = fixture();
    expect((await set("ai.routing", JSON.stringify({ timeouts: { roomRoutingMs: 2_500 } }))).status).toBe(200);
    expect((await set("ai.routing", JSON.stringify({ timeouts: { turnEffortMs: 1_000 } }))).status).toBe(200);
    expect((await set("ai.routing", JSON.stringify({ timeouts: { turnEffortMs: 1_000.5 } }))).status).toBe(400);
    expect(saved).toEqual([
      { decider: { timeouts: { roomRoutingMs: 2_500 } } },
      { decider: { timeouts: { turnEffortMs: 1_000 } } },
    ]);
  });

  it("a window preference is refused while no window is open, and nothing is posted", async () => {
    const fx = fixture({ window: false });
    expect((await fx.set("general.notificationFeed", true)).body.error).toContain("Open DmzBot first");
    expect(fx.cards()).toEqual([]);
    expect(fx.windowValues.size).toBe(0);
  });

  it("a browser profile is added naming whose browser it uses, never removed by a bot, and Undo takes the new one away", async () => {
    const fx = fixture();
    (fx.cfg as { browserProfiles?: unknown }).browserProfiles = [{ id: "work", name: "Work" }];
    expect((await fx.set("desktops.browserProfiles", JSON.stringify([]))).body.error).toMatch(/^Removing the browser profile "Work" deletes its saved logins/);
    expect(fx.cards()).toEqual([]);
    await fx.set("desktops.browserProfiles", JSON.stringify([{ id: "work", name: "Work" }, { name: "Mine", browser: "chrome" }]));
    expect(fx.cards()[0]!.card.subtitle).toBe("Browser profiles: add the profile \"Mine\" on your own running Chrome, with its logins");
    expect(fx.saved).toEqual([{ browserProfiles: [{ id: "work", name: "Work" }, { id: expect.stringMatching(/^profile-[0-9a-f]{32}$/), name: "Mine", browser: "chrome" }], expectedBrowserProfiles: [{ id: "work", name: "Work" }] }]);
    expect(await fx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(fx.saved.at(-1)).toMatchObject({ browserProfiles: [{ id: "work", name: "Work" }] });
  });

  it("other bot settings name each change, and Undo restores each field as the bot ran on it", async () => {
    const fx = fixture();
    await fx.set("bots.settings", JSON.stringify({ botId: "kiwi", memoryEnabled: false, computer: "browser" }));
    expect(fx.cards()[0]!.card.subtitle).toBe("Kiwi: memory off; computer use only the built-in browser");
    expect(await fx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(fx.botPatches).toEqual([{ botId: "kiwi", body: { memoryEnabled: false, computer: "browser" } }, { botId: "kiwi", body: { memoryEnabled: true, computer: null } }]);
  });

  it("research never saved is on, so Undo of turning it off gives it back", async () => {
    const fx = fixture();
    await fx.set("bots.settings", JSON.stringify({ botId: "kiwi", xResearch: false }));
    expect(await fx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(fx.botPatches).toEqual([{ botId: "kiwi", body: { xResearch: false } }, { botId: "kiwi", body: { xResearch: true } }]);
  });

  it("no longer offers this computer or a private desktop, and Undo still sets an older bot's saved one back", async () => {
    const fx = fixture();
    for (const computer of ["local", "vm"]) expect((await fx.set("bots.settings", JSON.stringify({ botId: "kiwi", computer }))).status, computer).toBe(400);
    expect(fx.botPatches).toEqual([]);
    (fx.bots[0] as { computer?: string }).computer = "local";
    expect((await fx.set("bots.settings", JSON.stringify({ botId: "kiwi", computer: "browser" }))).status).toBe(200);
    expect(await fx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(fx.botPatches.at(-1)).toEqual({ botId: "kiwi", body: { computer: "local" } });
  });

  it("turns one bot's tool groups off and on by name, keeps the rest as they were, and Undo puts the list back", async () => {
    const fx = fixture();
    (fx.bots.find((bot) => bot.id === "kiwi") as { toolsOff?: string[] }).toolsOff = ["automations", "images"];
    await fx.set("bots.tools", JSON.stringify({ botId: "kiwi", turnOff: ["pages", "data"] }));
    expect(fx.cards()[0]!.card.subtitle).toBe("Kiwi: turn off Pages and apps, Data and extraction");
    await fx.set("bots.tools", JSON.stringify({ botId: "kiwi", turnOn: ["images"] }));
    expect(await fx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(fx.botPatches).toEqual([
      { botId: "kiwi", body: { toolsOff: ["data", "pages", "automations", "images"] } },
      { botId: "kiwi", body: { toolsOff: ["data", "pages", "automations"] } },
      { botId: "kiwi", body: { toolsOff: ["data", "pages", "automations", "images"] } },
    ]);
    expect((await fx.set("bots.tools", JSON.stringify({ botId: "kiwi", turnOff: ["browser"] }))).status).toBe(400);
    expect((await fx.set("bots.tools", JSON.stringify({ botId: "kiwi", turnOff: ["credentials"], turnOn: ["automations"] }))).status, "every capability with a switch on the card").toBe(200);
    expect(fx.botPatches.at(-1)).toEqual({ botId: "kiwi", body: { toolsOff: ["data", "pages", "credentials", "images"] } });
    for (const own of ["memory"]) expect((await fx.set("bots.tools", JSON.stringify({ botId: "kiwi", turnOff: [own] }))).status, own).toBe(400);
    expect((await fx.set("bots.tools", JSON.stringify({ botId: "kiwi", turnOff: ["data"], turnOn: ["data"] }))).status).toBe(400);
    expect((await fx.set("bots.tools", JSON.stringify({ botId: "kiwi" }))).status).toBe(400);
  });

  it("turns back on what the bot's profile has off as the bot's exception, and Undo gives it back to the profile", async () => {
    const fx = fixture({ profileOff: ["pages", "voice"] }), kiwi = fx.bots.find((bot) => bot.id === "kiwi")!;
    Object.assign(kiwi, { toolsOff: ["data"], capabilityProfile: "support" });
    await fx.set("bots.tools", JSON.stringify({ botId: "kiwi", turnOn: ["pages", "data"] }));
    expect(fx.botPatches.at(-1)).toEqual({ botId: "kiwi", body: { toolsOff: [], toolsOn: ["pages"] } });
    expect(await fx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(fx.botPatches.at(-1)).toEqual({ botId: "kiwi", body: { toolsOff: ["data"], toolsOn: [] } });
    await fx.set("bots.tools", JSON.stringify({ botId: "kiwi", turnOff: ["voice", "email"] }));
    expect(fx.botPatches.at(-1), "the profile has voice off already").toEqual({ botId: "kiwi", body: { toolsOff: ["data", "email"], toolsOn: [] } });
  });

  it("says when research stays off by its other switch, one bot or many", async () => {
    const fx = fixture(), kiwi = fx.bots.find((bot) => bot.id === "kiwi") as { toolsOff?: string[]; xResearch?: boolean };
    Object.assign(kiwi, { toolsOff: ["research"], xResearch: false });
    await fx.set("bots.tools", JSON.stringify({ botId: "kiwi", turnOn: ["research"] }));
    expect(fx.cards().at(-1)!.card.subtitle).toBe('Kiwi: turn on Research. Research stays off for Kiwi until someone turns it on in "Research", under "Capabilities", under "What it can do on its own" on the bot\'s card in the Studio');
  });

  it("the browser proxy takes only a socks5 address, reads as set or not set, and Undo clears it", async () => {
    const fx = fixture();
    expect((await fx.set("desktops.browserProxy", "http://proxy.example:8080")).status).toBe(400);
    const result = await fx.set("desktops.browserProxy", "socks5://proxy.example:1080");
    expect(result.body.text).toMatch(/^Done: Send bots' browsers to public sites through the SOCKS5 proxy you named\. Browser proxy now: set\./);
    expect(JSON.stringify(fx.messages)).not.toContain("proxy.example");
    expect(await fx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(fx.saved).toEqual([{ browserEngine: { egress: { proxy: "socks5://proxy.example:1080" } } }, { browserEngine: { egress: { proxy: "" } } }]);
  });

  // The gate opens nothing from config.json, so there is no setting that says it does (2026-12-14-26, 7-C4).
  it("offers no switch for bots' browsers on the local network, and keeps the proxy", async () => {
    const fx = fixture();
    const refusal = { status: 404, body: { error: 'No setting with id "desktops.browserLocalNetwork". Use action find first.' } };
    expect(await fx.host.handle({ action: "get", id: "desktops.browserLocalNetwork" }, fx.turn)).toMatchObject(refusal);
    expect(await fx.set("desktops.browserLocalNetwork", "true")).toMatchObject(refusal);
    const found = String((await fx.host.handle({ action: "find", query: "local network" }, fx.turn)).body.text);
    expect(found).not.toContain("desktops.browserLocalNetwork");
    expect(String((await fx.host.handle({ action: "find", query: "browser proxy" }, fx.turn)).body.text)).toContain("desktops.browserProxy");
    expect(fx.saved).toEqual([]);
  });

  it("the browser idle timeout accepts 0 (never) and 1-60 minutes, and rejects out-of-range values", async () => {
    const fx = fixture();
    expect((await fx.set("desktops.browserIdleTimeout", "-1")).status).toBe(400);
    expect((await fx.set("desktops.browserIdleTimeout", "61")).status).toBe(400);
    const never = await fx.set("desktops.browserIdleTimeout", "0");
    expect(never.status).toBe(200);
    expect(fx.saved.at(-1)).toEqual({ browserEngine: { idleTimeoutMinutes: 0 } });
    expect(await fx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(fx.saved.at(-1)).toEqual({ browserEngine: { idleTimeoutMinutes: null } });
  });

  it("a bot's library skills are set from the full list, and Undo gives back the earlier list", async () => {
    const fx = fixture();
    await fx.set("bots.skills", JSON.stringify({ botId: "clive", skills: [] }));
    expect(await fx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(fx.routeCalls).toEqual([
      { route: "skills", method: "PUT", path: "/api/bots/clive/skills-library", body: { skills: [] } },
      { route: "skills", method: "PUT", path: "/api/bots/clive/skills-library", body: { skills: ["notes"] } },
    ]);
  });
});

describe("bulk bot settings (botIds)", () => {
  it("applies one change across more than WRITE_BUDGET bots as one write and one Undo restoring each bot's prior state", async () => {
    const fx = fixture();
    (fx.bots[0] as { browser?: boolean }).browser = true;
    (fx.bots[1] as { browser?: boolean }).browser = false;
    for (let i = 3; i <= 12; i += 1) {
      fx.bots.push({
        id: `bot-${i}`, name: `Bot ${i}`, color: "green", threadId: `t-${i}`, approvalMode: "ask",
        browser: i % 2 === 1, modelSelection: { instanceId: "claude", model: "sonnet" },
      } as unknown as BotRecord);
    }
    const noted = vi.fn(), unwatch = watchCards(noted);
    const result = await fx.set("bots.settings", JSON.stringify({ botIds: "all", browser: true }));
    expect(result.status).toBe(200);
    expect(noted.mock.calls).toEqual([[{ threadId: expect.any(String), requestId: fx.cards()[0]!.card!.requestId, botIds: fx.botPatches.map((patch) => patch.botId), undoable: true }]]);
    unwatch();
    expect(result.body.text).toContain("Built-in browser on for 12 bots");
    expect(fx.botPatches).toHaveLength(12);
    expect(fx.botPatches.every((patch) => !("botIds" in patch.body) && patch.body.browser === true)).toBe(true);
    expect(fx.cards()).toHaveLength(1);
    expect(fx.cards()[0]!.card).toMatchObject({
      autoApplied: true, answered: "allow", options: [], subtitle: "Built-in browser on for 12 bots",
      appSettingRequest: { settingId: "bots.settings", tier: "safe", after: "Built-in browser on for 12 bots" },
    });
    // Still counts as only 1 write against WRITE_BUDGET (10).
    for (let i = 1; i < WRITE_BUDGET; i += 1) {
      expect((await fx.set("rooms.turnTimeoutMinutes", 10 + i)).status).toBe(200);
    }
    expect((await fx.set("rooms.turnTimeoutMinutes", 55)).status).toBe(429);

    expect(await fx.host.undo({ threadId: fx.turn.threadId, requestId: String(fx.cards()[0]!.card.requestId) })).toEqual({ claimed: true, state: "undone" });
    expect(fx.bots.every((bot, index) => (bot as { browser?: boolean }).browser === (index % 2 === 0))).toBe(true);
  });

  it("supports explicit botIds lists across approvalModes, color, model, archived and tools with single Undo", async () => {
    const fx = fixture();
    fx.bots.push({ id: "plum", name: "Plum", color: "coral", threadId: "t-plum", approvalMode: "edits", modelSelection: { instanceId: "claude", model: "haiku", effort: "high" }, toolsOff: ["email"] } as unknown as BotRecord);
    (fx.bots[0] as { toolsOff?: string[] }).toolsOff = ["images"];

    expect((await fx.set("bots.color", JSON.stringify({ botIds: ["kiwi", "clive"], color: "teal" }))).status).toBe(200);
    expect(fx.cards().at(-1)!.card.subtitle).toBe("Make 2 bots (Kiwi, Clive) teal");
    expect(await fx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(fx.bots.slice(0, 2).map((bot) => bot.color)).toEqual(["green", "blue"]);

    expect((await fx.set("bots.approvalModes", JSON.stringify({ botIds: ["kiwi", "clive"], mode: "edits" }))).status).toBe(200);
    expect(await fx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(fx.bots.slice(0, 2).map((bot) => bot.approvalMode)).toEqual(["full", "ask"]);

    expect((await fx.set("bots.model", JSON.stringify({ botIds: "all", instanceId: "claude", model: "opus", effort: "low" }))).status).toBe(200);
    expect(await fx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(fx.bots.map((bot) => bot.modelSelection)).toEqual([
      { instanceId: "claude", model: "opus" },
      { instanceId: "claude", model: "sonnet" },
      { instanceId: "claude", model: "haiku", effort: "high" },
    ]);

    expect((await fx.set("bots.tools", JSON.stringify({ botIds: ["kiwi", "plum"], turnOff: ["pages"] }))).status).toBe(200);
    expect(await fx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(fx.bots[0]!.toolsOff).toEqual(["images"]);
    expect(fx.bots[2]!.toolsOff).toEqual(["email"]);

    expect((await fx.set("bots.archived", JSON.stringify({ botIds: ["clive", "plum"], archived: true }))).status).toBe(200);
    expect(fx.bots.map((bot) => Boolean(bot.hidden))).toEqual([false, true, true]);
    expect(await fx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(fx.bots.map((bot) => Boolean(bot.hidden))).toEqual([false, false, false]);
  });

  it("enforces schema bounds, keeps bots.name single-bot, and retains key-leak and automation guards", async () => {
    const fx = fixture();
    for (const [id, payload] of [
      ["bots.color", { botId: "kiwi", botIds: ["clive"], color: "teal" }],
      ["bots.color", { color: "teal" }],
      ["bots.color", { botIds: [], color: "teal" }],
      ["bots.settings", { botIds: ["kiwi", "clive"] }],
      ["bots.settings", { botId: "kiwi", mascotBody: "not-a-body" }],
      ["bots.settings", { botId: "kiwi", mascotFaceColor: "green" }],
      ["bots.settings", { botId: "kiwi", mascotBodyColor: "red" }],
      ["bots.settings", { botId: "kiwi", mascotMaterial: "plastic" }],
      ["bots.name", { botIds: ["kiwi", "clive"], name: "Twin" }],
    ] as const) {
      expect((await fx.set(id, JSON.stringify(payload))).status, `${id}:${JSON.stringify(payload)}`).toBe(400);
    }
    const leak = await fx.set("bots.settings", JSON.stringify({ botIds: "all", apiKey: OPENAI_KEY }));
    expect(leak.status).toBe(400);
    expect(leak.body.error).toContain("Never put a key or token in the value");
    expect([fx.cards(), fx.botPatches]).toEqual([[], []]);
  });

  it("refuses unknown explicit botIds, empty all-targets, or total effect refusals without spending budget", async () => {
    const fx = fixture();
    expect(await fx.set("bots.settings", JSON.stringify({ botIds: ["kiwi", "ghost"], browser: false }))).toMatchObject({
      status: 409,
      body: { error: "No bot has the id ghost. Use list_bots for the ids." },
    });
    expect(await fx.set("bots.model", JSON.stringify({ botIds: "all", instanceId: "nowhere", model: "x" }))).toMatchObject({
      status: 409,
      body: { error: expect.stringContaining("No engine has the id nowhere") },
    });
    fx.bots[0]!.approvalMode = "custom";
    fx.bots[1]!.approvalMode = "custom";
    expect((await fx.set("bots.approvalModes", JSON.stringify({ botIds: "all", mode: "ask" }))).status).toBe(409);

    const emptyFx = fixture({ emptyRegistryBots: true });
    expect((await emptyFx.set("bots.color", JSON.stringify({ botIds: "all", color: "coral" }))).status).toBe(409);
    expect(fx.cards()).toEqual([]);
    expect(fx.botPatches).toEqual([]);
    expect([emptyFx.cards(), emptyFx.botPatches]).toEqual([[], []]);
    for (let i = 0; i < WRITE_BUDGET; i += 1) {
      expect((await fx.set("rooms.turnTimeoutMinutes", 10 + i)).status).toBe(200);
    }
  });

  it("skips per-bot effect and patchBot refusals without blocking other bots, naming only changed bots on card and Undo", async () => {
    const fx = fixture();
    (fx.bots[0] as { defaultBot?: unknown }).defaultBot = { createdAt: 1 };
    fx.bots.push({ id: "plum", name: "Plum", color: "coral", threadId: "t-plum", approvalMode: "ask", modelSelection: { instanceId: "claude", model: "sonnet" } } as unknown as BotRecord);
    const archived = await fx.set("bots.archived", JSON.stringify({ botIds: "all", archived: true }));
    expect(archived.status).toBe(200);
    expect(archived.body.text).toContain("Kiwi is this place's own bot and is never archived");
    expect(fx.cards()).toHaveLength(1);
    expect(fx.cards()[0]!.card.subtitle).toBe("Archive 2 bots (Clive, Plum): they leave the sidebar and keep their chats");
    expect(fx.botPatches.map((p) => p.botId)).toEqual(["clive", "plum"]);
    expect(await fx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(fx.botPatches.slice(2).map((p) => p.botId)).toEqual(["clive", "plum"]);

    const customFx = fixture({ patchRefusalFor: (botId) => (botId === "clive" ? "Clive is currently busy." : null) });
    const color = await customFx.set("bots.color", JSON.stringify({ botIds: ["kiwi", "clive"], color: "coral" }));
    expect(color.status).toBe(200);
    expect(color.body.text).toContain("Done: Make Kiwi coral.");
    expect(color.body.text).toContain("Clive is currently busy.");
    expect(customFx.cards()).toHaveLength(1);
    expect(customFx.cards()[0]!.card.subtitle).toBe("Make Kiwi coral");
    expect(customFx.botPatches).toEqual([{ botId: "kiwi", body: { color: "coral" } }]);
    expect(await customFx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(customFx.botPatches).toEqual([{ botId: "kiwi", body: { color: "coral" } }, { botId: "kiwi", body: { color: "green" } }]);

    const allFailed = fixture({ patchRefusal: "busy" });
    expect(await allFailed.set("bots.color", JSON.stringify({ botIds: ["kiwi", "clive"], color: "coral" }))).toMatchObject({ status: 409 });
    expect(allFailed.cards()).toEqual([]);
  });

  it("deduplicates repeated botIds and detects stale state on Undo after a bulk edit", async () => {
    const fx = fixture();
    const dedup = await fx.set("bots.color", JSON.stringify({ botIds: ["kiwi", "kiwi"], color: "coral" }));
    expect(dedup.status).toBe(200);
    expect(fx.cards()[0]!.card.subtitle).toBe("Make Kiwi coral");
    expect(fx.botPatches).toEqual([{ botId: "kiwi", body: { color: "coral" } }]);
    expect(await fx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(fx.botPatches).toEqual([{ botId: "kiwi", body: { color: "coral" } }, { botId: "kiwi", body: { color: "green" } }]);

    expect((await fx.set("bots.color", JSON.stringify({ botIds: "all", color: "teal" }))).status).toBe(200);
    fx.bots[1]!.color = "coral";
    expect(await fx.undo()).toMatchObject({ claimed: true, state: "invalid", error: UNDO_STALE, stale: true });
  });

  it("releases the write reservation when all batch patchBot calls refuse", async () => {
    const fx = fixture({ patchRefusal: "busy" });
    for (let i = 0; i < WRITE_BUDGET + 2; i += 1) {
      expect((await fx.set("bots.color", JSON.stringify({ botIds: "all", color: "coral" }))).status).toBe(409);
    }
    for (let i = 0; i < WRITE_BUDGET; i += 1) {
      expect((await fx.set("rooms.turnTimeoutMinutes", 10 + i)).status).toBe(200);
    }
    expect((await fx.set("rooms.turnTimeoutMinutes", 99)).status).toBe(429);
  });

  it("detects stale targeted fields in bots.settings Undo without blocking when unrelated fields change", async () => {
    const fx = fixture();
    fx.bots[0]!.title = "Old A";
    fx.bots[1]!.title = "Old B";
    expect((await fx.set("bots.settings", JSON.stringify({ botIds: "all", title: "Batch" }))).status).toBe(200);
    // Changing an unrelated field keeps Undo valid.
    fx.bots[0]!.color = "teal";
    // Modifying one targeted field must trigger UNDO_STALE instead of clobbering "New B".
    fx.bots[1]!.title = "New B";
    expect(await fx.undo()).toMatchObject({ claimed: true, state: "invalid", error: UNDO_STALE, stale: true });
    expect(fx.bots[0]!.title).toBe("Batch");
    expect(fx.bots[1]!.title).toBe("New B");

    // Restoring targeted field back to applied state lets Undo succeed cleanly even with the unrelated color edit.
    fx.bots[1]!.title = "Batch";
    expect(await fx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(fx.bots[0]!.title).toBe("Old A");
    expect(fx.bots[1]!.title).toBe("Old B");
  });

  it("styles a group of bots' mascots through bots.settings, and Undo restores each look", async () => {
    const fx = fixture();
    const set = await fx.set("bots.settings", JSON.stringify({ botIds: ["kiwi", "clive"], mascotBody: "obj-bull",
      mascotFaceColor: "white", mascotBodyColor: "#123abc", mascotMaterial: "matte" }));
    expect(set.status).toBe(200);
    expect(fx.cards()[0]!.card.subtitle)
      .toBe("Mascot body obj-bull; mascot face colour white; mascot body colour #123abc; mascot material matte for 2 bots (Kiwi, Clive)");
    const got = JSON.parse(String((await fx.host.handle({ action: "get", id: "bots.settings" }, fx.turn)).body.text)) as { allowed: string };
    expect(got.allowed).toContain("obj-bull");
    expect(got.allowed).toContain("metallic");
    expect(fx.botPatches).toEqual([
      { botId: "kiwi", body: { mascotBody: "obj-bull", mascotFaceColor: "white", mascotBodyColor: "#123abc", mascotMaterial: "matte" } },
      { botId: "clive", body: { mascotBody: "obj-bull", mascotFaceColor: "white", mascotBodyColor: "#123abc", mascotMaterial: "matte" } },
    ]);
    expect(await fx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(fx.botPatches.slice(2)).toEqual([
      { botId: "kiwi", body: { mascotBody: "cursor", mascotFaceColor: null, mascotBodyColor: null, mascotMaterial: null } },
      { botId: "clive", body: { mascotBody: "cursor", mascotFaceColor: null, mascotBodyColor: null, mascotMaterial: null } },
    ]);
  });

  it("keeps partially completed Undo retryable while still detecting independent edits before retry", async () => {
    let cliveBusy = false;
    const fx = fixture({ patchRefusalFor: (botId) => (cliveBusy && botId === "clive" ? "Clive is busy" : null) });
    fx.bots[0]!.title = "Old A";
    fx.bots[1]!.title = "Old B";
    expect((await fx.set("bots.settings", JSON.stringify({ botIds: "all", title: "Batch" }))).status).toBe(200);
    expect(fx.botPatches).toEqual([
      { botId: "kiwi", body: { title: "Batch" } },
      { botId: "clive", body: { title: "Batch" } },
    ]);

    cliveBusy = true;
    expect(await fx.undo()).toEqual({ claimed: true, state: "invalid", error: "Clive is busy", status: 409 });
    // Kiwi reverted; Clive remains at "Batch" with only Clive queued for retry.
    expect(fx.bots.map((bot) => bot.title)).toEqual(["Old A", "Batch"]);

    // Independent external edit on Clive before retry still triggers UNDO_STALE.
    cliveBusy = false;
    fx.bots[1]!.title = "External B";
    expect(await fx.undo()).toMatchObject({ claimed: true, state: "invalid", error: UNDO_STALE, stale: true });

    // Once Clive matches the applied state again, retry finishes only Clive without re-patching Kiwi.
    fx.bots[1]!.title = "Batch";
    expect(await fx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(fx.bots.map((bot) => bot.title)).toEqual(["Old A", "Old B"]);
    expect(fx.botPatches).toEqual([
      { botId: "kiwi", body: { title: "Batch" } },
      { botId: "clive", body: { title: "Batch" } },
      { botId: "kiwi", body: { title: "Old A" } },
      { botId: "clive", body: { title: "Old B" } },
    ]);

    // Also verify read()-based bulk Undo (bots.color) refreshes cleanly on partial failure and finishes on retry.
    const colorFx = fixture({ patchRefusalFor: (botId) => (cliveBusy && botId === "clive" ? "Clive is busy" : null) });
    expect((await colorFx.set("bots.color", JSON.stringify({ botIds: "all", color: "coral" }))).status).toBe(200);
    cliveBusy = true;
    expect(await colorFx.undo()).toEqual({ claimed: true, state: "invalid", error: "Clive is busy", status: 409 });
    cliveBusy = false;
    expect(await colorFx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(colorFx.bots.map((bot) => bot.color)).toEqual(["green", "blue"]);
    expect(colorFx.botPatches.filter((patch) => patch.body.color === "green")).toHaveLength(1);
  });
});

describe("the server's teammateSkills and maxTurnToolCalls", () => {
  it("the owner sets either at once with Undo, from Simple or Advanced alike", async () => {
    const { host, set, saved, cards, turn, cfg } = fixture();
    const got = JSON.parse(String((await host.handle({ action: "get", id: "bots.teammateSkills" }, turn)).body.text));
    expect(got).toMatchObject({ value: "apply", allowed: "apply, ask or off", where: expect.stringContaining("Settings → You and your bots → Limits → Lead bot can change teammates' skills"), inSimple: "set it as usual; never switch modes for it" });
    const found = JSON.parse(String((await host.handle({ action: "find", query: "lead bot teammates' skills" }, turn)).body.text)) as Array<{ id: string }>;
    expect(found[0]!.id).toBe("bots.teammateSkills");

    expect((await set("bots.teammateSkills", "ask")).status).toBe(200);
    expect(saved).toEqual([{ teammateSkills: "ask" }]);
    expect(cards()[0]!.card).toMatchObject({ autoApplied: true, appSettingRequest: { settingId: "bots.teammateSkills" } });
    expect(await host.undo({ threadId: turn.threadId, requestId: String(cards()[0]!.card.requestId) })).toEqual({ claimed: true, state: "undone" });
    expect(saved.at(-1)).toEqual({ teammateSkills: "apply" });

    expect(JSON.parse(String((await host.handle({ action: "get", id: "bots.maxTurnToolCalls" }, turn)).body.text))).toMatchObject({ value: "200" });
    expect((await set("bots.maxTurnToolCalls", 60)).status).toBe(200);
    expect(saved.at(-1)).toEqual({ maxTurnToolCalls: 60 });
    expect(cfg.maxTurnToolCalls).toBe(60);
    expect(await host.undo({ threadId: turn.threadId, requestId: String(cards().at(-1)!.card.requestId) })).toEqual({ claimed: true, state: "undone" });
    expect(saved.at(-1)).toEqual({ maxTurnToolCalls: null });
  });

  it("refuses a turn that is not the owner's, and changes nothing", async () => {
    const { set, saved } = fixture({ owner: false, ownerRefusal: "not-owner" });
    for (const [id, value] of [["bots.teammateSkills", "off"], ["bots.maxTurnToolCalls", 60]] as const) {
      const refused = await set(id, value);
      expect(refused.status).toBe(403);
      expect(refused.body.error).toContain("owner's own conversation");
    }
    expect(saved).toEqual([]);
  });

  it("takes only apply, ask or off, and 10 to 1000 tool calls", async () => {
    const { set, saved } = fixture();
    for (const value of ["sometimes", "", true]) expect((await set("bots.teammateSkills", value)).status).toBe(400);
    for (const value of [5, 1001, 60.5, "lots"]) {
      const bad = await set("bots.maxTurnToolCalls", value);
      expect(bad.status).toBe(400);
      expect(bad.body.error).toContain("10 to 1000");
    }
    expect(saved).toEqual([]);
  });
});

describe("a secret on a server", () => {
  const ASKED = "p_aaaaaaaaaaaaaaaaaaaaaa";
  it("posts the secure card to the person who asked in their own conversation, with no server.manage", async () => {
    const { set, credentialCards } = fixture({ server: { refusal: "server-permission", asker: ASKED } });
    const carded = await set("keys.xaiApiKey");
    expect(carded.status, JSON.stringify(carded.body)).toBe(200);
    expect(credentialCards).toEqual([{ credentialId: "xaiApiKey", reason: undefined }]);
  });

  it.each<[string, { refusal: string | null; asker: string | null }, number]>([
    ["a room or a conversation others read", { refusal: "server-conversation", asker: null }, 403],
    ["a routine, a webhook or another person's line", { refusal: "server-request", asker: null }, 403],
  ])("refuses %s, with no card", async (_name, server, status) => {
    const { set, credentialCards } = fixture({ server });
    expect((await set("keys.xaiApiKey")).status).toBe(status);
    expect(credentialCards).toEqual([]);
  });

  it("never takes a value, whoever asks", async () => {
    const { set, credentialCards } = fixture({ server: { refusal: null, asker: ASKED } });
    expect((await set("keys.xaiApiKey", "sk-test-123")).status).toBe(400);
    expect(credentialCards).toEqual([]);
  });
});

describe("a person's own profile on a server", () => {
  const ASKED = "p_aaaaaaaaaaaaaaaaaaaaaa";
  it("is changed by the person who asked in their own conversation, with no server.manage", async () => {
    const { set, saved } = fixture({ server: { refusal: "server-permission", asker: ASKED } });
    for (const [id, value] of [["profile.name", "Ana"], ["profile.aboutMe", "Finance"]] as const) expect([id, (await set(id, value)).status]).toEqual([id, 200]);
    expect(saved).toEqual([{ profile: { name: "Ana" } }, { profile: { aboutMe: "Finance" } }]);
  });

  it.each<[string, { refusal: string | null; asker: string | null }]>([
    ["a room or a conversation others read", { refusal: "server-conversation", asker: null }],
    ["a routine, a webhook or another person's line", { refusal: "server-request", asker: null }],
  ])("is refused in %s", async (_name, server) => {
    const { set, saved } = fixture({ server });
    for (const [id, value] of [["profile.name", "Ana"], ["profile.aboutMe", "Finance"], ["profile.photo", { path: "" }]] as const) expect([id, (await set(id, value)).status]).toEqual([id, 403]);
    expect(saved).toEqual([]);
  });

  it("takes no permission from the person who asked, and the server's from anyone else", () => {
    const asked = fixture({ server: { refusal: "server-permission", asker: ASKED } });
    const other = fixture({ server: { refusal: "server-conversation", asker: null } });
    for (const id of ["profile.name", "profile.aboutMe", "profile.photo", "profile.email"]) {
      expect([id, asked.host.needs({ action: "set", id, value: "x" }, asked.turn)]).toEqual([id, []]);
      expect([id, other.host.needs({ action: "set", id, value: "x" }, other.turn)]).toEqual([id, ["server.manage"]]);
    }
  });
});

describe("what a call takes on a server", () => {
  it("is nothing for finding one's way, the setting's area for one setting, and the server's for the rest", () => {
    const { host } = fixture();
    for (const body of [{ action: "find", query: "dark mode" }, { action: "places" }, { action: "about", query: "bots" }]) expect([body.action, host.needs(body)]).toEqual([body.action, []]);
    expect(host.needs({ action: "get", id: "providers.groq.url" })).toEqual(["providers.manage"]);
    expect(host.needs({ action: "set", id: "mcp.callTimeoutMinutes", value: "5" })).toEqual(["connectors.manage"]);
    expect(host.needs({ action: "set", id: "keys.openaiApiKey" })).toEqual(["providers.manage"]);
    for (const body of [{ action: "doctor" }, { action: "show_card", card: "ai-sign-in" }, { action: "theme" }, { action: "set_theme" }, { action: "undo_theme" }, { action: "made-up" }, {}, { action: "get" }, { action: "set", id: "made-up" }]) {
      expect([body, host.needs(body)]).toEqual([body, ["server.manage"]]);
    }
  });

  it("reads a value as set does, text included, to see whether it lets a bot reach further", () => {
    const { host } = fixture();
    for (const value of [{ botId: "kiwi", mode: "full" }, JSON.stringify({ botId: "kiwi", mode: "full" })]) expect(host.needs({ action: "set", id: "bots.approvalModes", value })).toEqual(["bots.manage", "bots.trust"]);
    expect(host.needs({ action: "set", id: "bots.settings", value: JSON.stringify({ botId: "kiwi", computer: "cloud" }) })).toEqual(["bots.manage", "bots.trust"]);
    expect(host.needs({ action: "set", id: "bots.approvalModes", value: "full" })).toEqual(["bots.manage"]);
  });

  it("find leaves out each setting whoever asked may not read", async () => {
    const { host, turn } = fixture();
    const ids = async (may?: (permission: string) => boolean) => {
      const text = String((await host.handle({ action: "find", query: "model" }, turn, may)).body.text);
      return text.startsWith("[") ? (JSON.parse(text) as { id: string }[]).map((hit) => hit.id) : text;
    };
    expect(await ids()).toEqual(expect.arrayContaining(["bots.model", "providers.openaiCompat.model"]));
    const some = await ids((permission) => permission === "bots.manage");
    expect(some).toContain("bots.model");
    expect(some).not.toContain("providers.openaiCompat.model");
    expect(await ids(() => false)).toContain("No setting you can change matches");
  });
});

describe("app_settings show_card released-addresses", () => {
  const turn = { botId: "kiwi", threadId: "t-kiwi", generation: "g1" };
  const show = (host: ReturnType<typeof fixture>["host"], value?: string) => host.handle({ action: "show_card", card: "released-addresses", ...(value === undefined ? {} : { value }) }, turn);
  const admin = () => fixture({ server: { refusal: "server-permission", asker: "ana" } });

  it("shows the control to the person who asked, keeping the address off the row and out of the answer", async () => {
    const { host, messages } = admin();
    const answer = await show(host, "postgresql://db.company.local");
    expect(answer.status).toBe(200);
    expect(messages).toMatchObject([{ settingsCard: { id: "released-addresses" } }]);
    expect(JSON.stringify([messages, answer.body])).not.toContain("db.company.local");
    expect(suggestedAddresses("ana")).toEqual({ [messages[0]!.id]: "postgres://db.company.local:5432" });
    expect(suggestedAddresses("bia")).toEqual({});
  });

  it.each(["postgres://bob:hunter2@db.local/shop", "http://db.local/reports", "https://db.local?token=s3cret", "db.local", "*.local"])(
    "refuses %s as the address, and shows nothing", async (value) => {
      const { host, messages } = admin();
      const answer = await show(host, value);
      expect(answer.status).toBe(400);
      expect(JSON.stringify(answer.body)).not.toMatch(/hunter2|s3cret/);
      expect(messages).toEqual([]);
    });

  it("shows nothing when no person asked in their own conversation: a routine, a webhook, a teammate", async () => {
    const { host, messages } = fixture({ server: { refusal: null, asker: null } });
    expect((await show(host, "http://db.local")).status).toBe(403);
    expect(messages).toEqual([]);
  });

  it("draws no control in a room", async () => {
    const { host, messages } = fixture({ group: true, server: { refusal: "server-conversation", asker: null } });
    const answer = await show(host, "http://db.local");
    expect(String(answer.body.text)).toContain("not drawn in a room");
    expect(messages).toEqual([]);
  });

  it("takes agents.network, and no server.manage", () => {
    expect(admin().host.needs({ action: "show_card", card: "released-addresses" })).toEqual(["agents.network"]);
    expect(admin().host.needs({ action: "show_card", card: "ai-sign-in" })).toEqual(["server.manage"]);
  });
});

describe("what bots of different groups may do, asked through a bot", () => {
  const ASKED = "p_aaaaaaaaaaaaaaaaaaaaaa";
  const wired = () => {
    let reach: "open" | "coordinators" | "closed" = "coordinators";
    const writes: unknown[] = [];
    readUnitReachWith({ read: () => reach, write: (person, next) => { writes.push([person, next]); reach = next; } });
    return { writes, reach: () => reach };
  };

  it("takes org.manage, not the server's", () => {
    wired();
    const { host, turn } = fixture({ server: { refusal: "server-permission", asker: ASKED } });
    expect(host.needs({ action: "set", id: "org.botReach", value: "open" }, turn)).toEqual(["org.manage"]);
  });

  it("is changed by the person who asked in their own conversation, with a card and Undo", async () => {
    const world = wired();
    const { set, cards, host, turn } = fixture({ server: { refusal: "server-permission", asker: ASKED } });
    const answered = await set("org.botReach", "open");
    expect(answered.status, JSON.stringify(answered.body)).toBe(200);
    expect(world.reach()).toBe("open");
    expect(cards()).toHaveLength(1);
    const undo = (may: (permission: string) => boolean) => host.undo({ threadId: turn.threadId, requestId: String(cards().at(-1)!.card.requestId), may, person: ASKED });
    expect(await undo(() => false)).toMatchObject({ state: "invalid", status: 403 });
    expect(await undo((permission) => permission === "org.manage")).toMatchObject({ state: "undone" });
    expect(world.reach()).toBe("coordinators");
  });

  it.each([["a routine, a webhook or another person's line", { refusal: "server-request", asker: null }], ["a room or a conversation others read", { refusal: "server-conversation", asker: null }]])("is refused in %s", async (_name, server) => {
    const world = wired();
    const { set } = fixture({ server });
    expect((await set("org.botReach", "closed")).status).toBe(403);
    expect(world.writes).toEqual([]);
  });

  it("is never widened in a conversation that read outside content, though it may be narrowed", async () => {
    const world = wired();
    const { set } = fixture({ server: { refusal: null, asker: ASKED }, readOutside: true });
    expect((await set("org.botReach", "open")).status).toBe(403);
    expect(world.reach()).toBe("coordinators");
    expect((await set("org.botReach", "closed", "gen-2")).status).toBe(200);
    expect(world.reach()).toBe("closed");
  });
});

describe("a person's own sidebar folders, arranged by asking", () => {
  const ANA = "p_aaaaaaaaaaaaaaaaaaaaaa", BIA = "p_bbbbbbbbbbbbbbbbbbbbbb";
  const stored = () => {
    const dir = mkdtempSync(join(tmpdir(), "dmz-folders-"));
    const sees: Record<string, { bots: { id: string; name: string }[]; rooms: { id: string; name: string }[] }> = {
      [ANA]: { bots: [{ id: "kiwi", name: "Kiwi" }, { id: "fern", name: "Fern" }], rooms: [{ id: "r1", name: "Launch" }] },
      [BIA]: { bots: [{ id: "kiwi", name: "Kiwi" }], rooms: [] },
    };
    const store = createSidebarFolders(dir);
    return { store, deps: { of: store.of, save: store.save, seen: (person: string) => sees[person] ?? { bots: [], rooms: [] } } };
  };
  const as = (folders: FolderSettingDeps, asker: string | null, person?: string, refusal: string | null = null) =>
    fixture({ folders, server: { refusal, asker, ...(person ? { person } : {}) } });
  const value = [{ name: "Work", bots: ["kiwi", "fern"], rooms: ["r1"] }];

  it("saves the asking person's own, says it by name on the card, and undoes it", async () => {
    const { store, deps } = stored();
    const fx = as(deps, ANA, undefined, "server-permission");
    expect(fx.host.needs({ action: "set", id: "sidebar.folders", value }, fx.turn)).toEqual([]);
    expect(await fx.set("sidebar.folders", value)).toMatchObject({ status: 200 });
    expect(store.of(ANA)).toEqual(value);
    expect(store.of(BIA)).toEqual([]);
    expect(JSON.stringify(fx.cards()[0]!.card)).toContain("Work (Kiwi, Fern, Launch)");
    await fx.host.undo({ threadId: fx.turn.threadId, requestId: String(fx.cards()[0]!.card.requestId), person: ANA });
    expect(store.of(ANA)).toEqual([]);
  });

  it("reads each person only their own", async () => {
    const { store, deps } = stored();
    store.save(ANA, value);
    const got = async (person: string) => {
      const fx = as(deps, person);
      return String((await fx.host.handle({ action: "get", id: "sidebar.folders" }, fx.turn)).body.text);
    };
    expect(JSON.parse(JSON.parse(await got(ANA)).value)).toEqual(value);
    expect(JSON.parse(JSON.parse(await got(BIA)).value)).toEqual([]);
  });

  it("refuses an id the person does not see in the words it uses for one that does not exist", async () => {
    const { store, deps } = stored();
    const fx = as(deps, BIA);
    const hidden = await fx.set("sidebar.folders", [{ name: "Work", bots: ["fern"] }]);
    const missing = await fx.set("sidebar.folders", [{ name: "Work", bots: ["nope"] }]);
    expect(hidden.status).toBe(409);
    expect(String(hidden.body.error).replace("fern", "X")).toBe(String(missing.body.error).replace("nope", "X"));
    expect(store.of(BIA)).toEqual([]);
  });

  it("neither reads nor writes for a turn nobody asked in their own conversation", async () => {
    const { store, deps } = stored();
    store.save(ANA, value);
    for (const fx of [as(deps, null, ANA, "server-request"), as(deps, null)]) {
      expect(String((await fx.host.handle({ action: "get", id: "sidebar.folders" }, fx.turn)).body.text)).not.toContain("Work");
      expect(String((await fx.host.handle({ action: "find", query: "my folders" }, fx.turn)).body.text)).not.toContain("Work");
      expect((await fx.set("sidebar.folders", [])).status).toBe(403);
    }
    expect(store.of(ANA)).toEqual(value);
  });
});

describe("the bot card's model fields (bots.settings)", () => {
  const BACKUP = [{ instanceId: "openai-compat-gw", model: "small" }, { instanceId: "claude", model: "sonnet" }];
  const settings = (value: Record<string, unknown>) => JSON.stringify({ botId: "kiwi", ...value });

  it("sets backup models, the image model and light turns, and Undo puts each back as the bot ran on it", async () => {
    const fx = fixture();
    expect((await fx.set("bots.settings", settings({ fallback: BACKUP, imageModelSelection: { instanceId: "claude", model: "opus" }, lightPeerTurns: true }))).status).toBe(200);
    expect(fx.cards().at(-1)!.card.subtitle).toBe("Set Kiwi's backup models to Gateway small, Claude sonnet; Use Claude, model opus, for Kiwi's images; Turn on light turns for teammates on Kiwi");
    expect(await fx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(fx.botPatches.at(-1)).toEqual({ botId: "kiwi", body: { fallback: [], imageModelSelection: null, lightPeerTurns: false } });
  });

  it("removes them, saying so, beside a field said by name", async () => {
    const fx = fixture();
    Object.assign(fx.bots[0]!, { fallback: BACKUP, imageModelSelection: { instanceId: "claude", model: "opus" }, lightPeerTurns: true });
    expect((await fx.set("bots.settings", settings({ fallback: [], imageModelSelection: null, lightPeerTurns: false, memoryEnabled: false }))).status).toBe(200);
    expect(fx.cards().at(-1)!.card.subtitle).toBe("Kiwi: memory off; Remove Kiwi's backup models; Kiwi reads images with its own model; Turn off light turns for teammates on Kiwi");
    expect(await fx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(fx.botPatches.at(-1)).toEqual({ botId: "kiwi", body: { fallback: BACKUP, imageModelSelection: { instanceId: "claude", model: "opus" }, lightPeerTurns: true, memoryEnabled: true } });
  });

  it("names the fields for many bots at once", async () => {
    const fx = fixture();
    expect((await fx.set("bots.settings", JSON.stringify({ botIds: "all", lightPeerTurns: true }))).status).toBe(200);
    expect(fx.cards().at(-1)!.card.subtitle).toBe("Light turns for teammates on for 2 bots (Kiwi, Clive)");
  });

  it("refuses an engine that does not exist, and more than five backups, changing nothing", async () => {
    const fx = fixture();
    expect((await fx.set("bots.settings", settings({ fallback: [{ instanceId: "nope", model: "m" }] }))).body.error).toMatch(/No engine has the id nope/);
    expect((await fx.set("bots.settings", settings({ imageModelSelection: { instanceId: "nope", model: "m" } }))).body.error).toMatch(/No engine has the id nope/);
    expect((await fx.set("bots.settings", settings({ fallback: Array.from({ length: 6 }, (_, i) => ({ instanceId: "claude", model: `m${i}` })) }))).status).toBe(400);
    expect(fx.botPatches).toEqual([]);
    expect(fx.cards()).toEqual([]);
  });

  it("sets who checks the work, names them, and Undo takes the check back", async () => {
    const fx = fixture();
    expect((await fx.set("bots.settings", settings({ checkWork: { checker: "clive" } }))).status).toBe(200);
    expect(fx.cards().at(-1)!.card.subtitle).toBe("Turn on check before done for Kiwi, checked by Clive");
    expect(await fx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(fx.botPatches.at(-1)).toEqual({ botId: "kiwi", body: { checkWork: null } });
    await fx.set("bots.settings", settings({ checkWork: {} }));
    expect(fx.cards().at(-1)!.card.subtitle).toBe("Turn on check before done for Kiwi, checked by another model");
    await fx.set("bots.settings", settings({ checkWork: null }));
    expect(fx.cards().at(-1)!.card.subtitle).toBe("Turn off check before done for Kiwi");
    // The bot reaches itself and still never checks its own work.
    expect((await fx.set("bots.settings", settings({ checkWork: { checker: "kiwi" } }))).body.error).toBe("checkWork.checker must be another bot here that you can reach");
  });

  // Security invariant: the write is the server's own, so the person's reach of the checker is asked before it.
  it("refuses a checker the person does not reach as one that is not there, and the bot itself", async () => {
    const asked: unknown[] = [];
    const fx = fixture({ server: { refusal: null, asker: "ana" }, seesBot: (person, botId) => { asked.push([person, botId]); return false; } });
    const hidden = (await fx.set("bots.settings", settings({ checkWork: { checker: "clive" } }))).body.error;
    expect(hidden).toBe("checkWork.checker must be another bot here that you can reach");
    expect(asked).toContainEqual(["ana", "clive"]);
    expect((await fx.set("bots.settings", settings({ checkWork: { checker: "nobody" } }))).body.error).toBe(hidden);
    expect((await fx.set("bots.settings", settings({ checkWork: { checker: "kiwi" } }))).body.error).toBe(hidden);
    expect(fx.botPatches).toEqual([]);
  });

  it("names no checker in server mode when nobody can say what the person reaches", async () => {
    const fx = fixture({ server: { refusal: null, asker: "ana" } });
    expect((await fx.set("bots.settings", settings({ checkWork: { checker: "clive" } }))).status).toBe(409);
    expect(fx.botPatches).toEqual([]);
  });

  it("makes the bot ask before sending, never the opposite, and Undo goes back to the rule it had or to none", async () => {
    const fx = fixture();
    expect((await fx.set("bots.settings", settings({ outbound: "allow" }))).body.error).toBe('Letting Kiwi send without asking is a person\'s to do, in "Sending on your behalf", under "What it can do on its own" on Kiwi\'s card in the Studio. Tell the user where.');
    expect(fx.botPatches).toEqual([]);
    expect((await fx.set("bots.settings", settings({ outbound: "ask" }))).status).toBe(200);
    expect(fx.cards().at(-1)!.card.subtitle).toBe("Make Kiwi ask before sending on a person's behalf");
    expect(await fx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(fx.botPatches.at(-1)).toEqual({ botId: "kiwi", body: { outbound: null } });
    Object.assign(fx.bots[0]!, { outbound: { policy: "allow" } });
    await fx.set("bots.settings", settings({ outbound: "ask" }));
    expect(await fx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(fx.botPatches.at(-1)).toEqual({ botId: "kiwi", body: { outbound: { policy: "allow" } } });
  });

  it("turns paid research off, and never on", async () => {
    const fx = fixture();
    expect((await fx.set("bots.settings", settings({ xResearch: true }))).body.error).toBe('Turning on research the company pays for is a person\'s to do, in "Research", under "Capabilities", under "What it can do on its own" on Kiwi\'s card in the Studio. Tell the user where.');
    expect(fx.botPatches).toEqual([]);
    expect((await fx.set("bots.settings", settings({ xResearch: false }))).status).toBe(200);
  });

  it("takes keys off the always-allowed list, and only keys that are on it", async () => {
    const fx = fixture();
    Object.assign(fx.bots[0]!, { alwaysAllow: ["Bash", "Edit"] });
    expect((await fx.set("bots.settings", settings({ stopAlwaysAllowing: ["Write"] }))).body.error).toBe("Kiwi doesn't always allow Write");
    expect((await fx.set("bots.settings", settings({ alwaysAllow: ["Bash", "Edit", "Write"] }))).status).toBe(400);
    expect(fx.botPatches).toEqual([]);
    expect((await fx.set("bots.settings", settings({ stopAlwaysAllowing: ["Bash"] }))).status).toBe(200);
    expect(fx.cards().at(-1)!.card.subtitle).toBe("Stop always allowing Bash on Kiwi");
    expect(fx.botPatches.at(-1)).toEqual({ botId: "kiwi", body: { alwaysAllow: ["Edit"] } });
    expect(await fx.undo()).toEqual({ claimed: true, state: "undone" });
    expect(fx.botPatches.at(-1)).toEqual({ botId: "kiwi", body: { alwaysAllow: ["Bash", "Edit"] } });
  });

  // Security invariant: putting a key back stops a tool from asking, which takes bots.trust on the screen too.
  it("puts a key back by Undo only for who holds bots.trust", async () => {
    const fx = fixture({ server: { refusal: null, asker: "ana" } });
    Object.assign(fx.bots[0]!, { alwaysAllow: ["Bash"] });
    await fx.set("bots.settings", settings({ stopAlwaysAllowing: ["Bash"] }));
    const requestId = String(fx.cards().at(-1)!.card.requestId);
    const undo = (held: string[]) => fx.host.undo({ threadId: "t-kiwi", requestId, person: "bia", may: (permission) => held.includes(permission) });
    expect(await undo(["server.manage", "bots.manage"])).toMatchObject({ status: 403 });
    expect(await undo(["server.manage", "bots.manage", "bots.trust"])).toEqual({ claimed: true, state: "undone" });
  });
});

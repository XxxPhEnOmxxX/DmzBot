// The New bot screen on the real server (2026-12-28-04): the bot is born with the limits the person chose, in the request
// that makes it. One made open and limited after is open in between, and stays open when the second request never lands.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Any = Record<string, any>;
// The screen's own code, which the server's types do not reach: loaded by path.
const load = (path: string): Promise<Any> => import(path);
const { BotCreationDraft, EMPTY_BOT_DEFAULTS } = await load("../../src/lib/bot-creation-draft.ts");
const { createConfiguredBot } = await load("../../src/lib/create-configured-bot.ts");
const { forgetIdentity, reloadIdentity } = await load("../../src/identity/use-identity.ts");
let server: IdentityServer, owner: string, creator: string;

/** The screen as `cookie`'s person has it, with what each of its requests was answered. */
async function screen(cookie: string) {
  const answers: Array<{ call: string; body: Any }> = [];
  vi.stubGlobal("fetch", async (path: string) => {
    const answer = await server.answer("GET", String(path), cookie);
    return Response.json(answer.body, { status: answer.status });
  });
  forgetIdentity();
  await reloadIdentity();
  const request = async (path: string, init?: RequestInit) => {
    const answer = await server.answer(init?.method ?? "GET", path, cookie, {}, init?.body ? JSON.parse(String(init.body)) : undefined);
    answers.push({ call: `${init?.method ?? "GET"} ${path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ":id")}`, body: answer.body as Any });
    if (answer.status >= 300) throw new Error(`${answer.status} ${JSON.stringify(answer.body)}`);
    return answer.body;
  };
  return { answers, request };
}
const saved = (id: string) => (JSON.parse(readFileSync(join(dirname(server.dumpPath), "bots.json"), "utf8")) as Any[]).find((bot) => bot.id === id)!;
const draftWith = (profile: Any) => {
  const draft = new BotCreationDraft(structuredClone(EMPTY_BOT_DEFAULTS), () => {});
  draft.patch(profile);
  return draft;
};

const FAKES = fileURLToPath(new URL("../testing/", import.meta.url));
beforeAll(async () => {
  server = await startIdentityServer({}, { instances: {
    claude: { driver: "claudeAgent", displayName: "Fixture", config: { cli: join(FAKES, "fake-claude-cli.ts") } },
    codex: { driver: "codex", displayName: "Codex", config: { cli: join(FAKES, "fake-codex-app-server.ts") } },
  } });
  owner = server.ownerCookie(); creator = server.cookieFor(["bots.create"]);
}, 120_000);
afterAll(async () => { vi.unstubAllGlobals(); forgetIdentity(); await server?.stop(); });

it("an administrator's bot has every limit in the answer that makes it, and nothing is sent after", async () => {
  const { answers, request } = await screen(owner);
  const limits = { approvalMode: "ask", composio: false, browser: false, helperModel: false, voiceNotes: false, computer: "off", mcpServers: [], connectorTools: { gmail: { tools: ["GMAIL_FETCH_EMAILS"] } }, toolScope: { deny: ["native:Bash"] } };
  const { bot } = await createConfiguredBot(draftWith({ name: "Fechado", ...limits }), request);
  expect(answers[0]!.call).toBe("POST /api/bots");
  expect(answers[0]!.body.bot).toMatchObject(limits);
  expect(answers.map(({ call }) => call)).toEqual(["POST /api/bots"]);
  expect(saved(bot.id)).toMatchObject(limits);
});

it("Full access chosen on the screen is the bot's and its first conversation's", async () => {
  const { request } = await screen(owner);
  const { bot } = await createConfiguredBot(draftWith({ name: "Aberto", approvalMode: "full" }), request);
  const listed = ((await server.answer("GET", "/api/bots", owner)).body as Any).bots.find((one: Any) => one.id === bot.id);
  expect(listed.approvalMode).toBe("full");
  expect((listed.tasks as Any[]).map((task) => task.approvalMode ?? listed.approvalMode)).toEqual(["full"]);
});

it("whoever only makes bots gets their own already limited too", async () => {
  const { answers, request } = await screen(creator);
  const limits = { composio: false, browser: false, helperModel: false, voiceNotes: false, mcpServers: [], connectorTools: {} };
  const { bot } = await createConfiguredBot(draftWith({ name: "Do membro", ...limits }), request);
  expect(answers[0]!.body.bot).toMatchObject(limits);
  expect(saved(bot.id)).toMatchObject(limits);
});

it("what the owner may not change after, they may not set at creation", async () => {
  for (const settings of [{ computer: "local" }, { cwd: "/" }, { approvalMode: "full" }, { computer: "cloud" }, { alwaysAllow: ["Bash"] }]) {
    const answer = await server.answer("POST", "/api/bots", creator, {}, { name: "Não", useDefaults: false, settings });
    expect(answer.status, JSON.stringify(settings)).toBe(403);
  }
});

it("every value the screen offers makes a bot that has it", async () => {
  const [{ MADE_WITH }, { approvalModeOptions }, { worksOnChoices }, wire, avatar, { REPLY_STYLES }, { VOICE_PLAYBACK_RATES }, { BOT_BODY_IDS }, { avatarIds }] = await Promise.all([
    "../../src/lib/create-configured-bot.ts", "../../src/lib/approval-mode-options.ts", "../../src/components/WorksOnGrid.tsx", "../../packages/phone-protocol/src/wire.ts",
    "../../packages/phone-protocol/src/bot-avatar.ts", "../../packages/phone-protocol/src/reply-style.ts", "../../shared/voice-playback.ts",
    "../../packages/phone-protocol/src/bot-body.ts", "../../packages/phone-protocol/src/ipe-avatar.ts",
  ].map(load)) as Any[];
  const either = [true, false], text = ["Texto"];
  // The looks are long lists of one kind each: two of them stand for the rest.
  const offered: Record<string, readonly unknown[]> = {
    approvalMode: (approvalModeOptions() as Any[]).map(({ mode }) => mode),
    computer: (worksOnChoices() as Any[][]).map(([mode]) => mode), cloudBackend: ["box", "vps"], autoStartVps: either, cwd: [dirname(server.dumpPath), null],
    composio: either, connectorTools: [{}, { gmail: { tools: "*" } }, { gmail: { tools: ["GMAIL_FETCH_EMAILS"] } }, null], mcpServers: [[], null],
    toolScope: [{ allow: [] }, { deny: ["native:Bash"] }, null], alwaysAllow: [[], ["Read"]], browser: either, browserProfile: ["guest", null], helperModel: either,
    name: text, title: ["", ...text], description: ["", ...text], soul: ["", ...text], notifications: either, color: wire.MASCOT_COLOR_NAMES.slice(0, 2),
    avatarId: avatarIds.slice(0, 2), avatarUrl: ["", null], avatarCrop: avatar.BOT_AVATAR_CROPS, avatarZoom: [1, 3], avatarFocusX: [0, 1], avatarFocusY: [0, 1],
    mascotBody: BOT_BODY_IDS.slice(0, 2), mascotFaceColor: [...avatar.MASCOT_FACE_COLORS, null], mascotBodyColor: ["#aabbcc", null], mascotMaterial: [...avatar.MASCOT_MATERIALS, null], mascotExpression: ["focused", null],
    voice: ["", "nova"], voicePlaybackRate: [...VOICE_PLAYBACK_RATES, null], speakReplies: either, replyStyle: REPLY_STYLES, lightPeerTurns: either,
    parkDirectMessages: either, voiceNotes: either, voiceNoteEveryReply: [true, false, null],
    modelSelection: [undefined, "low", "medium", "high"].map((effort) => ({ instanceId: "claude", model: "claude-sonnet-5", ...(effort ? { effort } : {}) })),
  };
  expect(Object.keys(offered).sort(), "a choice the screen gained needs its values here").toEqual(Object.keys(MADE_WITH).sort());

  const instances = (await server.answer("GET", "/api/instances", owner)).body.instances as Any[];
  const codex = { instanceId: "codex", model: instances.find(({ instanceId }) => instanceId === "codex")!.models.default };
  const { answers, request } = await screen(owner);
  const refused: string[] = [];
  for (const [field, values] of Object.entries(offered)) for (const value of values) {
    const said = `${field} ${JSON.stringify(value)}`;
    // Custom belongs to one kind of engine.
    const custom = value === "custom" ? { modelSelection: codex } : {};
    const before = answers.length, draft = draftWith({ name: "Escolha", ...custom, [field]: value });
    try {
      const { bot } = await createConfiguredBot(draft, request);
      const has = saved(bot.id)[field];
      if (field !== "modelSelection" && value !== null && value !== "" && JSON.stringify(has) !== JSON.stringify(value)) refused.push(`${said}: saved ${JSON.stringify(has)}`);
      const calls = answers.slice(before).map(({ call }) => call);
      const more = field === "approvalMode" && (value === "full" || value === "custom") ? (value === "custom" ? 2 : 1) : 0;
      if (calls.length !== 1 + more) refused.push(`${said}: ${calls.join(", ")}`);
      // An installation holds 100 bots.
      expect((await server.answer("DELETE", `/api/bots/${bot.id}`, owner)).status).toBeLessThan(300);
    } catch (error) { refused.push(`${said}: ${error instanceof Error ? error.message : String(error)}`); }
  }
  expect(refused).toEqual([]);
}, 120_000);

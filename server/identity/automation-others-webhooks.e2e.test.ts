// Another person's webhook or app trigger is changed only by its author or by who may take it over (2026-12-17-46).
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-others-hooks-"));
const dump = join(folder, "spawn.json");
const MODEL = { instanceId: "claude", model: "claude-sonnet-5-5" };
const ACTIONS = ["delete", "pause", "rename"] as const;
type Action = (typeof ACTIONS)[number];
type Item = { id: string; name: string; enabled: boolean };

let server: IdentityServer;
let owner: string, bia: string, mallory: string, carla: string, dana: string;
let shared: string, hidden: string;
const hooks = new Map<string, string>();

const keyOf = async (who: string) => {
  const { email } = (await server.answer("GET", "/api/identity/me", who)).body.person as { email: string };
  return ((await server.answer("GET", "/api/team/people", owner)).body.people as { key: string; email: string }[]).find((one) => one.email === email)!.key;
};
const found = async (kind: "webhooks" | "app-triggers", id: string) =>
  ((await server.answer("GET", `/api/${kind}`, bia)).body[kind === "webhooks" ? "webhooks" : "triggers"] as Item[]).find((one) => one.id === id);
const change = (kind: "webhooks" | "app-triggers", id: string, who: string, action: Action) => action === "delete"
  ? server.answer("DELETE", `/api/${kind}/${id}`, who)
  : server.answer("PATCH", `/api/${kind}/${id}`, who, {}, action === "pause" ? { enabled: false } : { name: "TAKEN-OVER" });
async function untouched(kind: "webhooks" | "app-triggers", id: string, name: string, status: number) {
  const now = await found(kind, id);
  expect({ refused: status >= 400, kept: Boolean(now), enabled: now?.enabled, name: now?.name }, `answered ${status}`)
    .toEqual({ refused: true, kept: true, enabled: true, name });
}
async function hook(bot: string, name: string) {
  const made = await server.answer("POST", "/api/webhooks", bia, {}, { name, prompt: `${name} secret instructions`, botId: bot });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  return (made.body.webhook as Item).id;
}

async function turnOf(who: string, marker: string) {
  const threadId = ((await server.answer("POST", `/api/bots/${shared}/tasks`, who)).body.task as { threadId: string }).threadId;
  rmSync(dump, { force: true });
  expect((await server.answer("POST", `/api/bots/${shared}/messages`, who, {}, { text: marker, threadId })).status).toBeLessThan(300);
  let raw = "";
  for (const until = Date.now() + 30_000; !(raw.includes(marker) && raw.includes("DMZ_COMMS_TOKEN"));) {
    if (Date.now() > until) throw new Error(`no turn carried ${marker}`);
    await new Promise((done) => setTimeout(done, 100));
    raw = existsSync(dump) ? readFileSync(dump, "utf8") : "";
  }
  const token = (JSON.parse(raw) as { mcpConfig: { mcpServers: { agents: { env: { DMZ_COMMS_TOKEN: string } } } } }).mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN;
  return {
    ask: (triggerId: string, action: Action) => server.answer("POST", "/api/internal/trigger-requests", undefined, { authorization: `Bearer ${token}` }, {
      fromBotId: shared, fromThreadId: threadId, triggerId,
      ...(action === "rename" ? { action: "update", changes: { name: "TAKEN-OVER" } } : { action }),
    }),
    stop: () => server.answer("POST", `/api/bots/${shared}/interrupt`, who, {}, { threadId }),
  };
}

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_MODE: "hang" });
  owner = server.ownerCookie();
  bia = server.cookieFor(["webhooks.create", "bots.manage"]); // without bots.manage, webhooks.create counts for nothing yet
  mallory = server.cookieFor(["routines.create", "webhooks.create"]); // an ordinary person
  carla = server.cookieFor([]); // only uses bots
  dana = server.cookieFor(["routines.create"]); // makes routines, no webhooks
  const bot = async (name: string) => ((await server.answer("POST", "/api/bots", owner, {}, withOnly({ name, modelSelection: MODEL }, "automations"))).body.bot as { id: string }).id;
  shared = await bot("Shared");
  hidden = await bot("Hidden");
  expect((await server.answer("PUT", `/api/bots/${shared}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
  const biaKey = await keyOf(bia);
  expect((await server.answer("PUT", `/api/bots/${hidden}/access`, owner, {}, { everyone: "none", people: { [biaKey]: "chat" } })).status).toBe(200);
  const now = Date.now();
  const trigger = (id: string, botId: string) => ({
    id, name: id, prompt: `${id} secret instructions`, botId, runOn: "computer", enabled: true, app: "gmail", appName: "Gmail", event: "GMAIL_NEW_GMAIL_MESSAGE",
    eventName: "New message", delivery: "instant", accountId: "account", config: {}, remote: { state: "pending" }, createdBy: biaKey, received: 0, filtered: 0, createdAt: now, updatedAt: now,
  });
  const triggers = [shared, hidden].flatMap((botId) => ["mallory", "carla"].flatMap((who) => ACTIONS.map((action) => trigger(`app-${who}-${botId === shared ? "shared" : "hidden"}-${action}`, botId))));
  triggers.push(...["mallory", "carla", "dana"].flatMap((who) => ACTIONS.map((action) => trigger(`app-tool-${who}-${action}`, shared))));
  for (const who of ["mallory", "carla"]) for (const [where, botId] of [["shared", shared], ["hidden", hidden]] as const) {
    for (const action of ACTIONS) hooks.set(`${who}-${where}-${action}`, await hook(botId, `hook-${who}-${where}-${action}`));
  }
  for (const who of ["mallory", "carla", "dana"]) for (const action of ACTIONS) hooks.set(`tool-${who}-${action}`, await hook(shared, `hook-tool-${who}-${action}`));
  await server.restart((dataDir) => writeFileSync(join(dataDir, "app-triggers.json"), JSON.stringify({ version: 1, pollerId: "poller-0000000001", cursor: 0, triggers })));
}, 200_000);
afterAll(async () => { await server?.stop(); rmSync(folder, { recursive: true, force: true }); });

for (const [who, what] of [["mallory", "someone with webhooks.create who is not its author"], ["carla", "someone who only uses bots"]] as const) {
  describe(what, () => {
    const cookie = () => (who === "mallory" ? mallory : carla);
    for (const where of ["shared", "hidden"] as const) for (const action of ACTIONS) {
      const place = where === "shared" ? "a bot they use" : "a bot they cannot see";
      it(`cannot ${action} another person's webhook on ${place}`, async () => {
        const id = hooks.get(`${who}-${where}-${action}`)!;
        await untouched("webhooks", id, `hook-${who}-${where}-${action}`, (await change("webhooks", id, cookie(), action)).status);
      }, 60_000);
      it(`cannot ${action} another person's app trigger on ${place}`, async () => {
        const id = `app-${who}-${where}-${action}`;
        await untouched("app-triggers", id, id, (await change("app-triggers", id, cookie(), action)).status);
      }, 60_000);
    }
  });
}

for (const [who, what] of [["mallory", "someone with webhooks.create"], ["carla", "someone who only uses bots"], ["dana", "someone with routines.create alone"]] as const) {
  describe(`the bot's tool in the conversation of ${what}`, () => {
    for (const action of ACTIONS) for (const kind of ["webhooks", "app-triggers"] as const) {
      it(`cannot ${action} another person's ${kind === "webhooks" ? "webhook" : "app trigger"}`, async () => {
        const id = kind === "webhooks" ? hooks.get(`tool-${who}-${action}`)! : `app-tool-${who}-${action}`;
        const name = kind === "webhooks" ? `hook-tool-${who}-${action}` : id;
        const turn = await turnOf({ mallory, carla, dana }[who], `${who} asks to ${action} ${kind}`);
        const answer = await turn.ask(id, action);
        await turn.stop();
        await untouched(kind, id, name, answer.status);
      }, 90_000);
    }
  });
}

describe("what these cases rest on", () => {
  it("is a tool that works for the author", async () => {
    const own = await hook(shared, "hook-control");
    const turn = await turnOf(bia, "bia pauses her own");
    const got = await turn.ask(own, "pause");
    await turn.stop();
    expect(got.status, JSON.stringify(got.body)).toBe(201);
  }, 90_000);
});

describe("someone who only uses the bot, reading", () => {
  for (const kind of ["webhooks", "app-triggers"] as const) {
    it(`does not read another person's ${kind === "webhooks" ? "webhook" : "app trigger"} instructions`, async () => {
      expect(JSON.stringify((await server.answer("GET", `/api/${kind}`, carla)).body)).not.toContain("secret instructions");
    });
  }
});

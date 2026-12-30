// Pausing a group on the real server (2026-12-13-11 F6b): it pauses the bots of the group and of the groups below it on
// every way in, and only whoever manages that branch may pause or resume it.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

type Json = Record<string, any>;
const folder = mkdtempSync(join(tmpdir(), "dmz-group-pause-"));
const dump = join(folder, "spawn.json"), prompts = join(folder, "prompts.jsonl");
const prompted = () => (existsSync(prompts) ? readFileSync(prompts, "utf8") : "");
const flow = JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as { nodes: Json[]; links: Json[] };
const MODEL = { instanceId: "claude", model: "claude-sonnet-5-5" };
let server: IdentityServer;
let owner: string, gina: string, rui: string, plain: string;
let south: string, desk: string, north: string;
let caixa: Json, filial: Json, fora: Json, colega: Json;

const call = (who: string, method: string, path: string, body?: unknown) => server.answer(method, path, who, {}, body ?? {});
const ok = async (who: string, method: string, path: string, body?: unknown): Promise<Json> => {
  const answer = await call(who, method, path, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
  return answer.body;
};
const me = async (cookie: string) => (await ok(cookie, "GET", "/api/identity/me")).person as { id: string };
const send = (bot: Json, text: string) => call(owner, "POST", `/api/bots/${bot.id}/messages`, { text, threadId: bot.threadId, sendId: randomUUID() });
const pause = (who: string, unit: string, paused: boolean) => call(who, "PUT", `/api/org/units/${unit}/pause`, { paused });
const interrupt = (bot: Json) => call(owner, "POST", `/api/bots/${bot.id}/interrupt`, { threadId: bot.threadId });

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_PROMPTS: prompts, FAKE_CLAUDE_MODE: "hang" });
  owner = server.ownerCookie();
  [gina, rui, plain] = [server.cookieFor([]), server.cookieFor([]), server.cookieFor([])];
  const unit = async (name: string, parentId?: string) => ((await ok(owner, "POST", "/api/org/units", { name, ...(parentId ? { parentId } : {}) })).unit as Json).id as string;
  south = await unit("Sul");
  desk = await unit("Balcão", south);
  north = await unit("Norte");
  await ok(owner, "PUT", `/api/org/units/${south}/people/${(await me(gina)).id}`, { role: "responsible" });
  await ok(owner, "PUT", `/api/org/units/${north}/people/${(await me(rui)).id}`, { role: "responsible" });
  await ok(owner, "PUT", `/api/org/units/${desk}/people/${(await me(plain)).id}`, { role: "member" });
  const bot = async (name: string, unitId: string) => {
    const made = (await ok(owner, "POST", "/api/bots", withOnly({ name, modelSelection: MODEL }, "teamwork"))).bot as Json;
    await ok(owner, "PUT", `/api/bots/${made.id}/unit`, { unitId });
    return made;
  };
  caixa = await bot("Caixa", south);
  filial = await bot("Filial", desk);
  fora = await bot("Fora", north);
  colega = await bot("Colega", south); // the same people as Caixa, so the two can share a room
}, 180_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

describe("pausing a group", () => {
  it("is for who manages that branch, checked by the server", async () => {
    expect((await pause(plain, south, true)).status).toBe(403);
    expect((await pause(rui, south, true)).status).toBe(403);
    expect((await pause(gina, north, true)).status).toBe(403);
    expect((await pause(gina, "nope", true)).status).toBe(404);
    expect((await ok(owner, "GET", "/api/paused")).units ?? []).toEqual([]);
  }, 30_000);

  it("holds the bots of the group and of the groups below, on a message, a room, a routine and a webhook", async () => {
    const routine = (await ok(owner, "POST", "/api/routines", { name: "Morning", prompt: "Count.", botId: filial.id, enabled: true, schedule: { type: "once", at: Date.now() + 86_400_000 } })).routine as Json;
    const webhook = (await ok(owner, "POST", "/api/webhooks", { name: "Hook", prompt: "Read it.", botId: caixa.id })).webhook as Json;
    const room = (await ok(owner, "POST", "/api/groups", { name: "Balcão todo", memberIds: [caixa.id, colega.id] })).group as Json;

    const answer = await pause(gina, south, true);
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    expect(answer.body.units).toEqual([south]);
    expect([...answer.body.heldBots as string[]].sort()).toEqual([caixa.id, colega.id, filial.id].sort());

    for (const bot of [caixa, filial]) {
      const refused = await send(bot, "Hello.");
      expect(refused.status).toBe(409);
      expect(refused.body).toMatchObject({ code: "bot_held" });
      expect(JSON.stringify(refused.body)).toContain("Sul group");
    }
    rmSync(dump, { force: true });
    await call(owner, "POST", `/api/groups/${room.id}/messages`, { text: "@Caixa ROOMWORD", sendId: randomUUID() });
    await call(owner, "POST", `/api/routines/${routine.id}/run`);
    await call(owner, "POST", `/api/webhooks/${webhook.id}/test`);
    await vi.waitFor(async () => {
      const runs = (await ok(owner, "GET", "/api/routines")).runs as Json[];
      // The routine run (Filial's) and the webhook delivery (Caixa's) each leave their row, refused by the group.
      for (const bot of [filial, caixa]) expect(runs.filter((run) => run.botId === bot.id).map((run) => String(run.error)).join("\n")).toContain("Sul group");
    }, { timeout: 30_000, interval: 250 });
    await new Promise((done) => setTimeout(done, 1_500));
    expect(existsSync(dump) ? readFileSync(dump, "utf8") : "").not.toMatch(/ROOMWORD|Count\.|Read it\./);
    // The group beside it keeps working.
    expect((await send(fora, "Hello.")).status).toBeLessThan(300);
  }, 90_000);

  it("tells the group's screen what holds it, to who manages it", async () => {
    expect((await ok(gina, "GET", `/api/org/units/${south}/pause`))).toEqual({ paused: true, above: null });
    expect((await ok(gina, "GET", `/api/org/units/${desk}/pause`))).toEqual({ paused: false, above: "Sul" });
    expect((await call(rui, "GET", `/api/org/units/${south}/pause`)).status).toBe(403);
  }, 30_000);

  it("is resumed by the same people, and only the own branch", async () => {
    expect((await pause(rui, south, false)).status).toBe(403);
    expect((await pause(gina, south, false)).status).toBe(200);
    expect((await ok(owner, "GET", "/api/paused")).units ?? []).toEqual([]);
    expect((await send(filial, "Back.")).status).toBeLessThan(300);
    await interrupt(filial);
  }, 60_000);

  it("refuses a hand-off to a held bot from a bot that still works", async () => {
    // Groups reach each other here, so what refuses the hand-off is the pause and not the rule between groups.
    await ok(owner, "PUT", "/api/org/reach", { reach: "open" });
    // In the group above and open to the people below, so both bots are used by the same people.
    const above = (await ok(owner, "POST", "/api/bots", withOnly({ name: "Vizinho", modelSelection: MODEL }, "teamwork"))).bot as Json;
    await ok(owner, "PUT", `/api/bots/${above.id}/unit`, { unitId: south, subgroups: true });
    expect((await ok(gina, "PUT", `/api/org/units/${desk}/pause`, { paused: true })).heldBots).toEqual([filial.id]);
    rmSync(dump, { force: true });
    expect((await send(above, "HANDOFFWORD")).status).toBeLessThan(300);
    let token = "";
    await vi.waitFor(() => {
      const raw = existsSync(dump) ? readFileSync(dump, "utf8") : "";
      expect(raw).toContain("HANDOFFWORD");
      token = (JSON.parse(raw) as Json).mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN as string;
      expect(token).toBeTruthy();
    }, { timeout: 30_000, interval: 100 });
    const handed = await server.answer("POST", "/api/internal/coordinate-bots", undefined, { authorization: `Bearer ${token}` },
      { fromBotId: above.id, fromThreadId: above.threadId, botIds: [filial.id], message: "Take this.", reply: "none" });
    expect(JSON.stringify(handed.body)).toContain("its Balcão group is paused");
    await interrupt(above);
  }, 90_000);
});

describe("an entry channel and a paused group", () => {
  it("wakes no bot of the group or of a group below while it is paused, and wakes them again after", async () => {
    const nodes = flow.nodes.map((node) => { const { needs: _needs, ...rest } = node; return rest.type === "wait" ? { ...rest, ms: 500 } : rest; });
    const edits = [{ channel: { name: "Orders" } }, ...nodes.map((node) => ({ add: node })), ...flow.links.map((link) => ({ link })),
      { slot: "north-team", to: { bots: [caixa.id] } }, { slot: "south-team", to: { bots: [filial.id] } }];
    const { id } = (await ok(owner, "POST", "/api/event-channels", { edits })).channel as Json;
    const { secret } = await ok(owner, "POST", `/api/event-channels/${id}/secret`, { revision: 1, confirmed: true });
    await ok(owner, "POST", `/api/event-channels/${id}/state`, { to: "on", revision: 1, confirmed: true });
    let minute = 0;
    const post = async (order: string, region: "north" | "south") => {
      const port = Number(/dmzbot server on http:\/\/127\.0\.0\.1:(\d+)/.exec(server.output())![1]) + 1;
      const body = { event: "OrderChanged", eventId: order, sentAt: "2026-12-23T12:00:00Z", order: { id: order, status: "new", assigneeId: null, region, updatedAt: new Date(Date.UTC(2026, 11, 23, 12, ++minute)).toISOString() } };
      expect((await fetch(`http://127.0.0.1:${port}/hooks/${id}`, { method: "POST", headers: { "x-dmzbot-secret": secret as string, "content-type": "application/json" }, body: JSON.stringify(body) })).status).toBe(202);
    };
    expect((await pause(gina, desk, false)).status).toBe(200);
    for (const bot of [caixa, filial]) await interrupt(bot);

    expect((await pause(gina, south, true)).status).toBe(200);
    await post("heldorder-north", "north");
    await post("heldorder-south", "south");
    await new Promise((done) => setTimeout(done, 5_000));
    expect(prompted()).not.toContain("heldorder");

    expect((await pause(gina, south, false)).status).toBe(200);
    await post("freeorder-north", "north");
    await post("freeorder-south", "south");
    await vi.waitFor(() => { for (const order of ["freeorder-north", "freeorder-south"]) expect(prompted()).toContain(order); }, { timeout: 60_000, interval: 250 });
  }, 150_000);
});

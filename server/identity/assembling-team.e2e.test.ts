// A group still being put together on the real server (2026-12-27-88, P7 and P8): every way to put its bots to work is
// refused until who manages it activates it, and that it was never activated is told to who manages it alone.
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { withOnly } from "../testing/bot-with-everything.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Json = Record<string, any>;
const folder = mkdtempSync(join(tmpdir(), "dmz-assembling-"));
const dump = join(folder, "spawn.json"), prompts = join(folder, "prompts.jsonl");
const prompted = () => (existsSync(prompts) ? readFileSync(prompts, "utf8") : "");
const flow = JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as { nodes: Json[]; links: Json[] };
const MODEL = { instanceId: "claude", model: "claude-sonnet-5-5" };
/** Nothing here may reach the engine before the group is active. */
const WORDS = ["WEBWORD", "ROOMWORD", "ROUTINEWORD", "HOOKWORD", "APIWORD", "HANDWORD", "DEMANDWORD", "heldorder"];
let server: IdentityServer;
let owner: string, gina: string, plain: string, ginaId: string;
let south: string, desk: string, open: string;
let till: Json, branch: Json, mate: Json, outside: Json;

const call = (who: string, method: string, path: string, body?: unknown) => server.answer(method, path, who, {}, body ?? {});
const ok = async (who: string, method: string, path: string, body?: unknown): Promise<Json> => {
  const answer = await call(who, method, path, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
  return answer.body;
};
const me = async (cookie: string) => ((await ok(cookie, "GET", "/api/identity/me")).person as { id: string }).id;
const threadOf = new Map<string, string>();
/** Each person writes in a conversation of their own. */
async function send(who: string, bot: Json, text: string) {
  const key = `${who}:${bot.id}`;
  if (!threadOf.has(key)) threadOf.set(key, (await ok(who, "POST", `/api/bots/${bot.id}/tasks`)).task.threadId as string);
  return call(who, "POST", `/api/bots/${bot.id}/messages`, { text, threadId: threadOf.get(key), sendId: randomUUID() });
}
const interrupt = (who: string, bot: Json) => call(who, "POST", `/api/bots/${bot.id}/interrupt`, { threadId: threadOf.get(`${who}:${bot.id}`) });
const held = async () => [...(await ok(owner, "GET", "/api/paused")).heldBots as string[]].sort();
const preview = (who: string, group: string) => call(who, "POST", "/api/studio/preview", { operations: [{ op: "activate_unit", group }] });
async function activate(who: string, group: string): Promise<string> {
  const { mark } = await ok(who, "POST", "/api/studio/preview", { operations: [{ op: "activate_unit", group }] });
  return (await ok(who, "POST", "/api/studio/apply", { operations: [{ op: "activate_unit", group }], mark })).change as string;
}
const state = async (who: string, node: string) => ((await ok(who, "GET", "/api/studio")).nodes as Json[]).find((one) => one.id === node)?.state;
const history = () => server.database((db) => Number(db.prepare("SELECT count(*) AS n FROM org_changes").get()!.n));

type Turn = { threadId: string; token: string };
async function launched(marker: string): Promise<Turn> {
  let env: Record<string, string> = {};
  await vi.waitFor(() => {
    const raw = existsSync(dump) ? readFileSync(dump, "utf8") : "";
    expect(raw).toContain(marker);
    const { env: own } = (JSON.parse(raw) as Json).mcpConfig.mcpServers.agents;
    env = own.DMZ_GATE_UPSTREAM ? JSON.parse(own.DMZ_GATE_UPSTREAM).env : own;
    expect(env.DMZ_COMMS_TOKEN).toBeTruthy();
  }, { timeout: 30_000, interval: 100 });
  return { threadId: env.DMZ_THREAD_ID!, token: env.DMZ_COMMS_TOKEN! };
}
const asBot = (turn: Turn, route: string, body: unknown) => server.answer("POST", `/api/internal/${route}`, undefined, { authorization: `Bearer ${turn.token}` }, body);

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_PROMPTS: prompts, FAKE_CLAUDE_MODE: "hang" }, { features: { singleLine: true } }, { assembling: true });
  owner = server.ownerCookie();
  [gina, plain] = [server.cookieFor(["routines.create", "bots.trust"]), server.cookieFor([])];
  ginaId = await me(gina);
  const unit = async (name: string, parentId?: string) => (await ok(owner, "POST", "/api/org/units", { name, ...(parentId ? { parentId } : {}) })).unit.id as string;
  south = await unit("Sul");
  desk = await unit("Balcão", south);
  open = await unit("Norte");
  for (const [group, person, role] of [[south, ginaId, "responsible"], [south, await me(plain), "member"], [desk, await me(plain), "member"], [open, ginaId, "responsible"], [open, await me(plain), "member"]] as const) {
    await ok(owner, "PUT", `/api/org/units/${group}/people/${person}`, { role });
  }
  await activate(owner, open);
  // "Fora" is the one that hands work on and asks for the group to be activated.
  const bot = async (name: string, unitId: string) => {
    const made = (await ok(owner, "POST", "/api/bots", withOnly({ name, modelSelection: MODEL }, ...(unitId === open ? ["setup", "teamwork"] as const : [])))).bot as Json;
    await ok(owner, "PUT", `/api/bots/${made.id}/unit`, { unitId });
    return made;
  };
  [till, branch, mate, outside] = [await bot("Caixa", south), await bot("Filial", desk), await bot("Colega", south), await bot("Fora", open)] as [Json, Json, Json, Json];
}, 180_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

describe("a group being put together", () => {
  it("is how it is born, holds its branch, and shows as such to who manages it alone", async () => {
    expect(await held()).toEqual([till.id, branch.id, mate.id].sort());
    expect([await state(gina, `unit:${south}`), await state(gina, `bot:${till.id}`), await state(gina, `unit:${open}`)]).toEqual(["assembling", "assembling", undefined]);
    expect([await state(plain, `unit:${south}`), await state(plain, `bot:${till.id}`)]).toEqual([undefined, "paused"]);
    const seen = JSON.stringify([await ok(plain, "GET", "/api/studio"), await ok(plain, "GET", "/api/org"), await ok(plain, "GET", "/api/config")]);
    expect(seen).not.toContain("assembling");
  }, 60_000);

  it("refuses a message, told apart only to who manages the group", async () => {
    const [to, member] = [await send(gina, till, "WEBWORD"), await send(plain, till, "WEBWORD")];
    expect([to.status, to.body.code, member.status, member.body.code]).toEqual([409, "bot_held", 409, "bot_held"]);
    expect(to.body.error).toBe("The Sul group is still being put together, so Caixa takes no work yet. Activate the group in Groups when it is ready.");
    // Byte for byte what a paused group answers.
    await ok(gina, "PUT", `/api/org/units/${south}/pause`, { paused: true });
    const paused = await send(plain, till, "WEBWORD");
    await ok(gina, "PUT", `/api/org/units/${south}/pause`, { paused: false });
    expect(member.body).toEqual(paused.body);
  }, 60_000);

  it("refuses a room, a routine, a webhook, the bot's API, a hand-off, a channel and a demand, in the words of the pause", async () => {
    const room = (await ok(owner, "POST", "/api/groups", { name: "Todos", memberIds: [till.id, mate.id] })).group as Json;
    const said = await ok(owner, "POST", `/api/groups/${room.id}/messages`, { text: "@Caixa ROOMWORD", sendId: randomUUID() });
    expect(said.willReply).toBe(false);

    const routine = (await ok(owner, "POST", "/api/routines", { name: "Morning", prompt: "ROUTINEWORD", botId: branch.id, enabled: true, schedule: { type: "once", at: Date.now() + 86_400_000 } })).routine as Json;
    await call(owner, "POST", `/api/routines/${routine.id}/run`);
    await vi.waitFor(async () => {
      const run = ((await ok(owner, "GET", "/api/routines")).runs as Json[]).find((one) => one.botId === branch.id);
      expect(String(run?.error)).toContain("Filial is paused with the Balcão group");
    }, { timeout: 30_000, interval: 250 });

    const { credential } = await ok(owner, "POST", "/api/webhooks", { name: "Orders", prompt: "HOOKWORD", botId: till.id });
    const hook = await fetch(credential.url, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "order-1" }, body: "{}" });
    expect([hook.status, (await hook.json() as Json).code]).toEqual([409, "bot_held"]);

    const api = await ok(owner, "POST", `/api/bots/${till.id}/bot-api`, { enabled: true });
    const asked = await fetch(api.url, { method: "POST", headers: { authorization: `Bearer ${api.key}`, "content-type": "application/json" }, body: JSON.stringify({ message: "APIWORD" }) });
    expect({ status: asked.status, body: await asked.json() }).toEqual({ status: 409, body: { error: "The bot is paused, so it did not take this call. Send it again after it is resumed.", code: "bot_held" } });

    await ok(owner, "PUT", "/api/org/reach", { reach: "open" });
    expect((await send(owner, outside, "NEIGHBOUR")).status).toBeLessThan(300);
    const turn = await launched("NEIGHBOUR");
    const handed = await asBot(turn, "coordinate-bots", { fromBotId: outside.id, fromThreadId: turn.threadId, botIds: [till.id], message: "HANDWORD", reply: "none" });
    expect(JSON.stringify(handed.body)).toMatch(/its Sul group is paused|different people/);
    expect(JSON.stringify(handed.body)).not.toMatch(/put together|assembl/);
    await interrupt(owner, outside);

    await ok(owner, "PUT", `/api/org/units/${south}/coordinator`, { botId: till.id });
    await ok(plain, "POST", "/api/demands", { title: "DEMANDWORD", unit: south });

    const nodes = flow.nodes.map((node) => { const { needs: _needs, ...rest } = node; return rest.type === "wait" ? { ...rest, ms: 500 } : rest; });
    const edits = [{ channel: { name: "Orders" } }, ...nodes.map((node) => ({ add: node })), ...flow.links.map((link) => ({ link })), { slot: "north-team", to: { bots: [till.id] } }, { slot: "south-team", to: { bots: [branch.id] } }];
    const { id } = (await ok(owner, "POST", "/api/event-channels", { edits })).channel as Json;
    const { secret } = await ok(owner, "POST", `/api/event-channels/${id}/secret`, { revision: 1, confirmed: true });
    await ok(owner, "POST", `/api/event-channels/${id}/state`, { to: "on", revision: 1, confirmed: true });
    const port = Number(/dmzbot server on http:\/\/127\.0\.0\.1:(\d+)/.exec(server.output())![1]) + 1;
    const body = { event: "OrderChanged", eventId: "heldorder", sentAt: "2026-12-23T12:00:00Z", order: { id: "heldorder", status: "new", assigneeId: null, region: "north", updatedAt: "2026-12-23T12:01:00.000Z" } };
    expect((await fetch(`http://127.0.0.1:${port}/hooks/${id}`, { method: "POST", headers: { "x-dmzbot-secret": secret as string, "content-type": "application/json" }, body: JSON.stringify(body) })).status).toBe(202);

    await new Promise((done) => setTimeout(done, 5_000));
    for (const word of WORDS) expect(prompted()).not.toContain(word);
  }, 150_000);

  it("is not ended by resuming the group or every bot", async () => {
    await ok(owner, "POST", "/api/paused", { kind: "all", paused: true });
    await ok(owner, "POST", "/api/paused", { kind: "all", paused: false });
    await ok(gina, "PUT", `/api/org/units/${south}/pause`, { paused: false });
    expect(await held()).toEqual([till.id, branch.id, mate.id].sort());
  }, 30_000);

  it("is as it was after the server starts again on the same data, with nothing added to the history", async () => {
    const before = history();
    await server.restart();
    expect(await held()).toEqual([till.id, branch.id, mate.id].sort());
    expect(history()).toBe(before);
  }, 120_000);
});

describe("activating it", () => {
  it.each([
    ["with no mandate", null, 409],
    ["even with one to give access", { classes: ["write", "grant-access"], native: "refused", outside: "refuse" }, 403],
  ] as const)("is refused to a bot in a run with nobody there, %s, and told once to who answers for it", async (how, mandate, status) => {
    const name = mandate ? "DAWN" : "NIGHT";
    const routine = (await ok(gina, "POST", "/api/routines", { name, prompt: `${name}WORD`, botId: outside.id, enabled: true, schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 } })).routine as Json;
    if (mandate) await ok(gina, "PUT", `/api/automations/${routine.id}/mandate`, mandate);
    await ok(gina, "POST", `/api/routines/${routine.id}/run`);
    const turn = await launched(`${name}WORD`);
    const ask = () => asBot(turn, "team-setup-requests", { fromBotId: outside.id, fromThreadId: turn.threadId, plan: { reason: "Ready", org: [{ op: "activate_unit", group: south }] } });
    const first = await ask();
    expect(first.status, `${how}: ${JSON.stringify(first.body)}`).toBe(status);
    expect((await ask()).status).toBe(status);
    await call(gina, "POST", `/api/bots/${outside.id}/interrupt`, { threadId: turn.threadId });
    await vi.waitFor(async () => expect(JSON.stringify((await call(gina, "GET", "/api/inbox")).body)).toContain(name), { timeout: 30_000, interval: 250 });
    await new Promise((done) => setTimeout(done, 1_000));
    const told = ((await call(gina, "GET", "/api/inbox")).body as Json).rows as Json[];
    expect(told.filter((one) => JSON.stringify(one).includes(name)), JSON.stringify(told)).toHaveLength(1);
    expect(await state(gina, `unit:${south}`)).toBe("assembling");
  }, 90_000);

  it("is refused to who does not manage it", async () => {
    expect((await preview(plain, south)).status).toBe(403);
    expect(await state(gina, `unit:${south}`)).toBe("assembling");
  }, 30_000);

  it("waits for the person's yes on the card a bot shows them", async () => {
    expect((await send(gina, outside, "CARDWORD")).status).toBeLessThan(300);
    const turn = await launched("CARDWORD");
    const proposed = await asBot(turn, "team-setup-requests", { fromBotId: outside.id, fromThreadId: turn.threadId, plan: { reason: "Ready", org: [{ op: "activate_unit", group: "Balcão" }] } });
    expect([proposed.status, proposed.body.applied]).toEqual([201, false]);
    expect(await state(gina, `unit:${desk}`)).toBe("assembling");
    // The map shows that card to who asked, and to nobody else (T10).
    const waiting = async (cookie: string) => (await ok(cookie, "GET", "/api/studio/asks")).asks as Json[];
    expect(await waiting(gina)).toMatchObject([{ threadId: turn.threadId, requestId: proposed.body.requestId, nodes: [`unit:${desk}`], preview: { confirm: true } }]);
    expect(await waiting(owner)).toEqual([]);
    const answered = await ok(gina, "POST", `/api/threads/${turn.threadId}/respond`, { requestId: proposed.body.requestId, behavior: "allow" });
    expect(answered.result, JSON.stringify(answered)).toEqual({ state: "applied" });
    expect(await waiting(gina)).toEqual([]);
    await interrupt(gina, outside);
    expect(await state(gina, `unit:${desk}`)).toBeUndefined();
    // The group above it is still being put together, and holds it.
    expect(await held()).toContain(branch.id);
  }, 90_000);

  it("names who starts to work, lets them, and undoing it stops them", async () => {
    const { gains } = await ok(gina, "POST", "/api/studio/preview", { operations: [{ op: "activate_unit", group: south }] });
    expect((gains as Json[]).map((line) => line.text)).toEqual([expect.stringMatching(/^Starts to take work: .*Caixa/)]);
    const change = await activate(gina, south);
    expect(await held()).toEqual([]);
    expect((await send(plain, till, "FREEWORD")).status).toBeLessThan(300);
    // Not from `launched`, which keeps the latest start alone: what the group held back, the event above, starts now too.
    await vi.waitFor(() => expect(prompted()).toContain("FREEWORD"), { timeout: 30_000, interval: 100 });

    await ok(gina, "POST", `/api/studio/changes/${change}/undo`);
    expect(await held()).toEqual([till.id, branch.id, mate.id].sort());
    const busy = async () => ((await ok(owner, "GET", "/api/bots?messages=0")).bots as Json[]).find((one) => one.id === till.id)?.busy === true;
    await vi.waitFor(async () => expect(await busy()).toBe(false), { timeout: 20_000, interval: 250 });
  }, 90_000);
});

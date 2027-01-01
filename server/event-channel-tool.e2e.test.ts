// A bot sets up an entry channel in its conversation, on a real server with a fake engine: its turn makes the channel and
// tries it, asks to turn it on, and stops; a person says yes, the same bot hears it, and an event wakes the bot. The turn
// that event started can change no channel. It proves who decides and what applies, not a model's judgement.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import type { FlowDocument } from "../shared/event-channel.ts";
import { linkRecord } from "./agent-links/fixtures.ts";
import { agentLinkStore } from "./identity/agent-links.ts";
import { createPeopleDirectory } from "./identity/people-directory.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

const flow = JSON.parse(readFileSync(new URL("./testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument;
const folder = mkdtempSync(join(tmpdir(), "dmz-channel-tool-e2e-")), gate = join(folder, "finish"), dumped = join(folder, "turn.json");
const finish = (yes: boolean) => { if (yes) writeFileSync(gate, "finish"); else rmSync(gate, { force: true }); };
let server: IdentityServer, owner: string;

const ok = async (method: string, path: string, body?: unknown) => {
  const answer = (await server.answer(method, path, owner, {}, body)) as { status: number; body: any };
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
  return answer.body;
};
const until = <T>(look: () => T | Promise<T>) => vi.waitFor(look, { timeout: 60_000, interval: 100 });
const port = () => Number(/dmzbot server on http:\/\/127\.0\.0\.1:(\d+)/.exec(server.output())![1]);
/** What the turn that is running was told, and the tool as that turn calls it. */
const post = (route: string, token: string) => async (body: object) => {
  const response = await fetch(`http://127.0.0.1:${port()}${route}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  return { status: response.status, body: await response.json() as { text?: string; error?: string; [field: string]: unknown } };
};
let token = "";
const threadOfTurn = () => (JSON.parse(readFileSync(dumped, "utf8")) as { cwd: string }).cwd.split("/").pop()!;
const turnSaying = (words: string) => until(() => {
  const dump = JSON.parse(readFileSync(dumped, "utf8")), content = dump.prompt?.message?.content;
  const prompt = Array.isArray(content) ? content.map((block: { text?: string }) => block.text ?? "").join("\n") : String(content ?? "");
  expect(prompt).toContain(words);
  token = dump.mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN as string;
  return post("/api/internal/event-channel", token);
});

beforeAll(async () => {
  finish(false);
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate, FAKE_CLAUDE_DUMP: dumped });
  owner = server.ownerCookie();
}, 120_000);
afterAll(async () => { finish(true); await server?.stop(); if (existsSync(folder)) await removeTempDir(folder); });

it("makes a channel, tries it, has it turned on by a person, and is woken by it", async () => {
  const bot = (await ok("POST", "/api/bots", withOnly({ name: "Support", visibility: "everyone" }, "automations", "teamwork"))).bot as { id: string; threadId: string };
  const settled = () => until(async () => { expect((await ok("GET", "/api/bots?messages=0")).bots.find((one: any) => one.id === bot.id).busy ?? false).toBe(false); });
  const cards = async () => ((await ok("GET", `/api/threads/${bot.threadId}/messages`)).messages as any[]).filter(({ card }) => card?.channelRequest).map(({ card }) => card);
  await ok("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: "Wake yourself for new orders" });
  const call = await turnSaying("Wake yourself for new orders");
  expect((await call({ action: "guide" })).body.text).toContain("A channel is a flow");
  const nodes = flow.nodes.map((node) => { const { needs: _needs, ...rest } = node as typeof node & { needs?: unknown }; return rest.type === "wait" ? { ...rest, ms: 500 } : rest; });
  const made = await call({ action: "change", edits: [{ channel: { name: "Orders" } }, ...nodes.map((add) => ({ add })), ...flow.links.map((link) => ({ link })), ...["north-team", "south-team"].map((slot) => ({ slot, to: { bots: [bot.id] } }))] });
  expect(made, JSON.stringify(made)).toMatchObject({ status: 200 });
  const [id] = /ch_[\w-]+/.exec(made.body.text!)!;
  const event = (eventId: string, order: string) => ({ event: "OrderChanged", eventId, sentAt: "2026-12-23T12:00:00Z", order: { id: order, status: "new", assigneeId: null, region: "north", updatedAt: "2026-12-23T12:00:00Z" } });
  expect((await call({ action: "test", channel_id: id, events: [event("t1", "mango-0")] })).body.text).toContain('"wake"');
  const chosen = { classes: ["send-pay"] };
  const asked = await call({ action: "turn_on", channel_id: id, revision: 1, mode: "on", mandate: chosen });
  expect(asked.body.text).toMatch(/End this turn[\s\S]*card asks the person to confirm what it may do/);
  // An automation made by the trigger tool takes its mandate the same way: saved, and widened only on the card.
  const hook = await post("/api/internal/trigger-requests", token)({ fromBotId: bot.id, fromThreadId: bot.threadId, action: "create", kind: "webhook", webhook: { name: "Leads", instructions: "Note the lead." }, mandate: { ...chosen, public_pages: [{ source: "status" }] } });
  expect(hook, JSON.stringify(hook.body)).toMatchObject({ status: 201, body: { mandateNote: expect.stringContaining("not given yet") } });
  const hookId = hook.body.resultId as string;
  expect((await ok("GET", `/api/automations/${hookId}/mandate`)).mandate).toBeNull();
  expect((await ok("GET", `/api/event-channels/${id}`)).channel.state).toBe("draft");

  finish(true);
  await settled();
  const [receipt, card] = await cards();
  expect(receipt).toMatchObject({ autoApplied: true, channelRequest: { action: "create" } });
  finish(false);
  await ok("POST", `/api/threads/${bot.threadId}/respond`, { requestId: card.requestId, behavior: "allow" });
  expect((await ok("GET", `/api/event-channels/${id}`)).channel.state).toBe("on");
  await turnSaying("The person approved it. The channel is on.");
  const asks = ((await ok("GET", `/api/threads/${bot.threadId}/messages`)).messages as any[]).filter(({ card: one }) => one?.mandateRequest?.automation === hookId).map(({ card: one }) => one);
  expect(asks).toHaveLength(1);
  expect(asks[0].subtitle).toContain("\"status\"");
  await ok("POST", `/api/threads/${bot.threadId}/respond`, { requestId: asks[0].requestId, behavior: "allow" });
  expect((await ok("GET", `/api/automations/${hookId}/mandate`)).mandate).toMatchObject({ ...chosen, publicPages: [{ bot: bot.id, source: "status", days: null }] });
  const listed = await (await fetch(`http://127.0.0.1:${port()}/api/internal/triggers?fromBotId=${bot.id}&fromThreadId=${bot.threadId}`, { headers: { authorization: `Bearer ${token}` } })).json() as { triggers?: any[]; error?: string };
  expect(listed.triggers?.find((one) => one.id === hookId), JSON.stringify(listed)).toMatchObject({ mandate: { ...chosen, public_pages: [{ source: "status", days: null }] } });

  finish(true);
  await settled();
  finish(false);

  // The event's turn may ask another agent through a link only once the channel's mandate names it (2026-12-13-14 L8).
  const stock = ((await ok("POST", "/api/bots", withOnly({ name: "Stock", visibility: { people: [] } }, "automations", "teamwork"))).bot as { id: string }).id;
  await ok("PUT", `/api/automations/${id}/mandate`, { classes: ["write"], native: "refused", outside: "refuse" }); // the channel's own rule still refuses
  const { secret } = await ok("GET", `/api/event-channels/${id}/address`) as { secret: string };
  expect((await fetch(`http://127.0.0.1:${port() + 1}/hooks/${id}`, { method: "POST", headers: { "x-dmzbot-secret": secret, "content-type": "application/json" }, body: JSON.stringify(event("e1", "mango-1")) })).status).toBe(202);
  const woken = await turnSaying("mango-1");
  expect((await woken({ action: "read", channel_id: id })).status).toBe(200);
  for (const body of [{ action: "pause", channel_id: id }, { action: "change", channel_id: id, revision: 1, edits: [{ set: "gather", options: { ms: 1 } }] }]) expect((await woken(body)).status).toBe(403);
  expect((await ok("GET", `/api/event-channels/${id}`)).channel).toMatchObject({ state: "on", revision: 1 });
  const wokenToken = token, ask = () => post("/api/internal/coordinate-bots", wokenToken)({ fromBotId: bot.id, fromThreadId: threadOfTurn(), botIds: [stock], message: "count the crates", consult: true });
  // No link yet: refused, noted on the channel, and its responsible told.
  const notices = async () => JSON.stringify(await ok("GET", "/api/inbox")).split("could not ask").length - 1;
  expect((await ask()).status).toBeGreaterThanOrEqual(400);
  expect((await ok("GET", `/api/automations/${id}/activity`)).events).toContainEqual(expect.objectContaining({ type: "mandate-refused", reason: "outside-link", source: "Stock" }));
  expect(await notices()).toBe(1);
  server.database((db) => { const by = createPeopleDirectory(db).everyone()[0]!.id; agentLinkStore(db).insert(linkRecord({ id: "support-stock", from: { kind: "bot", id: bot.id }, to: { kind: "bot", id: stock }, requestedBy: by, grantedBy: by })); });
  expect((await ask()).status).toBeGreaterThanOrEqual(400);
  await ok("PUT", `/api/automations/${id}/mandate`, { classes: ["write"], native: "refused", outside: "refuse", mayAsk: [{ kind: "bot", id: stock }] });
  const allowed = await ask();
  expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
  // The run goes on with the answer: the other agent finishes and the asking conversation is resumed with it.
  const runThread = threadOfTurn();
  finish(true);
  await until(async () => {
    const lines = JSON.stringify((await ok("GET", `/api/threads/${runThread}/messages`)).messages);
    expect(lines).toContain('"phase":"result"');
  });
  expect((await ok("GET", `/api/automations/${id}/activity`)).events).toEqual(expect.arrayContaining([
    expect.objectContaining({ type: "mandate-refused", reason: "outside-mandate", source: "Stock" }), expect.objectContaining({ type: "peer-asked", source: "Stock" }),
  ]));
  expect(JSON.stringify(await ok("GET", `/api/threads/${bot.threadId}/messages`)) + server.output()).not.toContain(secret);
}, 180_000);

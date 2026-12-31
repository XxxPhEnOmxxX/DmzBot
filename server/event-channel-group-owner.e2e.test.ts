// A channel that belongs to a group, on a real server in server mode with the fake engine (ADR 0014; 2026-12-13-11 F6c):
// who sees and changes it by the screen's routes and by a bot's tool, who it wakes, and that it wakes nobody once its
// author no longer responds for the group.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import type { FlowDocument } from "../shared/event-channel.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { type IdentityServer, startIdentityServer } from "./testing/identity-server.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

const flow = JSON.parse(readFileSync(new URL("./testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument;
const folder = mkdtempSync(join(tmpdir(), "dmz-channel-owner-e2e-")), dump = join(folder, "turn.json"), release = join(folder, "release");
let server: IdentityServer;
let owner: string, gina: string, dan: string, caio: string, eva: string, orgOnly: string;

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_RELEASE: release });
  owner = server.ownerCookie();
  [gina, dan, caio, eva] = [0, 1, 2, 3].map(() => server.cookieFor(["webhooks.create"])) as [string, string, string, string];
  orgOnly = server.cookieFor(["webhooks.create", "org.manage"]);
}, 120_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

const api = async (cookie: string, method: string, path: string, body?: unknown) => (await server.answer(method, path, cookie, {}, body)) as { status: number; body: any };
const ok = async (cookie: string, method: string, path: string, body?: unknown) => {
  const answer = await api(cookie, method, path, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
  return answer.body;
};
const port = () => Number(/dmzbot server on http:\/\/127\.0\.0\.1:(\d+)/.exec(server.output())![1]);
const me = async (cookie: string) => (await ok(cookie, "GET", "/api/identity/me")).person.id as string;
const unit = async (name: string, responsibles: string[], members: string[] = []) => {
  const { id } = (await ok(owner, "POST", "/api/org/units", { name })).unit as { id: string };
  for (const [people, role] of [[responsibles, "responsible"], [members, "member"]] as const) for (const cookie of people) await ok(owner, "PUT", `/api/org/units/${id}/people/${await me(cookie)}`, { role });
  return id;
};

/** The bot's tool, as a turn that works for this person calls it. */
async function toolOf(cookie: string, botId: string, marker: string) {
  const { threadId } = (await ok(cookie, "POST", `/api/bots/${botId}/tasks`, { title: marker })).task as { threadId: string };
  rmSync(dump, { force: true });
  await ok(cookie, "POST", `/api/bots/${botId}/messages`, { text: marker, threadId });
  const token = await vi.waitFor(() => {
    const raw = existsSync(dump) ? readFileSync(dump, "utf8") : "";
    expect(raw).toContain(marker);
    return JSON.parse(raw).mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN as string;
  }, { timeout: 30_000, interval: 100 });
  return async (body: object) => {
    const response = await fetch(`http://127.0.0.1:${port()}/api/internal/event-channel`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() as { text?: string; error?: string } };
  };
}

it("belongs to its group: its responsibles and the administrator alone, until its author stops responding for it", async () => {
  const south = await unit("Sul", [gina, dan], [eva]);
  await unit("Norte", [caio]);
  const bot = (await ok(owner, "POST", "/api/bots", withOnly({ name: "Balcao" }, "automations"))).bot.id as string;
  await ok(owner, "PUT", `/api/bots/${bot}/unit`, { unitId: south });

  const nodes = flow.nodes.map(({ needs: _needs, ...node }) => (node.type === "wait" ? { ...node, ms: 500 } : node));
  const edits = [{ channel: { name: "Orders", unit: south } }, ...nodes.map((add) => ({ add })), ...flow.links.map((link) => ({ link })), ...["north-team", "south-team"].map((slot) => ({ slot, to: { unit: south } }))];
  // Not for who responds for another group, for a member, or for who only manages the organisation.
  for (const cookie of [caio, eva, orgOnly]) expect((await api(cookie, "POST", "/api/event-channels", { edits })).status).toBe(403);
  const made = await ok(gina, "POST", "/api/event-channels", { edits });
  const { id, revision } = made.channel;
  expect(made.channel).toMatchObject({ unit: { id: south, name: "Sul" }, canChange: true });
  const { secret } = await ok(gina, "POST", `/api/event-channels/${id}/secret`, { revision, confirmed: true });
  expect((await ok(gina, "POST", `/api/event-channels/${id}/state`, { to: "on", revision, confirmed: true })).channel.state).toBe("on");

  for (const cookie of [caio, eva, orgOnly]) {
    expect((await api(cookie, "GET", `/api/event-channels/${id}`)).status).toBe(404);
    expect((await api(cookie, "POST", `/api/event-channels/${id}/state`, { to: "paused", revision })).status).toBe(404);
    expect((await ok(cookie, "GET", "/api/event-channels")).channels).toEqual([]);
  }
  expect((await ok(owner, "GET", `/api/event-channels/${id}`)).channel).toMatchObject({ canChange: true });

  // The file says nothing of the group, and importing one leaves the channel with its own.
  const file = await ok(gina, "GET", `/api/event-channels/${id}/file`);
  expect(JSON.stringify(file)).not.toContain(south);
  const imported = await api(gina, "PUT", `/api/event-channels/${id}/file`, { revision, file: JSON.stringify(file), confirmed: true });
  expect(imported.body.channel.unit).toEqual({ id: south, name: "Sul" });

  const tool = await toolOf(gina, bot, "what channels do we have");
  expect((await tool({ action: "list" })).body.text).toContain("group Sul");
  const other = await toolOf(eva, bot, "and me, what channels are there");
  expect((await other({ action: "list" })).body.text).toContain("There are no channels yet");
  expect((await other({ action: "read", channel_id: id })).status).toBe(404);
  expect((await other({ action: "change", channel_id: id, revision: 2, edits: [{ channel: { name: "Mine" } }] })).status).toBe(404);
  // A group they do not respond for is answered as one that does not exist.
  expect(await other({ action: "change", edits: [{ channel: { name: "Mine", unit: "Sul" } }] })).toMatchObject({ status: 400, body: { error: expect.stringContaining("no group named") } });

  // A sibling group's responsible and whoever only manages the organisation, each through their own DmzBot.
  for (const [cookie, marker] of [[caio, "channels of the north"], [orgOnly, "channels of the organisation"]] as const) {
    const own = (await ok(cookie, "GET", "/api/bots")).bots.find((one: any) => one.defaultBot).id as string, call = await toolOf(cookie, own, marker);
    expect((await call({ action: "list" })).body.text).toContain("There are no channels yet");
    expect((await call({ action: "read", channel_id: id })).status).toBe(404);
    expect((await call({ action: "pause", channel_id: id })).status).toBe(404);
  }

  let sent = 0;
  const send = async () => {
    const order = ++sent, body = JSON.stringify({ event: "NoteAdded", eventId: `n${order}`, sentAt: "2026-12-23T12:00:00Z", note: { text: "Called back.", createdAt: "2026-12-23T12:00:00Z", order: { id: order, status: "new", assigneeId: null, region: "north" } } });
    expect((await fetch(`http://127.0.0.1:${port() + 1}/hooks/${id}`, { method: "POST", headers: { "x-dmzbot-secret": secret, "content-type": "application/json" }, body })).status).toBe(202);
  };
  const opened = async () => ((await ok(owner, "GET", "/api/bots?messages=0")).bots.find((one: any) => one.id === bot).tasks as { openedBy?: { kind: string } }[]).filter((task) => task.openedBy?.kind === "channel").length;
  await send();
  await vi.waitFor(async () => expect(await opened()).toBe(1), { timeout: 30_000, interval: 200 });

  await ok(owner, "PUT", `/api/org/units/${south}/people/${await me(gina)}`, { role: "member" });
  await send();
  await vi.waitFor(async () => expect((await ok(owner, "GET", `/api/event-channels/${id}`)).channel).toMatchObject({ state: "paused", pausedReason: "not-ready" }), { timeout: 30_000, interval: 200 });
  expect(await opened()).toBe(1);
  // Whoever still responds for the group takes it over.
  const taken = (await ok(dan, "GET", `/api/event-channels/${id}`)).channel;
  expect((await ok(dan, "POST", `/api/event-channels/${id}/state`, { to: "on", revision: taken.revision, confirmed: true })).channel.state).toBe("on");
}, 180_000);

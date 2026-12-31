// Work an automation handed on to another bot, when the server restarts before it ends: a real server with a fake engine.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { readHandoffs } from "./testing/handoff-rows.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

const WAIT = { timeout: 90_000, interval: 150 };
type Answer = { status: number; body: Record<string, any> };
let folder: string, server: IdentityServer, ana: string, works = 0;
const at = (name: string) => join(folder, name);
const tokenNow = (): string => (JSON.parse(readFileSync(server.dumpPath, "utf8")) as any).mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN;
const asTurn = async (token: string, path: string, body: object): Promise<Answer> => {
  const answer = await fetch(`http://127.0.0.1:${server.port()}/api/internal/${path}`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: answer.status, body: await answer.json() as Record<string, any> };
};
const add = (token: string, name: string) => asTurn(token, "mcp-servers", { action: "add", name, url: `https://${name}.example/mcp` });
const turnWith = async (mark: string): Promise<string> => {
  await vi.waitFor(async () => { expect(readFileSync(server.dumpPath, "utf8")).toContain(mark); expect((await asTurn(tokenNow(), "mcp-servers", { action: "list" })).status).not.toBe(401); }, WAIT);
  return tokenNow();
};
beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "dmz-handed-"));
  const held = { name: "Bash", input: { command: "sleep" }, hold: true };
  // The release lets both go: the many of the second bot keep it at work after the first one ended.
  writeFileSync(at("calls.json"), JSON.stringify({ "hold-child": Array(20).fill(held), "hold-parent": [held] }));
  server = await startIdentityServer({ FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_TOOL_CALLS_FILE: at("calls.json"), FAKE_CLAUDE_RELEASE: at("release") });
  server.ownerCookie();
  ana = server.cookieFor(["bots.create", "connectors.manage", "bots.manage", "bots.trust", "routines.create", "webhooks.create"]);
}, 240_000);
afterAll(async () => { await server?.stop(); rmSync(folder, { recursive: true, force: true }); });

/** Something done to the automation while the server is off, in the file that keeps it. */
const inFile = (name: string, change: (saved: any, id: string) => void) => (dataDir: string, id: string) => {
  const file = join(dataDir, name), saved = JSON.parse(readFileSync(file, "utf8"));
  change(saved, id);
  writeFileSync(file, JSON.stringify(saved));
};
const DELETED = inFile("webhooks.json", (saved, id) => { saved.webhooks = saved.webhooks.filter((one: { id: string }) => one.id !== id); });
const LESS = inFile("mandates.json", (saved, id) => { saved.mandates[id].mandate.classes = []; });

/** Has an automation hand work on, the first bot end its turn, and the server restart while the second is at it. */
async function handedOn(hook: boolean, meanwhile?: (dataDir: string, id: string) => void, before = 201, kill = false) {
  rmSync(at("release"), { force: true });
  const kind = `${++works}x`;
  const make = async (called: string) => (await server.answer("POST", "/api/bots", ana, {}, withOnly({ name: called }, "setup", "teamwork", "files"))).body.bot as { id: string; threadId: string };
  const chief = await make(`Chief ${kind}`), peer = await make(`Peer ${kind}`);
  const made = await server.answer("POST", hook ? "/api/webhooks" : "/api/routines", ana, {}, {
    name: `Orders ${kind}`, prompt: `hold-parent-${kind}`, botId: chief.id, ...(hook ? {} : { schedule: { type: "interval", everyMinutes: 1440, anchorAt: Date.now() + 86_400_000 } }),
  });
  expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
  const { id } = (made.body.webhook ?? made.body.routine) as { id: string };
  expect((await server.answer("PUT", `/api/automations/${id}/mandate`, ana, {}, { classes: before === 201 ? ["write"] : [], native: "refused", outside: "refuse" })).status).toBe(200);
  expect((await server.answer("POST", hook ? `/api/webhooks/${id}/test` : `/api/routines/${id}/run`, ana, {}, {})).status).toBeLessThan(300);

  const first = await turnWith(`hold-parent-${kind}`), sent = await asTurn(first, "coordinate-bots", { botIds: [peer.id], message: `hold-child-${kind}` });
  const { requestId, threadId } = sent.body.receipts[0];
  expect((await add(await turnWith(`hold-child-${kind}`), `before-${kind}`)).status).toBe(before);
  // With its turn cut too, the first bot could come back first, and its turn would say whose work it is.
  writeFileSync(at("release"), "");
  await vi.waitFor(async () => { expect((await asTurn(first, "mcp-servers", { action: "list" })).status).toBe(401); }, WAIT);
  rmSync(at("release"), { force: true });
  rmSync(server.dumpPath, { force: true });
  await server.restart((dataDir) => meanwhile?.(dataDir, id), kill ? "SIGKILL" : "SIGTERM");
  const row = () => readHandoffs(dirname(server.dumpPath)).find((one) => one.id === requestId);
  return { kind, threadId, status: () => row()?.status, result: () => row()?.result };
}

it.each([
  ["a routine", 201, undefined], ["a webhook", 201, undefined],
  ["a webhook deleted meanwhile", 403, DELETED], ["a webhook given less meanwhile", 409, LESS],
] as const)("handed on by %s, goes on after a restart with what that automation may do now: %i", async (name, after, meanwhile) => {
  const { kind, threadId, status, result } = await handedOn(name.includes("webhook"), meanwhile);
  expect((await add(await turnWith(`hold-child-${kind}`), `after-${kind}`)).status).toBe(after);

  writeFileSync(at("release"), "");
  await vi.waitFor(() => { expect(status()).toBe(meanwhile ? "failed" : "completed"); }, WAIT);
  // Whoever handed it on reads what was refused, and whoever answers for it hears of it once.
  if (meanwhile) expect(result()).toMatch(/^Not all of it was done: \S+ was refused, because this work is not authorised for it\./);
  const told = ((await server.answer("GET", "/api/inbox", ana)).body.rows as { text: string }[]).filter(({ text }) => text.includes("refused for lack of permission") && text.startsWith(meanwhile === DELETED ? `Peer ${kind}: ` : `Orders ${kind}: `));
  expect(told, JSON.stringify(told)).toHaveLength(meanwhile ? 1 : 0);
  const lines = JSON.stringify((await server.answer("GET", `/api/threads/${threadId}/messages?limit=100`, ana)).body.messages);
  expect(lines.includes("chat.notice.agentPermission"), lines).toBe(meanwhile === DELETED);
}, 400_000);

it.each([["restart", false], ["crash", true]])("handed on by a webhook and refused something before a %s, comes back as failed though it asks for nothing after it, and is told and audited once", async (_how, kill) => {
  const refusals = () => server.database((db) => Number(db.prepare("SELECT count(*) AS n FROM audit WHERE event = 'agents.mandate-refused'").get()!.n)), had = refusals();
  const { kind, status, result } = await handedOn(true, undefined, 409, kill);
  await turnWith(`hold-child-${kind}`);
  writeFileSync(at("release"), "");
  await vi.waitFor(() => { expect(status()).toBe("failed"); }, WAIT);
  expect(result()).toMatch(/^Not all of it was done: \S+ was refused, because this work is not authorised for it\./);
  const told = ((await server.answer("GET", "/api/inbox", ana)).body.rows as { text: string }[]).filter(({ text }) => text.startsWith(`Orders ${kind}: `));
  expect([told.length, refusals() - had]).toEqual([1, 1]);
}, 400_000);

// The last: its author makes no webhook after it.
it("handed on by a webhook its author may not have any more, ends as the server starts", async () => {
  const { kind, status } = await handedOn(true, () => server.database((db) => {
    db.exec("DELETE FROM profile_permissions WHERE permission = 'webhooks.create' AND profile_id = (SELECT profile_id FROM people WHERE email = 'person1@example.test')");
  }));
  await vi.waitFor(() => { expect(status()).toBe("cancelled"); }, WAIT);
  expect(existsSync(server.dumpPath) && readFileSync(server.dumpPath, "utf8").includes(`hold-child-${kind}`), "it did not go on").toBe(false);
}, 400_000);

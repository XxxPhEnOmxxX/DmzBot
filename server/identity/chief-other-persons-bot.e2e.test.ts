// A person's DmzBot in server mode never changes a bot someone else owns, with or without the person's card
// (A7, ADR 0011; server/peer-roster.ts canManageSetup/hasAuthority). It replaces the local-mode case where a Chief
// changed the setup of a bot fewer people see, only on the person's card. Two people, on the real server.
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Bot = { id: string; threadId: string; title?: string };
type Launch = { url: string; token: string };

let server: IdentityServer;
let folder: string, release: string;
let ana: string, bia: string;

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "dmz-chief-other-"));
  release = join(folder, "release");
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_RELEASE: release });
  ana = server.cookieFor(["bots.create", "bots.manage"]);
  bia = server.cookieFor(["bots.create", "bots.manage"]);
}, 120_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

const make = async (cookie: string, name: string, section: string): Promise<Bot> => {
  const made = await server.answer("POST", "/api/bots", cookie, {}, { name, section });
  expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
  return made.body.bot as Bot;
};
const bots = async (cookie: string) => (await server.answer("GET", "/api/bots", cookie)).body.bots as Bot[];
const cards = async (cookie: string, threadId: string) =>
  ((await server.answer("GET", `/api/threads/${threadId}/messages?limit=100`, cookie)).body.messages as { card?: unknown }[]).filter((message) => message.card);

it("lets a person's DmzBot change their own bot and refuses a bot someone else owns, with no card", async () => {
  const chief = (await bots(ana) as (Bot & { defaultBot?: { person?: string }; name: string })[]).find((one) => one.defaultBot?.person)!;
  // A DmzBot looks after its own team: the two bots go where it is.
  const team = (chief as Bot & { section?: string }).section ?? "";
  const mine = await make(ana, "Clerk", team);
  const hers = await make(bia, "Ledger", team);
  // Bia's bot is shared with Ana (she reads it) but Ana's DmzBot does not answer for it: it is Bia's, seen by fewer people than Ana's DmzBot.
  expect((await server.answer("PUT", `/api/bots/${hers.id}/access`, bia, {}, { everyone: "none", people: {} })).status).toBeLessThan(300);

  expect((await server.answer("POST", `/api/bots/${chief.id}/messages`, ana, {}, { text: "tidy the team", threadId: chief.threadId, sendId: randomUUID() })).status).toBeLessThan(300);
  let launch: Launch | undefined;
  await vi.waitFor(() => {
    const env = JSON.parse(readFileSync(server.dumpPath, "utf8")).mcpConfig.mcpServers.agents.env;
    launch = { url: env.DMZ_HARNESS_URL, token: env.DMZ_COMMS_TOKEN };
    expect(launch.token).toBeTruthy();
  }, { timeout: 30_000, interval: 50 });
  const change = async (target: Bot) => {
    const res = await fetch(`${launch!.url}/api/internal/profile-requests`, {
      method: "POST", headers: { authorization: `Bearer ${launch!.token}`, "content-type": "application/json" },
      body: JSON.stringify({ fromBotId: chief.id, fromThreadId: chief.threadId, forBotId: target.id, changes: { title: "Proofreader" }, reason: "The person asked." }),
    });
    return { status: res.status, body: await res.json().catch(() => ({})) as Record<string, any> };
  };
  try {
    const own = await change(mine);
    expect(own.status, JSON.stringify(own.body)).toBeLessThan(300);
    const cardsBefore = (await cards(ana, chief.threadId)).length;
    const refused = await change(hers);
    expect(refused.status, JSON.stringify(refused.body)).toBeGreaterThanOrEqual(400);
    expect(refused.body.state).toBeUndefined();
    expect(refused.body.error).toContain("not in a department this Chief manages");
    expect((await bots(bia)).find((one) => one.id === hers.id)?.title ?? "").toBe("");
    expect((await cards(ana, chief.threadId)).length).toBe(cardsBefore);
  } finally {
    writeFileSync(release, "");
    await vi.waitFor(() => expect(readFileSync(server.dumpPath, "utf8")).toBeTruthy(), { timeout: 5_000 });
    await new Promise((done) => setTimeout(done, 500));
    rmSync(release, { force: true });
  }
}, 180_000);

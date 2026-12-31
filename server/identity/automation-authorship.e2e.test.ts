// Routines and webhooks have an author on the real server in server mode (ADR 0012): the person who made one is recorded,
// its turns act with what that person may do, and it pauses when they no longer may.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { Permission } from "../../shared/identity/permissions.ts";
import { NO_PERSON } from "../routes/internal-org.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

type Item = { id: string; name: string; enabled: boolean; createdBy?: string; pausedReason?: string };

const KEY = "synthetic-testing-key-0123456789abcdef";
const LATER = () => ({ type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 });

let server: IdentityServer;
let folder: string, release: string;
let owner: string, diego: string, carla: string, ana: string;
let bot: { id: string };

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "dmz-authorship-"));
  release = join(folder, "release");
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_RELEASE: release, DMZ_TEST_INTERNAL_CAPABILITY_KEY: KEY });
  owner = server.ownerCookie();
  diego = server.cookieFor(["routines.create", "bots.create", "bots.manage", "webhooks.create"]);
  carla = server.cookieFor(["routines.create"]);
  ana = server.cookieFor(["routines.create", "bots.manage", "webhooks.create"]);
  bot = (await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Nova", visibility: "everyone" }, "setup"))).body.bot as { id: string };
  expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
}, 120_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

const keyOf = async (cookie: string) => {
  const { email } = (await server.answer("GET", "/api/identity/me", cookie)).body.person as { email: string };
  return ((await server.answer("GET", "/api/team/people", cookie)).body.people as { key: string; email: string }[]).find((one) => one.email === email)!.key;
};
const routines = async (cookie: string) => (await server.answer("GET", "/api/routines", cookie)).body.routines as Item[];
const routineOf = async (cookie: string, id: string) => (await routines(cookie)).find((one) => one.id === id);
const webhooks = async (cookie: string) => (await server.answer("GET", "/api/webhooks", cookie)).body.webhooks as Item[];
const makeRoutine = async (cookie: string, name: string, extra: Record<string, unknown> = {}) => {
  const made = await server.answer("POST", "/api/routines", cookie, {}, { name, prompt: `Work on ${name}.`, botId: bot.id, enabled: true, schedule: LATER(), ...extra });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  return (made.body.routine as Item).id;
};
/** The person's profile holds exactly `permissions` from here on. */
async function holds(cookie: string, permissions: readonly Permission[]) {
  const id = server.profileOf(cookie);
  const listed = (await server.answer("GET", "/api/identity/profiles", owner)).body.profiles as { id: string; name: string; updatedAt: number }[];
  const profile = listed.find((one) => one.id === id)!;
  const saved = await server.answer("PATCH", `/api/identity/profiles/${id}`, owner, {}, { name: profile.name, requiresCode: false, permissions, updatedAt: profile.updatedAt });
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
}
const inbox = async (cookie: string) => JSON.stringify((await server.answer("GET", "/api/inbox", cookie)).body);
const audit = async () => ((await server.answer("GET", "/api/identity/audit?type=agents", owner)).body.events ?? []) as { event: string; actor: string | null }[];

/** The bearer of the turn this routine's run starts. The fake engine holds the turn open until `settle`. */
async function ran(cookie: string, id: string, prompt: string) {
  expect((await server.answer("POST", `/api/routines/${id}/run`, cookie)).status).toBe(201);
  let env: Record<string, string> | undefined;
  await vi.waitFor(() => {
    const dump = JSON.parse(readFileSync(server.dumpPath, "utf8")) as { prompt: unknown; mcpConfig: { mcpServers: { agents: { env: Record<string, string> } } } };
    expect(JSON.stringify(dump.prompt)).toContain(prompt);
    env = dump.mcpConfig.mcpServers.agents.env;
  }, { timeout: 30_000, interval: 50 });
  return { url: env!.DMZ_HARNESS_URL!, token: env!.DMZ_COMMS_TOKEN! };
}
async function call(turn: { url: string; token: string }, path: string, body: unknown) {
  const res = await fetch(`${turn.url}${path}`, { method: "POST", headers: { authorization: `Bearer ${turn.token}`, "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}
async function settle(turn: { url: string; token: string }) {
  writeFileSync(release, "");
  await vi.waitFor(async () => expect((await call(turn, "/api/internal/create-bot", {})).status).toBe(401), { timeout: 30_000, interval: 50 });
  rmSync(release);
}

describe("an author on a server", () => {
  it("is whoever made the item, never a name the request gives", async () => {
    const someoneElse = await keyOf(owner);
    const routine = await makeRoutine(diego, "authored", { createdBy: someoneElse, pausedReason: "no-author" });
    const hook = await server.answer("POST", "/api/webhooks", diego, {}, { name: "Leads", prompt: "Read the lead.", botId: bot.id, createdBy: someoneElse });
    expect((await routineOf(diego, routine))).toMatchObject({ enabled: true, createdBy: await keyOf(diego) });
    // A body with keys the webhook schema does not know is refused whole, which keeps the client's author out too.
    if (hook.status === 201) expect((hook.body.webhook as Item).createdBy).toBe(await keyOf(diego));
    else expect(hook.status).toBe(400);
    const clean = await server.answer("POST", "/api/webhooks", diego, {}, { name: "Sales", prompt: "Read the sale.", botId: bot.id });
    expect((clean.body.webhook as Item).createdBy).toBe(await keyOf(diego));

    // A change that names an author changes none.
    const hookId = (clean.body.webhook as Item).id;
    await server.answer("PATCH", `/api/routines/${routine}`, diego, {}, { name: "authored", createdBy: someoneElse });
    await server.answer("PATCH", `/api/webhooks/${hookId}`, diego, {}, { name: "Sales", createdBy: someoneElse });
    expect(await routineOf(diego, routine)).toMatchObject({ createdBy: await keyOf(diego) });
    expect((await webhooks(diego)).find((one) => one.id === hookId)).toMatchObject({ createdBy: await keyOf(diego) });

  });

  // Q803: who administers the server backs up every routine, and a restore gives each back to its author, off.
  it("carries another person's routine in the administrator's backup, and gives it back off, to wait for its author", async () => {
    const hers = await makeRoutine(diego, "restore-me");
    const mine = await makeRoutine(owner, "ownbackup", { enabled: false });
    const exported = await server.answer("POST", "/api/teams/export", owner, {}, { format: "backup", name: "Backup" });
    expect(exported.status, JSON.stringify(exported.body).slice(0, 300)).toBe(200);
    const backup = exported.body as unknown as { routines: Array<{ name: string; prompt: string; createdBy?: string }> };
    expect(backup.routines.find((one) => one.name === "restore-me")).toMatchObject({ prompt: "Work on restore-me.", createdBy: await keyOf(diego) });
    // The file is anyone's to edit: a person who is not here, and one that is no person at all.
    const forged = backup.routines.find((one) => one.name === "ownbackup")!;
    backup.routines = [backup.routines.find((one) => one.name === "restore-me")!, { ...forged, name: "nobodys", prompt: "Work on nobodys.", createdBy: "p_AAAAAAAAAAAAAAAAAAAAAA" }, forged];
    const before = new Set((await routines(owner)).map((one) => one.id));
    const imported = await server.answer("POST", "/api/teams/import", owner, {}, backup);
    expect(imported.status, JSON.stringify(imported.body).slice(0, 300)).toBeLessThan(300);
    expect(JSON.stringify(imported.body.routines)).not.toMatch(/Work on (restore-me|nobodys)/);
    const restored = async (who: string) => Object.fromEntries((await routines(who)).filter((one) => !before.has(one.id)).map((one) => [one.name, one]));
    const seen = await restored(owner);
    expect(seen["restore-me"]).toMatchObject({ createdBy: await keyOf(diego), enabled: false, pausedReason: "awaiting-author" });
    expect(seen["nobodys"]).toMatchObject({ enabled: false, pausedReason: "awaiting-author" });
    expect(seen["ownbackup"]).toMatchObject({ createdBy: await keyOf(owner), enabled: false });
    expect(JSON.stringify(seen)).not.toMatch(/Work on (restore-me|nobodys)/);
    for (const name of ["restore-me", "nobodys"]) {
      expect((await server.answer("POST", `/api/routines/${seen[name]!.id}/run`, owner)).status, name).toBeGreaterThanOrEqual(400);
      await server.answer("PATCH", `/api/routines/${seen[name]!.id}`, owner, {}, { enabled: false });
      expect((await restored(owner))[name]).toMatchObject({ pausedReason: "awaiting-author" });
    }
    expect((await inbox(diego)).match(/waiting for you: restore-me/g)).toHaveLength(1);
    expect(await inbox(owner)).not.toContain("waiting for you");
    const id = seen["restore-me"]!.id;
    expect((await restored(diego))["restore-me"]).toMatchObject({ prompt: "Work on restore-me." });
    expect((await server.answer("PATCH", `/api/routines/${id}`, diego, {}, { enabled: true })).status).toBe(200);
    expect((await routineOf(diego, id))).toMatchObject({ enabled: true, createdBy: await keyOf(diego) });
    // Taking over one that waits doesn't turn it on: its new author reads it first.
    const orphan = seen["nobodys"]!.id;
    expect((await server.answer("PATCH", `/api/routines/${orphan}`, owner, {}, { enabled: true })).status).toBeGreaterThanOrEqual(400);
    expect((await server.answer("POST", `/api/routines/${orphan}/take`, owner)).status).toBe(200);
    expect(await routineOf(owner, orphan)).toMatchObject({ createdBy: await keyOf(owner), enabled: false, prompt: "Work on nobodys." });
    expect((await routineOf(owner, orphan))!.pausedReason).toBeUndefined();
    for (const one of [hers, mine]) expect((await routines(owner)).some((item) => item.id === one)).toBe(true);
  }, 90_000);

  // Q839: webhooks go the same way, with a new address and nothing that opens the old one.
  it("carries a webhook in the administrator's backup, and gives it back off, to wait for its author", async () => {
    const made = await server.answer("POST", "/api/webhooks", diego, {}, { name: "Carried", prompt: "Read what arrives.", botId: bot.id });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const original = made.body.webhook as Item & { endpointId: string };
    const exported = await server.answer("POST", "/api/teams/export", owner, {}, { format: "backup", name: "Ways in" });
    const file = exported.body as unknown as { webhooks: Array<Record<string, unknown>> };
    expect(file.webhooks.find((one) => one.name === "Carried")).toMatchObject({ prompt: "Read what arrives.", createdBy: await keyOf(diego) });
    for (const value of [made.body.secret as string, original.endpointId]) expect(JSON.stringify(file)).not.toContain(value);
    // The backup is for who administers the server, and nobody else.
    expect((await server.answer("POST", "/api/teams/export", ana, {}, { format: "backup", name: "Mine" })).status).toBe(403);

    const before = new Set((await webhooks(owner)).map((one) => one.id));
    const imported = await server.answer("POST", "/api/teams/import", owner, {}, file);
    expect(imported.status, JSON.stringify(imported.body).slice(0, 300)).toBeLessThan(300);
    expect(JSON.stringify(imported.body)).not.toMatch(/secretHash|"secret"|Read what arrives/);
    const restored = (await webhooks(owner)).find((one) => !before.has(one.id) && one.name === "Carried")! as Item & { endpointId?: string };
    expect(restored).toMatchObject({ createdBy: await keyOf(diego), enabled: false, pausedReason: "awaiting-author" });
    expect(restored.endpointId).not.toBe(original.endpointId);
    expect((await server.answer("PATCH", `/api/webhooks/${restored.id}`, owner, {}, { enabled: true })).status).toBeGreaterThanOrEqual(400);
    expect((await server.answer("POST", `/api/webhooks/${restored.id}/test`, owner, {}, {})).status).toBeGreaterThanOrEqual(400);
    expect(await inbox(diego)).toContain("waiting for you: Carried");

    // No request reaches the server's own way of wiring one without edit access to the bot.
    const outsider = server.cookieFor(["webhooks.create"]);
    const forged = await server.answer("POST", "/api/webhooks?restored=true", outsider, {}, { name: "Forged", prompt: "x", botId: bot.id, restored: true });
    expect(forged.status).toBeGreaterThanOrEqual(400);
    expect((await webhooks(owner)).some((one) => one.name === "Forged")).toBe(false);
  }, 90_000);

  it("lends their permissions to the turn their routine starts", async () => {
    // Their own DmzBot: the one bot that looks after a team with nobody in the conversation.
    const own = ((await server.answer("GET", "/api/bots?messages=0", diego)).body.bots as { id: string; defaultBot?: { person?: string } }[]).find((one) => one.defaultBot?.person)!;
    const id = await makeRoutine(diego, "hiring", { enabled: false, botId: own.id });
    await holds(diego, ["routines.create", "bots.create", "bots.manage", "webhooks.create", "bots.trust"]);
    const given = await server.answer("PUT", `/api/automations/${id}/mandate`, diego, {}, { classes: ["write"], native: "refused", outside: "refuse" });
    expect(given.status, JSON.stringify(given.body)).toBe(200);
    const turn = await ran(diego, id, "Work on hiring.");
    const made = await call(turn, "/api/internal/create-bot", { name: "Hired", role: "Helper", instructions: "Help." });
    expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
    await settle(turn);
  }, 90_000);

  it("does not let a group's coordinator put a new bot in its group with nobody there", async () => {
    const unitId = ((await server.answer("POST", "/api/org/units", owner, {}, { name: "Hiring" })).body.unit as { id: string }).id;
    // A group holds bots only once somebody answers for it.
    const gina = ((await server.answer("GET", "/api/identity/me", server.cookieFor([]))).body.person as { id: string }).id;
    expect((await server.answer("PUT", `/api/org/units/${unitId}/people/${gina}`, owner, {}, { role: "responsible" })).status).toBeLessThan(300);
    const lead = (await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Lead", visibility: "everyone" }, "setup"))).body.bot as { id: string };
    expect((await server.answer("PUT", `/api/bots/${lead.id}/unit`, owner, {}, { unitId })).status).toBeLessThan(300);
    const set = await server.answer("PUT", `/api/org/units/${unitId}/coordinator`, owner, {}, { botId: lead.id });
    expect(set.status, JSON.stringify(set.body)).toBeLessThan(300);
    expect((await server.answer("PUT", `/api/bots/${lead.id}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
    const id = await makeRoutine(diego, "staffing", { enabled: false, botId: lead.id });
    await holds(diego, ["routines.create", "bots.create", "bots.manage", "webhooks.create", "bots.trust"]);
    expect((await server.answer("PUT", `/api/automations/${id}/mandate`, diego, {}, { classes: ["write"], native: "refused", outside: "refuse" })).status).toBe(200);
    const turn = await ran(diego, id, "Work on staffing.");
    const made = await call(turn, "/api/internal/create-bot", { name: "Unasked", role: "Helper", instructions: "Help." });
    expect(made.status, JSON.stringify(made.body)).toBe(403);
    expect(made.body.error).toBe(NO_PERSON);
    await settle(turn);
  }, 90_000);

  it("pauses when they lose the permission, comes back with it, and is taken over only by whoever may", async () => {
    const id = await makeRoutine(diego, "weekly");
    const all: Permission[] = ["routines.create", "bots.create", "bots.manage", "webhooks.create"];
    await holds(diego, all.filter((one) => one !== "routines.create" && one !== "bots.manage"));
    await vi.waitFor(async () => expect(await routineOf(ana, id)).toMatchObject({ enabled: false, pausedReason: "author-lacks-permission" }));
    expect(await inbox(ana)).toContain("weekly");
    expect(await inbox(carla)).not.toContain("weekly");
    await holds(diego, all);
    await vi.waitFor(async () => expect(await routineOf(ana, id)).toMatchObject({ enabled: true, createdBy: await keyOf(diego) }));
    expect((await routineOf(ana, id))!.pausedReason).toBeUndefined();

    await holds(diego, []);
    await vi.waitFor(async () => expect((await routineOf(ana, id))!.enabled).toBe(false));
    // Carla may make routines and does not own this bot: she may not take it over, and someone else's routine does not
    // exist for who does not manage bots (2026-12-17-46).
    expect((await server.answer("PATCH", `/api/routines/${id}`, carla, {}, { enabled: true })).status).toBe(404);
    // Turning it on would make it hers without reading it: she takes it over first.
    expect((await server.answer("PATCH", `/api/routines/${id}`, ana, {}, { enabled: true })).status).toBe(409);
    expect((await server.answer("POST", `/api/routines/${id}/take`, ana)).status).toBe(200);
    await vi.waitFor(async () => expect(await routineOf(ana, id)).toMatchObject({ enabled: true, createdBy: await keyOf(ana) }));
    expect((await routineOf(ana, id))!.pausedReason).toBeUndefined();
    expect((await audit()).map((line) => line.event)).toEqual(expect.arrayContaining(["agents.work-paused", "agents.work-resumed", "agents.work-taken"]));
    await holds(diego, all);
  });

  it("is missing on an item saved without one, which stays paused until someone takes it over", async () => {
    const id = await makeRoutine(ana, "orphan");
    await server.restart((dataDir) => {
      const file = join(dataDir, "routines.json");
      const saved = JSON.parse(readFileSync(file, "utf8")) as { routines: Item[] };
      for (const routine of saved.routines) if (routine.id === id) delete routine.createdBy;
      writeFileSync(file, JSON.stringify(saved));
    });
    await vi.waitFor(async () => expect(await routineOf(ana, id)).toMatchObject({ enabled: false, pausedReason: "no-author" }));
    expect(await inbox(ana)).toContain("orphan");
    expect((await webhooks(ana)).length).toBeGreaterThan(0);
    const before = (await inbox(ana)).split("orphan").length;
    await server.restart();
    expect((await inbox(ana)).split("orphan").length).toBe(before);
  }, 120_000);

  it("stops when its author may no longer use the bot, and comes back only with the access", async () => {
    const bia = server.cookieFor(["routines.create"]);
    const hers = await keyOf(bia);
    const theirs = (await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Ledger of Ana" }, "setup"))).body.bot as { id: string };
    const access = async (people: Record<string, string>) => expect((await server.answer("PUT", `/api/bots/${theirs.id}/access`, owner, {}, { everyone: "none", people })).status).toBe(200);
    await access({ [hers]: "chat" });
    const made = await server.answer("POST", "/api/routines", bia, {}, { name: "digest", prompt: "Read the ledger aloud.", botId: theirs.id, enabled: true, schedule: LATER() });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const id = (made.body.routine as Item).id;
    await access({});
    await vi.waitFor(async () => expect(await routineOf(owner, id)).toMatchObject({ enabled: false, pausedReason: "author-lacks-access" }));
    expect((await server.answer("POST", `/api/routines/${id}/run`, bia)).status).toBeGreaterThanOrEqual(400);
    const runs = ((await server.answer("GET", "/api/routines", owner)).body.runs ?? []) as { routineId: string }[];
    expect(runs.filter((run) => run.routineId === id)).toEqual([]);
    const told = await inbox(bia);
    expect(told).not.toContain("Ledger of Ana");
    expect(told).not.toContain("Read the ledger");
    expect(told).not.toContain(theirs.id);
    await access({ [hers]: "chat" });
    await vi.waitFor(async () => expect(await routineOf(owner, id)).toMatchObject({ enabled: true, createdBy: await keyOf(bia) }));
  });
});

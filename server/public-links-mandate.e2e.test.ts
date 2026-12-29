// A routine keeps a public page up to date with nobody watching (2026-12-21-03, the spec's second example), on a real
// isolated server: only the folder in its mandate goes public, at the same address run after run.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { launchVerificationServer } from "../scripts/control-dmz.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

let fixture: Awaited<ReturnType<typeof launchVerificationServer>>;

beforeAll(async () => {
  fixture = await launchVerificationServer({ ...process.env }, undefined, undefined, undefined, { scripted: true }, []);
}, 90_000);
afterAll(async () => { await fixture?.close(); });

it("publishes the folder its mandate names, updates the same address, and refuses any other", async () => {
  const api = fixture.api!, data = fixture.info.dataDir;
  expect((await api("PUT", "/api/server/public-links/settings", { enabled: true })).status).toBe(200);
  const bot = (await api("POST", "/api/bots", withOnly({ name: "Panel" }, "pages"))).body.bot;
  const folder = (name: string, html: string) => {
    const site = join(data, "workspaces", bot.id, name);
    mkdirSync(site, { recursive: true });
    writeFileSync(join(site, "index.html"), `<!doctype html>${html}`);
  };
  folder("status", "<h1>v1</h1>");
  folder("notes", "<h1>internal</h1>");
  const step = (path: string) => ({ tool: "publish_page", arguments: { path, title: "Status", visibility: "public" } });
  writeFileSync(join(data, "room-plan.json"), JSON.stringify({ [bot.id]: { script: [{ key: "panel", repeat: true, match: ["status panel"],
    steps: [step("status"), step("notes")], reply: "Done.", timeoutMs: 20_000 }] } }));
  const routine = (await api("POST", "/api/routines", { name: "Status", prompt: "Refresh the status panel.", botId: bot.id, enabled: true,
    schedule: { type: "once", at: Date.now() + 86_400_000 } })).body.routine;
  const given = await api("PUT", `/api/automations/${routine.id}/mandate`, { classes: [], native: "refused", outside: "refuse", publicPages: [{ bot: bot.id, source: "status", days: null }] });
  expect(given.status, JSON.stringify(given.body)).toBe(200);

  const run = async () => {
    const before = ((await api("GET", "/api/routines")).body.runs as any[]).length;
    expect((await api("POST", `/api/routines/${routine.id}/run`, {})).status).toBe(201);
    await expect.poll(async () => {
      const runs = (await api("GET", "/api/routines")).body.runs as any[];
      return runs.length > before && runs.every((one) => one.status !== "running" && one.status !== "queued") && (await api("GET", "/api/bots")).body.bots.every((one: any) => !one.busy);
    }, { timeout: 40_000 }).toBe(true);
  };
  const links = async () => (await api("GET", "/api/server/public-links")).body.links as Array<{ path?: string; state: string; pageId: string }>;
  const visit = async (path: string) => (await fixtureFetch(`${fixture.info.url}${path}`, {}, null)).text();

  await run();
  const first = await links();
  expect(first).toMatchObject([{ state: "public" }]);
  expect(await visit(first[0]!.path!)).toContain("<h1>v1</h1>");

  folder("status", "<h1>v2</h1>");
  await run();
  const second = await links();
  expect(second).toHaveLength(1);
  expect(second[0]!.path).toBe(first[0]!.path);
  expect(await visit(first[0]!.path!)).toContain("<h1>v2</h1>");

  const activity = (await api("GET", `/api/automations/${routine.id}/activity`)).body as { events: Array<{ type: string }> };
  expect(activity.events.map((one) => one.type)).toEqual(expect.arrayContaining(["data-egress", "mandate-refused"]));
  expect(JSON.stringify(activity)).not.toMatch(/\/p\/|internal/);

  const audit = JSON.stringify((await api("GET", "/api/identity/audit")).body);
  expect(audit).toContain("publiclink.created");
  expect(audit).toContain("publiclink.updated");
  expect(audit).not.toContain(first[0]!.path!.split("/")[2]);
  expect(audit).not.toContain("<h1>");
}, 180_000);

it("only asks, for a bot in full access too: the link waits for the person", async () => {
  const api = fixture.api!, data = fixture.info.dataDir;
  const bot = (await api("POST", "/api/bots", withOnly({ name: "Full access" }, "pages"))).body.bot;
  expect((await api("PATCH", `/api/bots/${bot.id}`, { approvalMode: "full", applyToAllThreads: true })).status).toBe(200);
  const site = join(data, "workspaces", bot.id, "offer");
  mkdirSync(site, { recursive: true });
  writeFileSync(join(site, "index.html"), "<!doctype html><h1>offer</h1>");
  writeFileSync(join(data, "room-plan.json"), JSON.stringify({ [bot.id]: { script: [{ key: "offer", match: ["offer page"],
    steps: [{ tool: "publish_page", arguments: { path: "offer", title: "Offer", visibility: "public" } }], reply: "Done.", timeoutMs: 20_000 }] } }));
  expect((await api("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId ?? bot.activeTaskId, text: "Publish the offer page for the client." })).status).toBe(202);
  const view = async () => {
    const page = ((await api("GET", `/api/threads/${bot.threadId ?? bot.activeTaskId}/messages?limit=50`)).body.messages as any[]).find((one) => one.publishedPage)?.publishedPage;
    return page ? (await api("GET", `/api/public-links/${page.pageId}`)).body.link : null;
  };
  await expect.poll(async () => (await view())?.state, { timeout: 40_000 }).toBe("pending");
  expect(await view()).not.toHaveProperty("path");
}, 180_000);

it("leaves every other way to a public page shut to the same routine", async () => {
  const api = fixture.api!, data = fixture.info.dataDir;
  const bot = (await api("GET", "/api/bots")).body.bots.find((one: any) => one.name === "Panel");
  const routine = (await api("GET", "/api/routines")).body.routines.find((one: any) => one.name === "Status");
  const linksNow = async () => (await api("GET", "/api/server/public-links")).body.links as Array<{ path: string; state: string; pageId: string; expiresAt: number | null }>;
  const before = await linksNow();
  const visit = async () => (await fixtureFetch(`${fixture.info.url}${before[0]!.path}`, {}, null)).text();
  const shown = await visit();
  const publish = (args: object) => ({ tool: "publish_page", arguments: { title: "Status", ...args } });
  const link = (args: object) => ({ tool: "page_links", arguments: args });
  const refused = [
    publish({ path: "notes", visibility: "public" }),
    publish({ path: "notes", visibility: "public", page_id: before[0]!.pageId }),
    publish({ path: "notes", page_id: before[0]!.pageId }),
    publish({ path: "notes" }),
    link({ action: "new_address", page_id: before[0]!.pageId }),
    link({ action: "set_validity", page_id: before[0]!.pageId, days: 30 }),
    link({ action: "switch_on" }),
  ].map((step, index) => ({ ...step, expectError: true, capture: { [`r${index}`]: "([^\\n]*)" } }));
  writeFileSync(join(data, "room-plan.json"), JSON.stringify({ [bot.id]: { script: [{ key: "doors", repeat: true, match: ["status panel"],
    steps: refused, reply: refused.map((_, index) => `${index}: {{r${index}}}`).join("\n"), timeoutMs: 30_000 }] } }));
  const started = await api("POST", `/api/routines/${routine.id}/run`, {});
  expect(started.status).toBe(201);
  const runOf = async () => ((await api("GET", "/api/routines")).body.runs as any[]).find((one) => one.id === started.body.run.id);
  await expect.poll(async () => ["running", "queued"].includes((await runOf()).status), { timeout: 60_000 }).toBe(false);
  // A step that went through would have failed the run.
  const run = await runOf();
  expect(run.status, JSON.stringify(run)).toBe("completed");
  const said = JSON.stringify((await api("GET", `/api/threads/${run.threadId}/messages?limit=100`)).body.messages);
  expect(said).toContain("this automation's mandate does not cover this page");
  expect(said).toContain("Nobody is in this turn to ask for this");
  expect(said).not.toContain("{{r");

  expect(await linksNow()).toEqual(before.map((one) => expect.objectContaining({ pageId: one.pageId, path: one.path, state: one.state, expiresAt: one.expiresAt })));
  expect(await visit()).toBe(shown);
}, 180_000);

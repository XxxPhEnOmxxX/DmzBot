// A routine keeps a public page up to date with nobody watching (2026-12-21-03, the spec's second example), on a real
// isolated server: only the folder in its mandate goes public, at the same address run after run.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { launchVerificationServer } from "../scripts/control-dmz.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";

let fixture: Awaited<ReturnType<typeof launchVerificationServer>>;

beforeAll(async () => {
  fixture = await launchVerificationServer({ ...process.env }, undefined, undefined, undefined, { scripted: true }, []);
}, 90_000);
afterAll(async () => { await fixture?.close(); });

it("publishes the folder its mandate names, updates the same address, and refuses any other", async () => {
  const api = fixture.api!, data = fixture.info.dataDir;
  expect((await api("PUT", "/api/server/public-links/settings", { enabled: true })).status).toBe(200);
  const bot = (await api("POST", "/api/bots", { name: "Panel" })).body.bot;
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
}, 180_000);

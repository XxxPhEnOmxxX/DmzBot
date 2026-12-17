// What bots learned about a person, on the real server in server mode: each person lists and removes their own, and
// nobody else's. The capture's model step is scripted, so this proves the plumbing, not a model's judgement.
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { CAPTURE_MARKER } from "../memory-capture.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Fact = { id: string; text: string; botName: string };
type Bot = { id: string; threadId: string; defaultBot?: unknown };

const learnedOf = async (server: IdentityServer, cookie: string) => (await server.answer("GET", "/api/me/learned", cookie)).body.learned as Fact[];
const texts = async (server: IdentityServer, cookie: string) => (await learnedOf(server, cookie) ?? []).map((fact) => fact.text);
const aboutOf = async (server: IdentityServer, cookie: string) => (await server.answer("GET", "/api/me", cookie)).body.aboutMe as string;

describe("facts learned about a person on a server", () => {
  const scratch = mkdtempSync(join(tmpdir(), "dmz-learned-"));
  let server: IdentityServer;
  let owner: string, ana: string, bia: string, manager: string;

  const tell = async (cookie: string, text: string) => {
    const bot = ((await server.answer("GET", "/api/bots", cookie)).body.bots as Bot[]).find((one) => one.defaultBot)!;
    const sent = await server.answer("POST", `/api/bots/${bot.id}/messages`, cookie, {}, { text, threadId: bot.threadId, sendId: randomUUID() });
    expect(sent.status, JSON.stringify(sent.body)).toBeLessThan(300);
  };

  beforeAll(async () => {
    const routes = join(scratch, "routes.json");
    writeFileSync(routes, JSON.stringify({ [CAPTURE_MARKER]: JSON.stringify([
      { text: "The person is vegetarian", kind: "preference", evidence: "I'm vegetarian", aboutUser: true, confidence: 0.9 },
      { text: "The person runs every morning", kind: "preference", evidence: "I run every morning", aboutUser: true, confidence: 0.9 },
    ]) }));
    server = await startIdentityServer({ FAKE_CLAUDE_TEXT_ROUTES: routes });
    owner = server.ownerCookie();
    ana = server.cookieFor([]);
    bia = server.cookieFor([]);
    manager = server.cookieFor(["bots.manage"]);
    expect((await server.answer("PUT", "/api/config", owner, {}, { memory: { captureQuietMs: 1_000 } })).status).toBe(200);
  }, 120_000);
  afterAll(async () => { await server?.stop(); rmSync(scratch, { recursive: true, force: true }); });

  it("lists to each person what was learned about them alone", async () => {
    await tell(ana, "Just so you know, I'm vegetarian and I cook every day.");
    await tell(bia, "Just so you know, I run every morning before work.");
    await expect.poll(() => texts(server, ana), { timeout: 40_000 }).toEqual(["The person is vegetarian"]);
    await expect.poll(() => texts(server, bia), { timeout: 40_000 }).toEqual(["The person runs every morning"]);
  }, 100_000);

  it("shows the list to nobody else, those who manage bots and the owner included", async () => {
    for (const cookie of [manager, owner]) {
      expect(await texts(server, cookie)).toEqual([]);
      const old = await server.answer("GET", "/api/profile/learned", cookie);
      expect(JSON.stringify(old.body)).not.toMatch(/vegetarian|every morning/);
    }
    expect((await server.answer("GET", "/api/profile/learned", ana)).status).toBe(403);
    expect((await server.answer("GET", "/api/me/learned")).status).toBe(401);
  });

  it("lets a person remove their own fact, and nobody else's", async () => {
    const [hers] = await learnedOf(server, ana);
    for (const cookie of [bia, manager, owner]) {
      expect((await server.answer("POST", `/api/me/learned/${hers!.id}/remove`, cookie)).status).toBe(404);
    }
    expect(await texts(server, ana)).toEqual(["The person is vegetarian"]);
    expect(await aboutOf(server, ana)).toContain("vegetarian");
    const removed = await server.answer("POST", `/api/me/learned/${hers!.id}/remove`, ana);
    expect(removed.status).toBe(200);
    expect(removed.body.learned).toEqual([]);
    expect(removed.body.aboutMe).not.toContain("vegetarian");
    expect(await aboutOf(server, ana)).not.toContain("vegetarian");
    expect((await server.answer("POST", `/api/me/learned/${hers!.id}/remove`, ana)).status).toBe(404);
    expect(await texts(server, bia)).toEqual(["The person runs every morning"]);
  });
});

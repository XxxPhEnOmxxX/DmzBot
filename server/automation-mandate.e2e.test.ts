// An automation's mandate over HTTP on a real server (2026-12-14-28): its responsible reads and writes it, someone else's
// automation does not exist for a Member, and what a Member may not give is refused.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

type Bot = { id: string; threadId: string; defaultBot?: { person?: string } };
type View = { mandate: unknown; responsible: { name: string | null; you: boolean }; able: { classes: boolean; native: boolean } };

describe("an automation's mandate on a server", () => {
  let server: IdentityServer;
  let ana: string, bruno: string, id: string;
  const mandate = { classes: ["write"], native: "refused", outside: "refuse" };
  const path = () => `/api/automations/${id}/mandate`;

  beforeAll(async () => {
    server = await startIdentityServer();
    server.ownerCookie();
    ana = server.cookieFor(["bots.create", "routines.create"]);
    bruno = server.cookieFor(["bots.create", "routines.create"]);
    const bot = ((await server.answer("GET", "/api/bots", ana)).body.bots as Bot[]).find((one) => one.defaultBot)!;
    const made = await server.answer("POST", "/api/routines", ana, {}, {
      name: "Digest", botId: bot.id, prompt: "Summarise the day.", schedule: { type: "once", at: Date.now() + 86_400_000 }, enabled: true,
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    id = (made.body.routine as { id: string }).id;
  }, 180_000);
  afterAll(async () => { await server?.stop(); });

  it("starts empty, and is its author's to give", async () => {
    const before = await server.answer("GET", path(), ana);
    expect(before.status, JSON.stringify(before.body)).toBe(200);
    // Their own DmzBot: a class is theirs to give, commands and files are not.
    expect(before.body as unknown as View).toMatchObject({ mandate: null, responsible: { you: true }, able: { classes: true, native: false } });
    const after = await server.answer("PUT", path(), ana, {}, mandate);
    expect(after.status, JSON.stringify(after.body)).toBe(200);
    expect((await server.answer("GET", path(), ana)).body.mandate).toEqual(mandate);
  });

  it("does not exist for someone who can't see the automation", async () => {
    expect((await server.answer("GET", path(), bruno)).status).toBe(404);
    expect((await server.answer("PUT", path(), bruno, {}, mandate)).status).toBe(404);
  });

  it("shows the follow-up to who sees it, and answers no wait that does not exist", async () => {
    expect((await server.answer("GET", `/api/automations/${id}/activity`, ana)).body).toEqual({ events: [], pendings: [] });
    expect((await server.answer("GET", "/api/automations/activity", ana)).body).toEqual({ automations: {} });
    expect((await server.answer("GET", `/api/automations/${id}/activity`, bruno)).status).toBe(404);
    expect((await server.answer("POST", `/api/automations/${id}/pendings/nope`, ana, {}, { allow: true })).status).toBe(404);
  });

  it("refuses commands and files to a person without bots.trust", async () => {
    const answer = await server.answer("PUT", path(), ana, {}, { ...mandate, classes: [], native: "free" });
    expect(answer.status, JSON.stringify(answer.body)).toBe(403);
  });
});

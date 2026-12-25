// A person's sidebar folders on a real server: theirs alone, and no access or reach changes with them.
import { afterAll, beforeAll, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

let server: IdentityServer;
beforeAll(async () => { server = await startIdentityServer(); }, 120_000);
afterAll(async () => { await server?.stop(); });

it("are each person's own, and change nothing about what either sees", async () => {
  const owner = server.ownerCookie(), ana = server.cookieFor([]);
  const made = await server.answer("POST", "/api/bots", owner, {}, { name: "Private to the owner", visibility: "admins" });
  expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
  const hidden = (made.body.bot as { id: string }).id;
  const seen = async (who: string) => ((await server.answer("GET", "/api/bots", who)).body.bots as { id: string; section?: string }[]).map((bot) => `${bot.id}:${bot.section ?? ""}`).sort();
  const before = await seen(ana);

  const folders = [{ name: "Work", bots: [hidden], rooms: [] }];
  expect((await server.answer("PUT", "/api/me/folders", ana, {}, { folders })).status).toBe(200);
  expect((await server.answer("GET", "/api/me/folders", ana)).body).toEqual({ folders });
  expect((await server.answer("GET", "/api/me/folders", owner)).body).toEqual({ folders: [] });
  // Filing a bot she cannot see gives her nothing of it.
  expect(await seen(ana)).toEqual(before);
  expect((await server.answer("GET", `/api/threads/${(made.body.bot as { threadId: string }).threadId}/messages`, ana)).status).toBe(404);
  expect((await server.answer("PUT", "/api/me/folders", ana, {}, { folders: "no" })).status).toBe(400);
}, 120_000);

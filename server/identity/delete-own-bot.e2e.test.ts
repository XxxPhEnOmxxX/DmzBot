// Deleting your own bot (2026-12-17-29): its owner does it without bots.manage while nobody else has anything with the
// bot; once someone does, it takes bots.manage again, and the refusal names and counts nobody.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

let server: IdentityServer;
let admin: string, ana: string, bia: string, gestor: string;
let count = 0;

const REFUSAL = { errorKey: "serverError.bot.usedByOthers", error: "Other people use this bot. Ask someone who manages bots to delete it." };

beforeAll(async () => {
  server = await startIdentityServer();
  admin = server.ownerCookie();
  ana = server.cookieFor(["bots.create", "routines.create", "rooms.create"]);
  bia = server.cookieFor(["routines.create"]);
  gestor = server.cookieFor(["bots.manage"]);
}, 120_000);
afterAll(async () => { await server?.stop(); });

const ok = async (method: string, path: string, cookie: string, body: unknown = {}) => {
  const res = await server.answer(method, path, cookie, {}, body);
  expect(res.status, `${method} ${path}: ${JSON.stringify(res.body)}`).toBeLessThan(300);
  return res.body;
};
/** A bot of Ana's, private unless `shared`. */
const botOfAna = async (shared = true) => {
  const { id } = (await ok("POST", "/api/bots", ana, { name: `Own ${++count}` })).bot as { id: string };
  if (shared) await ok("PUT", `/api/bots/${id}/access`, admin, { everyone: "chat", people: {} });
  return id;
};
const chatOf = async (cookie: string, botId: string) => ((await ok("POST", `/api/bots/${botId}/tasks`, cookie)).task as { threadId: string }).threadId;
const say = (cookie: string, botId: string, threadId: string) => ok("POST", `/api/bots/${botId}/messages`, cookie, { text: "hello there", threadId });
/** Deleting waits out the turn a message started. */
const remove = async (cookie: string, botId: string) => {
  for (let tries = 0; ; tries++) {
    const res = await server.answer("DELETE", `/api/bots/${botId}`, cookie);
    if (res.status !== 409 || tries > 100) return res;
    await new Promise((done) => setTimeout(done, 200));
  }
};
const exists = async (botId: string) => ((await ok("GET", "/api/bots", gestor, undefined)).bots as { id: string }[]).some((bot) => bot.id === botId);
const refused = async (botId: string) => {
  const res = await remove(ana, botId);
  expect({ status: res.status, body: res.body }).toEqual({ status: 403, body: REFUSAL });
};
const deleted = async (cookie: string, botId: string) => {
  const res = await remove(cookie, botId);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
};
const daily = { enabled: false, schedule: { type: "daily", time: "10:00", weekdays: [1] }, runOn: "computer", prompt: "Say what changed" };

describe("a bot's owner without bots.manage", () => {
  it("deletes a bot nobody else used, shared or not, with their own conversation and routine", async () => {
    await deleted(ana, await botOfAna(false));
    const shared = await botOfAna();
    await say(ana, shared, await chatOf(ana, shared));
    await ok("POST", "/api/routines", ana, { ...daily, name: "Mine", botId: shared });
    await ok("GET", "/api/bots", bia, undefined);
    await deleted(ana, shared);
  }, 90_000);

  it("is the only one who does: another person is refused, and whoever manages bots still deletes it", async () => {
    const botId = await botOfAna();
    await say(bia, botId, await chatOf(bia, botId));
    expect((await remove(bia, botId)).status).toBe(403);
    await refused(botId);
    await deleted(gestor, botId);
  }, 90_000);

  it("is refused once another person opens a conversation, even an empty one", async () => {
    const botId = await botOfAna();
    await chatOf(bia, botId);
    await refused(botId);
  });

  it("is refused while another person's routine or webhook runs the bot", async () => {
    const routine = await botOfAna();
    await ok("POST", "/api/routines", bia, { ...daily, name: "Hers", botId: routine });
    await refused(routine);
    const hook = await botOfAna();
    await ok("POST", "/api/webhooks", admin, { name: "Leads", prompt: "Read the lead.", botId: hook });
    await refused(hook);
  }, 90_000);

  it("is refused while another person keeps notes with the bot, with no conversation left", async () => {
    const botId = await botOfAna();
    await ok("PUT", `/api/bots/${botId}/memory/mine/file`, bia, { text: "Bia prefers short answers." });
    await refused(botId);
  });

  it("deletes a bot whose other conversation was deleted and left nothing", async () => {
    const botId = await botOfAna();
    await ok("DELETE", `/api/bots/${botId}/tasks/${await chatOf(bia, botId)}`, bia, undefined);
    await deleted(ana, botId);
  });

  it("is refused while another person's room has the bot", async () => {
    const botId = await botOfAna();
    await ok("POST", "/api/groups", admin, { name: "Sales", memberIds: [botId] });
    await refused(botId);
  });

  it("deletes a bot in a room of their own that nobody else sees", async () => {
    const botId = await botOfAna(false);
    await ok("POST", "/api/groups", ana, { name: "Solo", memberIds: [botId] });
    await deleted(ana, botId);
  });

  it("deletes their Chief of Staff, as the rule has it, and never their DmzBot", async () => {
    const chief = await botOfAna(false);
    await ok("PATCH", `/api/bots/${chief}`, admin, { chiefOfStaff: true });
    await deleted(ana, chief);
    const own = ((await ok("GET", "/api/bots", ana, undefined)).bots as { id: string; defaultBot?: unknown }[]).find((bot) => bot.defaultBot)!;
    expect((await remove(ana, own.id)).status).toBe(409);
  }, 90_000);
});

// Deleting your own bot (2026-12-17-29): its owner does it without bots.manage while nobody else has anything with the
// bot; once someone does, it takes bots.manage again, and the refusal names and counts nobody.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { linkRecord } from "../agent-links/fixtures.ts";
import { agentLinkStore } from "./agent-links.ts";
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
const refused = async (botId: string) => {
  const res = await remove(ana, botId);
  expect({ status: res.status, body: res.body }).toEqual({ status: 403, body: REFUSAL });
};
const deleted = async (cookie: string, botId: string) => {
  const res = await remove(cookie, botId);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
};
const who = async (cookie: string) => {
  const me = (await ok("GET", "/api/identity/me", cookie, undefined)).person as { id: string; email: string };
  const people = (await ok("GET", "/api/team/people", admin, undefined)).people as { key: string; email: string }[];
  return { id: me.id, key: people.find((one) => one.email === me.email)!.key };
};
const link = (id: string, botId: string, over: Parameters<typeof linkRecord>[0]) => server.database((db) =>
  agentLinkStore(db).insert(linkRecord({ id, from: { kind: "bot", id: botId }, ...over })));
const flow = JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as { nodes: unknown[]; links: unknown[] };
const appTrigger = (botId: string, createdBy: string) => server.restart((dataDir) => writeFileSync(join(dataDir, "app-triggers.json"), JSON.stringify({
  version: 1, pollerId: "poller-0000000001", cursor: 0, attempts: [], triggers: [{
    id: `app-${botId}`, name: "Mail", prompt: "Read it", botId, runOn: "computer", enabled: false, app: "gmail", appName: "Gmail", event: "GMAIL_NEW_GMAIL_MESSAGE",
    eventName: "New message", delivery: "instant", accountId: "account", config: {}, remote: { state: "error", error: "offline" }, createdBy, received: 0, filtered: 0, createdAt: 1, updatedAt: 1,
  }],
})));
const coordinators = (botId: string) => server.database((db) => db.prepare("SELECT unit_id FROM org_coordinators WHERE bot_id = ?").all(botId).length);
/** A group the bot coordinates. */
const coordinate = async (botId: string) => {
  const unit = ((await ok("POST", "/api/org/units", admin, { name: `Unit ${++count}` })).unit as { id: string }).id;
  await ok("PUT", `/api/org/units/${unit}/people/${(await who(admin)).id}`, admin, { role: "responsible" });
  await ok("PUT", `/api/bots/${botId}/unit`, admin, { unitId: unit });
  await ok("PUT", `/api/org/units/${unit}/coordinator`, admin, { botId });
  expect(coordinators(botId)).toBe(1);
  return unit;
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

  it("is refused while another person's entry channel wakes the bot", async () => {
    const botId = await botOfAna();
    const edits = [{ channel: { name: "Orders" } }, ...flow.nodes.map((node) => ({ add: node })), ...flow.links.map((one) => ({ link: one })),
      { slot: "north-team", to: { bots: [botId] } }, { slot: "south-team", to: { bots: [botId] } }];
    await ok("POST", "/api/event-channels", admin, { edits });
    await refused(botId);
  });

  it("is refused while another person's app trigger runs the bot, and not for their own", async () => {
    const mine = await botOfAna(false);
    await appTrigger(mine, (await who(ana)).key);
    await deleted(ana, mine);
    const botId = await botOfAna();
    await appTrigger(botId, (await who(bia)).key);
    expect(((await ok("GET", "/api/app-triggers", admin, undefined)).triggers as { botId: string }[]).map((one) => one.botId)).toContain(botId);
    await refused(botId);
  }, 180_000);

  it("is refused while a link another person asked for or granted has the bot, and not for their own or an ended one", async () => {
    const anaId = (await who(ana)).id, biaId = (await who(bia)).id;
    const asked = await botOfAna();
    link("asked", asked, { requestedBy: biaId, grantedBy: null, state: "pending" });
    await refused(asked);
    const granted = await botOfAna();
    link("granted", granted, { from: { kind: "person", id: biaId }, to: { kind: "bot", id: granted }, requestedBy: anaId, grantedBy: biaId });
    await refused(granted);
    const mine = await botOfAna(false);
    link("mine", mine, { to: { kind: "person", id: anaId }, requestedBy: anaId, grantedBy: anaId });
    link("over", mine, { requestedBy: biaId, grantedBy: biaId, state: "ended", endedAt: 1, endedBy: biaId });
    await deleted(ana, mine);
  }, 90_000);

  it("is refused while the bot coordinates a group", async () => {
    const botId = await botOfAna();
    await coordinate(botId);
    await refused(botId);
  }, 90_000);

  it("leaves no group pointing to a bot whoever manages bots deletes", async () => {
    const botId = await botOfAna();
    const unit = await coordinate(botId);
    await deleted(gestor, botId);
    expect(coordinators(botId)).toBe(0);
    const { units } = await ok("GET", "/api/org", admin, undefined) as { units: { id: string; coordinatorId?: string }[] };
    expect(units.find((one) => one.id === unit)).not.toHaveProperty("coordinatorId");
  }, 90_000);

  it("ends the links of a bot whoever manages bots deletes, and keeps the record", async () => {
    const botId = await botOfAna();
    const biaId = (await who(bia)).id;
    link("gone-from", botId, { to: { kind: "person", id: biaId }, requestedBy: biaId, grantedBy: biaId });
    link("gone-to", botId, { from: { kind: "person", id: biaId }, to: { kind: "bot", id: botId }, requestedBy: biaId, grantedBy: null, state: "pending" });
    await deleted(gestor, botId);
    const rows = server.database((db) => agentLinkStore(db).list({ kind: "bot", id: botId }));
    expect(rows.map(({ id, state }) => `${id} ${state}`).sort()).toEqual(["gone-from ended", "gone-to ended"]);
  }, 90_000);

  it("takes a bot whoever manages bots deletes out of the destinations of the entry channels, which stay", async () => {
    const botId = await botOfAna(), other = await botOfAna();
    const edits = [{ channel: { name: "Gone" } }, ...flow.nodes.map((node) => ({ add: node })), ...flow.links.map((one) => ({ link: one })),
      { slot: "north-team", to: { bots: [botId] } }, { slot: "south-team", to: { bots: [botId, other] } }];
    const channel = ((await ok("POST", "/api/event-channels", admin, { edits })).channel as { id: string }).id;
    await deleted(gestor, botId);
    const { channel: after } = await ok("GET", `/api/event-channels/${channel}`, admin, undefined) as { channel: { slots: { slot: string; bots?: string[] }[] } };
    expect(JSON.stringify(after)).not.toContain(botId);
    expect(after.slots.find((one) => one.slot === "south-team")?.bots).toEqual([other]);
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

  it("deletes a bot of their own, and never their DmzBot", async () => {
    await deleted(ana, await botOfAna(false));
    const own = ((await ok("GET", "/api/bots", ana, undefined)).bots as { id: string; defaultBot?: unknown }[]).find((bot) => bot.defaultBot)!;
    expect((await remove(ana, own.id)).status).toBe(409);
  }, 90_000);
});

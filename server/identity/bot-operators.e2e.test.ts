// Who operates a bot (ADR 0034), on the real server: who grants, who reads, and what ends a grant with nothing written.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { BotOperatorsView } from "../../shared/bot-operators.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Person = { id: string; key: string };

let server: IdentityServer;
let owner: string, lead: string, editor: string, user: string;
let people: Record<"lead" | "editor" | "user", Person>;
let orders: string, elsewhere: string;

const asOwner = async (method: string, path: string, body?: unknown) => {
  const answered = await server.answer(method, path, owner, {}, body);
  expect(answered.status, `${method} ${path}: ${JSON.stringify(answered.body)}`).toBeLessThan(300);
  return answered.body as any;
};
const personOf = async (cookie: string): Promise<Person> => {
  const { id, email } = (await server.answer("GET", "/api/identity/me", cookie)).body.person as { id: string; email: string };
  const listed = (await asOwner("GET", "/api/team/people")).people as { key: string; email: string }[];
  return { id, key: listed.find((one) => one.email === email)!.key };
};
const shared = async (name: string): Promise<string> => (await asOwner("POST", "/api/bots", { name, visibility: "everyone" })).bot.id;
const read = async (who: string, bot = orders) => {
  const { status, body } = await server.answer("GET", `/api/bots/${bot}/operators`, who);
  return { status, body: body as unknown as BotOperatorsView };
};
const set = async (who: string, operators: string[], bot = orders) => (await server.answer("PUT", `/api/bots/${bot}/operators`, who, {}, { operators })).status;
const activeKeys = async (who: string) => (await read(who)).body.operators.filter((one) => !one.inactive).map((one) => one.key).sort();

beforeAll(async () => {
  server = await startIdentityServer({}, { features: { singleLine: true } });
  owner = server.ownerCookie();
  [lead, editor, user] = [server.cookieFor([]), server.cookieFor([]), server.cookieFor([])];
  people = { lead: await personOf(lead), editor: await personOf(editor), user: await personOf(user) };
  orders = await shared("Orders");
  elsewhere = await shared("Elsewhere");
  for (const bot of [orders, elsewhere]) await asOwner("PUT", `/api/bots/${bot}/access`, { everyone: "view", people: { [people.editor.key]: "edit" } });
  const unit = (await asOwner("POST", "/api/org/units", { name: "Orders team" })).unit.id;
  await asOwner("PUT", `/api/org/units/${unit}/people/${people.lead.id}`, { role: "responsible" });
  await asOwner("PUT", `/api/bots/${orders}/unit`, { unitId: unit });
}, 180_000);
afterAll(async () => { await server?.stop(); });

describe("the operators of a bot", () => {
  it("are granted by who manages bots and by who answers for its group, themselves included, in their own branch only", async () => {
    expect(await set(owner, [`person:${people.user.key}`])).toBe(200);
    expect(await set(lead, [`person:${people.user.key}`, `person:${people.lead.key}`])).toBe(200);
    expect(await activeKeys(lead)).toEqual([`person:${people.lead.key}`, `person:${people.user.key}`].sort());
    expect(await set(lead, [`person:${people.lead.key}`], elsewhere)).toBe(404);
    expect((await read(lead, elsewhere)).body).toEqual({ operators: [], mayChange: false });
  });

  it("are read by who uses the bot, and changed neither by them nor by who edits it", async () => {
    await set(owner, [`person:${people.user.key}`]);
    for (const who of [user, editor]) {
      expect((await read(who)).body).toMatchObject({ operators: [{ key: `person:${people.user.key}` }], mayChange: false });
      expect(await set(who, [])).toBe(404);
    }
    expect(await activeKeys(owner)).toEqual([`person:${people.user.key}`]);
  });

  it("are nobody on a person's own bot", async () => {
    const own = ((await server.answer("GET", "/api/bots", user)).body.bots as { id: string; defaultBot?: object }[]).find((one) => one.defaultBot)!.id;
    expect((await read(user, own)).status).toBe(409);
    expect(await set(owner, [`person:${people.lead.key}`], own)).not.toBe(200);
  });

  it("include a bot only while an active link connects it", async () => {
    const helper = await shared("Helper");
    expect(await set(owner, [`bot:${helper}`])).toBe(400);
    const link = await server.answer("POST", "/api/agent-links", owner, {}, { toBot: orders, from: { kind: "bot", id: helper } });
    expect(link.status, JSON.stringify(link.body)).toBe(200);
    expect((await read(owner)).body.connectable).toEqual([{ id: helper, name: "Helper" }]);
    expect(await set(owner, [`bot:${helper}`])).toBe(200);
    expect((await read(user)).body.operators).toEqual([{ key: `bot:${helper}`, name: "Helper" }]);
    const { links } = (await asOwner("GET", "/api/agent-links")) as { links: { id: string }[] };
    for (const { id } of links) await asOwner("POST", `/api/agent-links/${id}/end`);
    expect((await read(user)).body.operators).toEqual([]);
    expect((await read(owner)).body.operators).toEqual([{ key: `bot:${helper}`, name: "Helper", inactive: true }]);
  });

  it("stop counting with the account disabled, and each change is on the record", async () => {
    await set(owner, []);
    expect(await set(owner, [`person:${people.user.key}`])).toBe(200);
    await asOwner("PATCH", `/api/identity/people/${people.user.id}`, { state: "disabled" });
    expect((await read(editor)).body.operators).toEqual([]);
    expect((await read(owner)).body.operators).toMatchObject([{ key: `person:${people.user.key}`, inactive: true }]);
    const { events } = (await asOwner("GET", "/api/identity/audit?limit=100")) as { events: { event: string; target: string; details: object }[] };
    expect(events.find((line) => line.event === "agents.operator-granted")).toMatchObject({ target: people.user.id, details: { bot: "Orders", scope: "person" } });
  });
});

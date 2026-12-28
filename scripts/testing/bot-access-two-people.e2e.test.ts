// Two people changing who uses one bot at the same time (2026-12-28-18): the web's own functions, each signed in as
// somebody, over the real routes. Nobody someone took off comes back with another person's change.
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { startIdentityServer, type IdentityServer } from "../../server/testing/identity-server.ts";

const signedIn = vi.hoisted(() => ({ api: (async () => { throw new Error("nobody is signed in"); }) as (path: string, init?: RequestInit) => Promise<unknown> }));
vi.mock("@/state/store", () => ({ api: (path: string, init?: RequestInit) => signedIn.api(path, init) }));
const { changeAccess, readAccess, saveAccess, undoAccess, withPerson } = await import("../../src/components/bot-access/access.ts");

let server: IdentityServer, ana: string, bia: string, bot: string, carla: string, davi: string;

/** What the web does while this person is the one signed in. */
async function as<T>(cookie: string, work: () => Promise<T>): Promise<T> {
  signedIn.api = async (path, init) => {
    const { status, body } = await server.answer(init?.method ?? "GET", path, cookie, {}, init?.body ? JSON.parse(String(init.body)) : {});
    if (status >= 300) throw new Error(`${status} ${JSON.stringify(body)}`);
    return body;
  };
  return await work();
}

beforeAll(async () => {
  server = await startIdentityServer();
  const owner = server.ownerCookie();
  ana = server.cookieFor(["bots.manage"]);
  bia = server.cookieFor(["bots.manage"]);
  server.cookieFor([]);
  server.cookieFor([]);
  const { people } = (await server.answer("GET", "/api/team/people", owner)).body as { people: { key: string; email: string }[] };
  [carla, davi] = [3, 4].map((n) => people.find(({ email }) => email === `person${n}@example.test`)!.key) as [string, string];
  const made = await server.answer("POST", "/api/bots", owner, {}, { name: "Stock", modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } });
  expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
  bot = (made.body.bot as { id: string }).id;
}, 120_000);
afterAll(async () => { await server?.stop(); });

it("gives nobody back to a bot, in a change or in its undo, when someone else took them off meanwhile", async () => {
  await as(ana, () => changeAccess(bot, (now) => withPerson(withPerson(now, carla, "edit"), davi, "view")));
  expect((await as(bia, () => readAccess(bot))).people, "whoever manages bots reads the whole list").toEqual({ [carla]: "edit", [davi]: "view" });

  await as(ana, () => changeAccess(bot, (now) => withPerson(now, carla, null)));
  const change = await as(bia, () => changeAccess(bot, (now) => withPerson(now, davi, "chat")));
  expect((await as(ana, () => readAccess(bot))).people).toEqual({ [davi]: "chat" });

  await as(ana, () => changeAccess(bot, (now) => withPerson(now, carla, "view")));
  await as(bia, () => undoAccess(bot, change));
  expect((await as(ana, () => readAccess(bot))).people).toEqual({ [carla]: "view", [davi]: "view" });
});

it("refuses the one who writes between another person's reading and writing, and keeps what the other did", async () => {
  await as(ana, () => changeAccess(bot, () => ({ everyone: "none", people: { [carla]: "edit", [davi]: "view" } })));
  const read = await as(bia, () => readAccess(bot));
  await as(ana, () => changeAccess(bot, (now) => withPerson(now, carla, null)));
  await expect(as(bia, () => saveAccess(bot, withPerson(read, davi, "chat"), read))).rejects.toThrow(/^409 .*changedSince/);
  expect((await as(ana, () => readAccess(bot))).people).toEqual({ [davi]: "view" });
});

// Who receives a group's bot, reading after reading in a real server, as the structure changes between two of them
// (2026-12-27-85: one reading asks for the structure once, and holds nothing for the next).
import { afterAll, beforeAll, expect, it } from "vitest";

import { startIdentityServer } from "../testing/identity-server.ts";

let server: Awaited<ReturnType<typeof startIdentityServer>>;
beforeAll(async () => { server = await startIdentityServer({}); }, 120_000);
afterAll(async () => { await server?.stop(); });

it("gives a group's bot to who is in it at each reading, whoever read before", async () => {
  const owner = server.ownerCookie(), ana = server.cookieFor([]), rui = server.cookieFor([]);
  const ok = async (cookie: string, method: string, path: string, body?: unknown) => {
    const answer = await server.answer(method, path, cookie, {}, body);
    expect(answer.status, `${method} ${path} ${JSON.stringify(answer.body).slice(0, 300)}`).toBeLessThan(300);
    return answer.body as any;
  };
  const idOf = async (cookie: string) => (await ok(cookie, "GET", "/api/identity/me")).person.id as string;
  const unit = async (name: string) => (await ok(owner, "POST", "/api/org/units", { name })).unit.id as string;
  const sales = await unit("Vendas"), buying = await unit("Compras");
  const botIn = async (name: string, unitId: string) => {
    const id = (await ok(owner, "POST", "/api/bots", { name })).bot.id as string;
    await ok(owner, "PUT", `/api/bots/${id}/unit`, { unitId });
    return `bot:${id}`;
  };
  for (const group of [sales, buying]) await ok(owner, "PUT", `/api/org/units/${group}/people/${await idOf(owner)}`, { role: "responsible" });
  const seller = await botIn("Vendedor", sales), buyer = await botIn("Comprador", buying);
  const of = [seller, buyer];
  const read = async (cookie: string) => {
    const view = await ok(cookie, "GET", "/api/studio?open=");
    return (view.nodes as { id: string }[]).map((node) => node.id).filter((id) => of.includes(id)).sort();
  };
  const put = async (cookie: string, group: string) => ok(owner, "PUT", `/api/org/units/${group}/people/${await idOf(cookie)}`, { role: "member" });
  await put(ana, sales);
  await put(rui, buying);
  const inSales = [seller], inBuying = [buyer];

  expect(await read(owner)).toEqual([...of].sort());
  expect(await read(ana)).toEqual(inSales);
  expect(await read(rui)).toEqual(inBuying);
  expect(await read(ana)).toEqual(inSales);

  await ok(owner, "DELETE", `/api/org/units/${sales}/people/${await idOf(ana)}`);
  expect(await read(owner)).toEqual([...of].sort());
  expect(await read(ana)).toEqual([]);

  await put(ana, buying);
  expect(await read(ana)).toEqual(inBuying);
}, 120_000);

// The groups in a team backup on the real server (2026-12-13-11 R1c): who may change the structure takes them and brings
// them back; anyone else gets the bots alone.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

let server: IdentityServer;
let owner: string, keeper: string;
type Any = Record<string, any>;

const post = (cookie: string, path: string, body: unknown) => server.answer("POST", path, cookie, {}, body);
const units = async () => ((await server.answer("GET", "/api/org", owner)).body as Any).units as Any[];

beforeAll(async () => {
  server = await startIdentityServer();
  owner = server.ownerCookie();
  keeper = server.cookieFor(["server.manage"]);
}, 120_000);
afterAll(async () => { await server?.stop(); });

describe("the groups in a team backup", () => {
  it("go out and come back only for who may change the structure", async () => {
    const south = ((await post(owner, "/api/org/units", { name: "South" })).body as Any).unit.id as string;
    expect((await server.answer("PUT", `/api/org/units/${south}/context`, owner, {}, { text: "Closed on Sundays." })).status).toBe(200);
    const me = ((await server.answer("GET", "/api/identity/me", owner)).body as Any).person.id as string;
    expect((await server.answer("PUT", `/api/org/units/${south}/people/${me}`, owner, {}, { role: "responsible" })).status).toBe(200);
    const clerk = ((await post(owner, "/api/bots", { name: "Clerk", visibility: "everyone" })).body as Any).bot.id as string;
    expect((await server.answer("PUT", `/api/bots/${clerk}/unit`, owner, {}, { unitId: south })).status).toBe(200);

    const plain = await post(keeper, "/api/teams/export", { format: "backup" });
    expect(plain.status).toBe(200);
    expect((plain.body as Any).units).toBeUndefined();
    expect(JSON.stringify(plain.body)).not.toContain("Sundays");

    const file = (await post(owner, "/api/teams/export", { format: "backup" })).body as Any;
    expect(file.units).toEqual([expect.objectContaining({ name: "South", context: "Closed on Sundays." })]);
    expect(JSON.stringify(file)).not.toContain(me);

    const loose = await post(keeper, "/api/teams/import", file);
    expect(loose.status).toBe(201);
    expect((loose.body as Any).warnings.join(" ")).toContain("groups in this file were not restored");
    expect(await units()).toHaveLength(1);

    const back = await post(owner, "/api/teams/import", file);
    expect(back.status).toBe(201);
    expect((back.body as Any).warnings.join(" ")).toContain("responsible for 1 restored group(s)");
    const copy = (await units()).find((unit) => unit.name === "South 2")!;
    // Active where it was exported, and still a group made here: it waits to be activated.
    expect([(await units()).find((unit) => unit.id === south)!.assembling, copy.assembling]).toEqual([undefined, true]);
    expect(copy.people).toEqual([expect.objectContaining({ id: me, role: "responsible" })]);
    expect((back.body as Any).bots.map((bot: Any) => bot.unitId)).toContain(copy.id);
  }, 180_000);
});

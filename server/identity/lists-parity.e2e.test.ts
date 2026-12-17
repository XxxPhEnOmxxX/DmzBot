// Lists and reports on the real server in server mode (2026-12-14-26, parity): each case with who may and who may not.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

let server: IdentityServer;
let manager: string, ana: string;

beforeAll(async () => {
  server = await startIdentityServer();
  server.ownerCookie();
  manager = server.cookieFor(["bots.manage"]);
  ana = server.cookieFor([]);
}, 120_000);
afterAll(async () => { await server?.stop(); });

describe("an empty department (2026-12-16-12)", () => {
  const listed = async (cookie: string) => (await server.answer("GET", "/api/bots", cookie)).body.sections as string[];
  const order = (cookie: string, sections: string[]) => server.answer("PUT", "/api/sidebar-sections/order", cookie, {}, { sections });

  it("is in the list of who manages departments, who reorders it", async () => {
    for (const name of ["Empty A", "Empty B"]) {
      expect((await server.answer("POST", "/api/sidebar-sections", manager, {}, { name, botIds: [] })).status).toBe(200);
    }
    expect(await listed(manager)).toEqual(["Empty A", "Empty B"]);
    const moved = await order(manager, ["Empty B", "Empty A"]);
    expect(moved.status).toBe(200);
    expect(await listed(manager)).toEqual(["Empty B", "Empty A"]);
  });

  it("is neither shown to nor moved by another person", async () => {
    expect(await listed(ana)).toEqual([]);
    expect((await server.answer("GET", "/api/sidebar-sections", ana)).status).toBe(403);
    expect((await order(ana, ["Empty A", "Empty B"])).status).toBe(403);
    expect(await listed(manager)).toEqual(["Empty B", "Empty A"]);
  });
});

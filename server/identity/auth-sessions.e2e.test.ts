// What the old session list never did on a server in server mode: nothing it listed or ended, and no seat it counted.
// `GET/DELETE /api/auth/sessions` answer from an empty directory (identity.db holds the sessions, the directory holds
// none), so ending a session is the identity service's (its audit is proved in admin-activity.e2e.test.ts), and a seat is an address on the
// sign-in list. These hold the same with the route and the directory's list gone.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

let server: IdentityServer;
let owner: string;
beforeAll(async () => {
  server = await startIdentityServer();
  owner = server.ownerCookie();
}, 60_000);
afterAll(async () => { await server?.stop(); });

type Event = { event: string; target: string | null };
const auditEvents = async () => ((await server.answer("GET", "/api/identity/audit?limit=500", owner)).body.events ?? []) as Event[];
const activity = async () => JSON.stringify((await server.answer("GET", "/api/admin-activity?what=all", owner)).body.entries ?? []);

describe("ending a session by its id", () => {
  it("revokes no one's session and writes no audit row, whatever id it is asked about", async () => {
    const other = server.cookieFor([]);
    const mine = other.split("=")[1]!;
    const { id: otherId } = (await server.answer("GET", "/api/identity/me", other)).body.person as { id: string };
    expect((await server.answer("GET", "/api/identity/me", other)).status).toBe(200);
    const eventsBefore = (await auditEvents()).length;
    const activityBefore = await activity();

    for (const id of [otherId, mine, "no-such-session"]) {
      const answered = await server.answer("DELETE", `/api/auth/sessions/${id}`, owner);
      expect(answered.status, `DELETE ${id}`).not.toBe(200);
    }

    expect((await server.answer("GET", "/api/identity/me", other)).status, "the other person is still signed in").toBe(200);
    expect(await auditEvents()).toHaveLength(eventsBefore);
    expect(await activity()).toBe(activityBefore);
    expect((await auditEvents()).filter((row) => row.event === "session.revoke" || row.event === "session.ended")).toEqual([]);
  }, 60_000);
});

describe("the seat count", () => {
  it("counts the addresses of the sign-in list and not the people who are signed in", async () => {
    const put = await server.answer("PUT", "/api/config", owner, {}, { signIn: { admins: ["ada@seats.test"], members: ["grace@seats.test", "@seats.test"] } });
    expect(put.status, JSON.stringify(put.body)).toBe(200);
    server.cookieFor([]);
    server.cookieFor([]);
    const counted = await server.answer("GET", "/api/seats", server.cookieFor(["usage.manage"]));
    expect(counted.status, JSON.stringify(counted.body)).toBe(200);
    expect(counted.body).toEqual({ seats: 2 });
  }, 60_000);
});

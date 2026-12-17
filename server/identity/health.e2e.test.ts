// GET /api/health on the real server in server mode: a stranger reads what they always did, byte for byte; a signed-in
// person also reads what the server can do, which the screen needs; what it runs is for those who manage the server.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { launchVerificationServer } from "../../scripts/control-dmz.ts";
import { seedIdentity } from "../testing/server-fixture.ts";

type Fixture = Awaited<ReturnType<typeof launchVerificationServer>>;

const PROXIED = { "x-forwarded-for": "203.0.113.7", "x-forwarded-proto": "https" };
const CAPABILITIES = { ipeAvatars: 1, guardedMessages: 1, guardedRequests: 1, guardedFullAccess: 1, guardedOnBehalfOf: 1 };

describe("health on a server", () => {
  let fixture: Fixture;
  let member: string, admin: string;
  const read = async (headers: Record<string, string>) => (await fetch(`${fixture.info.url}/api/health`, { headers })).text();

  beforeAll(async () => {
    fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, { serverMode: true });
    [member, admin] = seedIdentity({ dataDir: fixture.info.dataDir, people: [
      { permissions: [], profileName: "Health member", email: "health-member@example.test" },
      { permissions: ["server.manage"], profileName: "Health admin", email: "health-admin@example.test" },
    ] }).map((person) => person.cookie) as [string, string];
  }, 120_000);
  afterAll(async () => { await fixture?.close(); });

  it("answers without a session as before, byte for byte", async () => {
    for (const extra of [{}, { cookie: "__Host-dmz_session=not-a-session" }, { authorization: "Bearer dmz_not_a_token" }] as Record<string, string>[]) {
      expect(await read({ ...PROXIED, ...extra }), JSON.stringify(extra)).toBe('{"ok":true}');
      expect(await read(extra), JSON.stringify(extra)).toMatch(/^\{"app":"dmzbot","pid":\d+\}$/);
    }
  });

  it("tells a signed-in member what the server can do, and nothing of what it runs", async () => {
    expect(JSON.parse(await read({ ...PROXIED, cookie: member }))).toEqual({ app: "dmzbot", capabilities: CAPABILITIES });
  });

  it("tells whoever manages the server the rest too", async () => {
    const body = JSON.parse(await read({ ...PROXIED, cookie: admin })) as Record<string, unknown>;
    expect(body).toMatchObject({ app: "dmzbot", capabilities: CAPABILITIES, pid: expect.any(Number), static: expect.any(Boolean) });
  });
});

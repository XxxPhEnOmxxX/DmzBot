import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { openGuard } from "../email/client.ts";
import type { DiscoverDeps } from "../email/discover.ts";
import { createPersonEmail } from "../email/people.ts";
import { createEmailService } from "../email/service.ts";
import { EMAIL_FILE } from "../email/store.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createEmailRoutes } from "./email.ts";

const PASSWORD = "fake-mailbox-password-1";
const NOWHERE: DiscoverDeps = { fetchText: async () => null, mx: async () => [], srv: async () => [], cname: async () => [], reverse: async () => [] };
const FAKES = {
  discover: NOWHERE, guard: openGuard,
  test: { mailbox: (async () => ({ messages: 1 })) as never, sending: (async () => {}) as never, send: (async () => ({ messageId: "<1@x>", accepted: [], rejected: [], filed: false })) as never },
};
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

const session = (id: string, permissions: string[]): RequestAuth => ({
  kind: "session", via: "cookie", scopes: ["client"],
  session: { id: `s-${id}`, userId: id, identityPerson: true, email: `${id}@acme.test` },
  principal: { permissions: new Set(permissions) },
}) as unknown as RequestAuth;
const ANA = session("ana", ["connections.own"]);
const BIA = session("bia", ["connections.own", "connectors.manage"]);
const ADDRESS = "ana@shop.example";
const at = `/api/email/accounts/${encodeURIComponent(ADDRESS)}`;

function setup(box = true) {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-mail-people-"));
  dirs.push(dataDir);
  const people = createPersonEmail({ dataDir, available: () => box, active: () => true, service: FAKES });
  const route = createEmailRoutes({ service: createEmailService({ dataDir, ...FAKES }), people });
  const call = async (auth: RequestAuth, method: string, path = "/api/email", body: unknown = {}) => {
    let answer: { status: number; body: Record<string, unknown> } | undefined;
    await route({
      req: { headers: { "content-type": "application/json" } }, res: { setHeader() {} }, path, method, auth,
      json: (_res: unknown, status: number, value: Record<string, unknown>) => { answer = { status, body: value }; }, readBody: async () => body,
    } as never);
    return answer!;
  };
  const connect = (auth: RequestAuth) => call(auth, "POST", "/api/email/accounts", { address: ADDRESS, password: PASSWORD, imapHost: "imap.shop.example", smtpHost: "smtp.shop.example" });
  return { dataDir, people, call, connect };
}

describe("a mailbox on a server is the person's who connected it", () => {
  it("another person, even an administrator, can't list, test, change or disconnect it", async () => {
    const { call, connect, people } = setup();
    expect((await connect(ANA)).body).toMatchObject({ ok: true });
    expect((await call(ANA, "GET")).body).toMatchObject({ state: "connected", accounts: [{ address: ADDRESS }] });
    expect((await call(BIA, "GET")).body).toEqual({ state: "signed-out", accounts: [], own: true });
    expect((await call(BIA, "POST", `${at}/test`)).body).toMatchObject({ ok: false });
    expect((await call(BIA, "POST", `${at}/outgoing`, { smtpHost: "smtp.evil.example" })).body).toMatchObject({ ok: false });
    await call(BIA, "DELETE", at);
    expect(people.of(personKeyOf("ana")).store.list()).toHaveLength(1);
  });

  it("keeps it in the person's own folder of people-connections", async () => {
    const { dataDir, connect } = setup();
    await connect(ANA);
    expect(existsSync(join(dataDir, "people-connections", "email", personKeyOf("ana"), EMAIL_FILE))).toBe(true);
    expect(existsSync(join(dataDir, EMAIL_FILE))).toBe(false);
  });

  it("asks for connections.own and a person's own session", async () => {
    const { call, connect } = setup();
    for (const auth of [
      session("cy", ["connectors.manage"]),
      { kind: "loopback", scopes: ["admin"] } as RequestAuth,
      { kind: "turn" } as unknown as RequestAuth,
    ]) {
      expect((await call(auth, "GET")).status).toBe(403);
      expect((await connect(auth)).status).toBe(403);
    }
  });

  it("connects nothing without the bot box, and says why", async () => {
    const { dataDir, call, connect } = setup(false);
    expect((await call(ANA, "GET")).body).toMatchObject({ state: "unavailable", accounts: [], reason: expect.stringContaining("bot sandbox") });
    expect((await connect(ANA)).body).toMatchObject({ ok: false, error: expect.stringContaining("bot sandbox") });
    expect(existsSync(join(dataDir, "people-connections"))).toBe(false);
  });

  it("says one saved before exists only to who manages connectors, and why none connects in a key to translate", async () => {
    const { dataDir, call } = setup();
    await createEmailService({ dataDir, ...FAKES }).connect({ address: ADDRESS, password: PASSWORD, imapHost: "imap.shop.example", smtpHost: "smtp.shop.example" });
    expect((await call(BIA, "GET")).body).toMatchObject({ legacy: true, accounts: [] });
    expect((await call(ANA, "GET")).body).not.toHaveProperty("legacy");
    expect((await setup(false).call(ANA, "GET")).body).toMatchObject({ reasonKey: "serverError.connections.unavailable" });
  });

  it("a mailbox saved before, with no owner, goes to nobody and stays on disk", async () => {
    const { dataDir, call } = setup();
    await createEmailService({ dataDir, ...FAKES }).connect({ address: ADDRESS, password: PASSWORD, imapHost: "imap.shop.example", smtpHost: "smtp.shop.example" });
    const before = readFileSync(join(dataDir, EMAIL_FILE));
    for (const auth of [ANA, BIA]) {
      expect((await call(auth, "GET")).body).toMatchObject({ accounts: [] });
      await call(auth, "DELETE", at);
    }
    expect(readFileSync(join(dataDir, EMAIL_FILE)).equals(before)).toBe(true);
  });
});

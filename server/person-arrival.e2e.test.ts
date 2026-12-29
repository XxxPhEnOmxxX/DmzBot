// An invited person comes in and finds what was asked for them (2026-12-27-90), on a real server with the simulated
// messenger (testing/simulated-messenger-hooks.mjs) and a loopback mail server.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createArrivals } from "./identity/arrivals.ts";
import { createMessengers } from "./identity/messengers.ts";
import { createOrg } from "./identity/org.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";
import { startMailbox, type Mailbox } from "./testing/mailbox.ts";

const WAIT = { timeout: 30_000, interval: 100 }, PASSWORD = "harbor-violet-27-lantern", EMAIL = "new.buyer@example.test";
/** The text of a message as typed: nodemailer sends it quoted-printable. */
const decoded = (data: string) => data.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/g, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));

describe("an invited person", () => {
  let folder: string, mailbox: Mailbox, server: IdentityServer, owner: string, unit: string, channel: string;
  const mailTo = (to: string) => mailbox.sent.filter((one) => one.to === to).map(({ data }) => decoded(data));

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "dmz-arrival-e2e-"));
    mailbox = await startMailbox();
    server = await startIdentityServer({
      NODE_OPTIONS: `--import=${new URL("./testing/simulated-messenger-hooks.mjs", import.meta.url).href}`, DMZ_TEST_SIMULATED_MESSENGER: folder, DMZ_SIGNIN_SMTP_URL: mailbox.url,
    });
    owner = server.ownerCookie();
    await server.restart(() => server.database((db) => {
      const org = createOrg(db), messengers = createMessengers(db, org.read), id = String(db.prepare("SELECT id FROM people WHERE profile_id = 'owner'").get()!.id);
      messengers.judgeWith({ bot: () => null, ownBotOf: () => null, gaps: () => ({}) });
      unit = org.createUnit(id, { name: "Buying" }).id;
      const made = messengers.add(id, { kind: "simulated", name: "Office", place: { at: "company" }, default: { own: true } });
      channel = messengers.change(id, made.id, made.revision, { on: true }).id;
    }));
  }, 240_000);
  afterAll(async () => { await server?.stop(); await mailbox?.close(); rmSync(folder, { recursive: true, force: true }); });

  it("is put in the group, and invited to a channel of each one's own bot without having opened the web", async () => {
    const invited = await server.answer("POST", "/api/identity/invites", owner, {}, { email: EMAIL, profileId: "member", arrival: { unit, role: "member", channels: [channel] } });
    expect(invited.status, JSON.stringify(invited.body)).toBe(200);
    await vi.waitFor(() => { expect(mailTo(EMAIL)).toHaveLength(1); }, WAIT);
    const token = /\/convite#([A-Za-z0-9_-]+)/.exec(mailTo(EMAIL)[0]!)![1]!;
    const entered = await server.answer("POST", "/api/identity/invites/accept", undefined, {}, { token, name: "New Buyer", password: PASSWORD });
    expect([entered.status, entered.body]).toEqual([200, { status: "done" }]);
    const kept = () => server.database((db) => {
      const org = createOrg(db), id = String(db.prepare("SELECT id FROM people WHERE email = ?").get(EMAIL)!.id);
      return { arrival: createArrivals(db, { org, messengers: createMessengers(db, org.read) }).of(id), role: org.read().people.get(unit)?.get(id), history: db.prepare("SELECT operations FROM org_changes").all().map(({ operations }) => String(operations)) };
    });
    await vi.waitFor(() => { expect(kept(), server.output().slice(-2_000)).toMatchObject({ arrival: { unitState: "done", channels: [{ id: channel, state: "done" }] }, role: "member" }); }, WAIT);
    expect(mailTo(EMAIL)).toHaveLength(2);
    expect(mailTo(EMAIL)[1]).toContain("Office");
    // The line in the structure's history, beside the rest.
    expect(kept().history).toEqual([expect.stringContaining('"add_person"')]);
  }, 90_000);
});

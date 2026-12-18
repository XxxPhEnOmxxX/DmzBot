// What becomes of a person's mailbox on a server beyond their own screens (2026-12-17-35): deactivation, redaction, moves.
import { chmodSync, existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { secretModesCheck } from "../doctor/checks/secret-modes.ts";
import { personKeyOf } from "../person-key.ts";
import { PeopleConnections } from "../team-connections.ts";
import { openGuard } from "./client.ts";
import type { DiscoverDeps } from "./discover.ts";
import { createPersonEmail, movableMailboxes } from "./people.ts";
import { createEmailService } from "./service.ts";
import { EMAIL_FILE, EMAIL_KEY_FILE } from "./store.ts";

const ANA = personKeyOf("ana"), BIA = personKeyOf("bia");
const NOWHERE: DiscoverDeps = { fetchText: async () => null, mx: async () => [], srv: async () => [], cname: async () => [], reverse: async () => [] };
const SERVERS = { imapHost: "imap.shop.example", smtpHost: "smtp.shop.example" };
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function setup() {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-mail-person-"));
  dirs.push(dataDir);
  const inactive = new Set<string>();
  let meanwhile = async () => {};
  const fakes = { discover: NOWHERE, guard: openGuard, test: { mailbox: (async () => { await meanwhile(); return { messages: 1 }; }) as never, sending: (async () => {}) as never } };
  const people = createPersonEmail({ dataDir, available: () => true, active: (person) => !inactive.has(person), service: fakes });
  const connections = new PeopleConnections({ dataDir, clients: () => undefined, isOwnerLive: () => true });
  const connect = (person: string, name: string) => people.of(person).connect({ address: `${name}@shop.example`, password: `${name}-password-123`, ...SERVERS });
  const deactivate = async (person: string) => { inactive.add(person); if (connections.held().includes(person)) await connections.forgetPerson(person); };
  const folder = (person: string) => join(dataDir, "people-connections", "email", person);
  return { dataDir, people, connections, connect, deactivate, folder, fakes, during: (run: () => Promise<void>) => { meanwhile = run; } };
}

describe("deactivating a person", () => {
  it("deletes their mailbox from the server, and nobody else's", async () => {
    const { connect, deactivate, folder, connections } = setup();
    await connect(ANA, "ana");
    await connect(BIA, "bia");
    expect(connections.held().sort()).toEqual([ANA, BIA].sort());
    await deactivate(ANA);
    expect(existsSync(folder(ANA))).toBe(false);
    expect(existsSync(join(folder(BIA), EMAIL_FILE))).toBe(true);
  });

  it("isn't undone by a connection that was still under way", async () => {
    const { connect, deactivate, folder, during } = setup();
    await connect(ANA, "ana");
    during(() => deactivate(ANA));
    expect(await connect(ANA, "ana-again")).toMatchObject({ ok: false });
    expect(existsSync(folder(ANA))).toBe(false);
  });
});

describe("saved passwords", () => {
  it("are masked for every person, and no longer once removed", async () => {
    const { connect, people, deactivate } = setup();
    const text = "one ana-password-123 two bia-password-123";
    expect(people.scrub(text)).toBe(text);
    await connect(ANA, "ana");
    await connect(BIA, "bia");
    expect(people.scrub(text)).not.toMatch(/password-123/);
    await deactivate(ANA);
    expect(people.scrub(text)).toContain("ana-password-123");
    expect(people.scrub(text)).not.toContain("bia-password-123");
  });
});

describe("redaction, which runs on every piece of text of a turn", () => {
  it("doesn't go to the disk again until a mailbox is saved or removed", async () => {
    const { connect, people, folder } = setup();
    await connect(ANA, "ana");
    expect(people.scrub("ana-password-123")).not.toContain("password");
    rmSync(folder(ANA), { recursive: true });
    expect(people.scrub("ana-password-123"), "still the list it read").not.toContain("password");
  });

  it("sees a password saved or removed at once", async () => {
    const { connect, people, connections } = setup();
    const masked = (name: string) => !people.scrub(`${name}-password-123`).includes("password");
    expect(masked("ana")).toBe(false);
    await connect(ANA, "ana");
    expect(masked("ana")).toBe(true);
    await connect(BIA, "bia");
    expect(masked("bia")).toBe(true);
    people.of(BIA).disconnect("bia@shop.example");
    expect([masked("ana"), masked("bia")]).toEqual([true, false]);
    await connections.forgetPerson(ANA);
    expect(masked("ana")).toBe(false);
  });
});

describe("a move of the install's connections", () => {
  it("carries no mailbox from a server of several people, not even the one saved before", async () => {
    const { dataDir, people, fakes } = setup();
    const before = createEmailService({ dataDir, ...fakes });
    await before.connect({ address: "old@shop.example", password: "old-password-123", ...SERVERS });
    expect(movableMailboxes(before, people)).toBeUndefined();
    expect(movableMailboxes(before, null)!.accounts().map((one) => one.address)).toEqual(["old@shop.example"]);
  });
});

describe.skipIf(process.platform === "win32")("doctor", () => {
  it("makes each person's mailbox files their server user's alone", async () => {
    const { dataDir, connect, folder } = setup();
    await connect(ANA, "ana");
    for (const name of [EMAIL_FILE, EMAIL_KEY_FILE]) chmodSync(join(folder(ANA), name), 0o644);
    const check = secretModesCheck();
    const finding = await check.check({ dataDir } as never);
    expect(finding).toMatchObject({ status: "problem" });
    check.fix!({ dataDir } as never, finding, { note: () => {} } as never);
    for (const name of [EMAIL_FILE, EMAIL_KEY_FILE]) expect(statSync(join(folder(ANA), name)).mode & 0o777).toBe(0o600);
  });
});

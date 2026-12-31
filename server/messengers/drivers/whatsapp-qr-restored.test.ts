// A backup put back brings a session that is behind: it opens no new message, and may fight the one that is not (U5a).
import { rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it, vi } from "vitest";

import { openIdentityDb } from "../../identity/db.ts";
import { runMessengersCli } from "../cli.ts";
import { openMessengers } from "../db.ts";
import type { ConnectionState } from "../driver.ts";
import { MESSENGERS_KEY_FILE } from "../seal.ts";
import { createSupervisor } from "../supervisor.ts";
import { fixture, WAIT } from "../testing/whatsapp-qr-fixture.ts";

const env = { DMZ_PUBLIC_URL: "https://dmz.example.test" };
type Fixture = Awaited<ReturnType<typeof fixture>>;

async function down(f: Fixture) {
  await f.supervisor.stop();
  f.store.close();
  openIdentityDb(f.dir).close();
}
const signOut = (f: Fixture) => {
  const said: string[] = [], say = (line: string) => { said.push(line); };
  return { code: runMessengersCli(["sign-out", "--all", "--data-dir", f.dir], { env, log: say, error: say }), said: said.join("\n") };
};
function up(f: Fixture) {
  const store = openMessengers(f.dir), states: ConnectionState[] = [], open = vi.spyOn(f.driver, "open");
  const supervisor = createSupervisor({
    store, channels: { channel: (id) => f.channels.get(id) ?? null, channels: () => [...f.channels.values()], mayManage: () => true }, driverOf: () => f.driver,
    receive: async () => {}, callAt: () => null, notDelivered: () => {}, mayResend: () => false, changed: (id, state) => { if (id === "one") states.push(state); }, out: () => {}, over: () => {}, connected: () => {}, accountChanged: () => {}, bannedSessionEnded: () => {},
  });
  f.ends(async () => { await supervisor.stop(); store.close(); });
  supervisor.start();
  return { store, supervisor, states, open };
}

it("opens nothing after a backup is put back, knows the number it was, and pairs again with a new code", async () => {
  const f = await fixture();
  f.channels.delete("two");
  await f.ready();
  const accounts = f.store.db.prepare("SELECT channel, ref FROM accounts").all();
  expect(f.rows()).toBeGreaterThan(0);
  await down(f);

  expect(signOut(f)).toEqual({ code: 0, said: expect.stringContaining("1 channel") });

  const { store, supervisor, states, open } = up(f);
  await new Promise((done) => { setTimeout(done, 300); });
  expect(open).not.toHaveBeenCalled();
  expect(states).toEqual([{ is: "refused", why: "signed-out" }]);
  expect(store.db.prepare("SELECT count(*) AS n FROM sessions").get()).toEqual({ n: 0 });
  expect(store.db.prepare("SELECT channel, ref FROM accounts").all(), "the same number stays the same account").toEqual(accounts);
  await supervisor.connect("one", {}, "admin");
  await vi.waitFor(() => { expect(supervisor.pairingOf("one", "admin")).not.toBeNull(); }, WAIT);
}, 60_000);

it("ends the session also when its key is not there, since the key may come back", async () => {
  const f = await fixture();
  await f.ready();
  await down(f);
  rmSync(join(f.dir, MESSENGERS_KEY_FILE));
  expect(signOut(f).code).toBe(0);
  const db = new DatabaseSync(join(f.dir, "messengers.db"));
  try { expect(db.prepare("SELECT count(*) AS n FROM sessions").get()).toEqual({ n: 0 }); } finally { db.close(); }
}, 60_000);

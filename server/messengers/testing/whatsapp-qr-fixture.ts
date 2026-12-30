// A channel of WhatsApp on the real supervisor and database, turned to the fake.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, vi } from "vitest";

import { openMessengers } from "../db.ts";
import type { ConnectionState, Incoming, MessengerRef, PairingStep } from "../driver.ts";
import { createWhatsAppQr } from "../drivers/whatsapp-qr.ts";
import { createVault } from "../secrets.ts";
import { createSupervisor } from "../supervisor.ts";
import { startFakeWhatsApp, type FakePhone } from "./fake-whatsapp.ts";
import type { TestThread } from "./whatsapp-qr-test.worker.ts";

export const WAIT = { timeout: 40_000, interval: 10 };
export const OURS: FakePhone = { phone: "5511900000001", lid: "90000000000001" }, OTHER: FakePhone = { phone: "5511900000009", lid: "90000000000009" };
const clean: (() => Promise<unknown> | void)[] = [];
afterEach(async () => { vi.restoreAllMocks(); for (const undo of clean.splice(0).reverse()) await undo(); });

export async function fixture({ refs, qrMs, wrong, unopenedMs, settleMs, ackMs, fileMs, line }: { /** The thread turned to the fake, when not the one of the source. */ line?: URL; ackMs?: number; fileMs?: number; refs?: number; qrMs?: number; wrong?: TestThread["wrong"]; unopenedMs?: number; settleMs?: number } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-qr-"));
  clean.push(() => rmSync(dir, { recursive: true, force: true }));
  const store = openMessengers(dir);
  clean.push(() => store.close());
  const fake = await startFakeWhatsApp(refs ? { refs } : {});
  clean.push(() => fake.close());
  const driver = createWhatsAppQr({ speed: 100, ...(unopenedMs === undefined ? {} : { unopenedMs }), ...(settleMs === undefined ? {} : { settleMs }), thread: { file: line ?? new URL("../testing/whatsapp-qr-test.worker.ts", import.meta.url), data: { url: fake.url, root: fake.root, files: fake.files.port, ...(fileMs ? { fileMs } : {}), ...(qrMs ? { qrMs } : {}), ...(ackMs ? { ackMs } : {}), ...(wrong ? { wrong } : {}) } satisfies TestThread } });
  const states: Record<string, ConnectionState[]> = {}, resends: string[] = [], received: { channel: string; message: Incoming }[] = [], changed = vi.fn(), wiped = vi.fn(), channels = new Map<string, MessengerRef & { on: boolean }>();
  for (const id of ["one", "two"]) channels.set(id, { id, kind: "whatsapp-qr", settings: {}, on: true });
  /** The groups the core lets in. */
  const allowed = new Set<string>();
  let delay = 0, broken: ((message: Incoming) => boolean) | null = null;
  const supervisor = createSupervisor({
    store, channels: { channel: (id) => channels.get(id) ?? null, channels: () => [...channels.values()], mayManage: () => true }, driverOf: () => driver,
    receive: async (channel, message) => { if (delay) await new Promise((done) => { setTimeout(done, delay); }); if (broken?.(message)) throw new Error("disk full"); received.push({ channel, message }); }, callAt: () => null, notDelivered: () => {}, mayResend: (_channel, id) => { resends.push(id); return true; }, keeps: (_channel, conversation) => allowed.has(conversation),
    changed: (id, state) => { (states[id] ??= []).push(state); }, out: () => {}, over: () => {}, connected: () => {}, accountChanged: changed, bannedSessionEnded: wiped,
  });
  clean.push(() => supervisor.stop());
  const step = (id = "one") => supervisor.pairingOf(id, "admin"), state = (id = "one") => supervisor.stateOf(id);
  const shown = async (id = "one"): Promise<NonNullable<PairingStep>> => vi.waitFor(() => { const now = step(id); expect(now, JSON.stringify(states)).not.toBeNull(); return now!; }, WAIT);
  const is = async (wanted: ConnectionState, id = "one") => vi.waitFor(() => { expect(state(id), JSON.stringify(states[id])).toEqual(wanted); }, WAIT);
  const connect = (id = "one", fields: Record<string, string> = {}) => supervisor.connect(id, fields, "admin");
  async function pair(id = "one", phone = OURS) {
    await connect(id);
    expect(fake.scan((await shown(id)).value, phone)).toBe(true);
    await is({ is: "on" }, id);
  }
  /** Paired, and WhatsApp hands over what comes. */
  async function ready(): Promise<void> {
    await pair();
    await vi.waitFor(() => { expect(fake.connected()).toBe(true); }, WAIT);
  }
  const vault = createVault(store), rows = (id = "one") => (store.db.prepare("SELECT count(*) AS n FROM sessions WHERE channel = ?").get(id) as { n: number }).n;
  return { lets: (conversation: string) => { allowed.add(conversation); }, shuts: (conversation: string) => { allowed.delete(conversation); }, ends: (undo: () => Promise<unknown> | void) => { clean.push(undo); }, /** The core fails to keep what `which` picks; null, it is well again. */ breaks: (which: typeof broken) => { broken = which; }, slow: (ms: number) => { delay = ms; }, bytes: () => readdirSync(dir).filter((name) => name.startsWith("messengers.db")).map((name) => readFileSync(join(dir, name)).toString("latin1")).join(), dir, store, fake, driver, supervisor, states, received, resends, changed, wiped, channels, step, state, shown, is, connect, pair, ready, vault, rows };
}

// A server small enough to be killed over and over: the real database, connection and way in of the core, against the fake
// WhatsApp of the test that started it. It dies at the step the test names, and writes down, on disk, what was kept, what
// the core took and what reached the bot.
import { appendFileSync, closeSync, existsSync, fsyncSync, openSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { createBlocks } from "../blocks.ts";
import { openMessengers } from "../db.ts";
import type { DriverContext } from "../driver.ts";
import { createWhatsAppQr } from "../drivers/whatsapp-qr.ts";
import { createIntake } from "../intake.ts";
import { createVault } from "../secrets.ts";

export type DiesAt = "before-commit" | "after-commit" | "before-receive" | "after-receive" | null;
/** `group`: a group a bot was let into, by the id of its conversation. */
interface Orders { dir: string; url: string; root: { publicKey: string; serial: number }; dies: DiesAt; group?: string }

const { dir, url, root, dies, group }: Orders = JSON.parse(readFileSync(0, "utf8"));
const kept = join(dir, "kept.txt"), received = join(dir, "received.txt"), delivered = join(dir, "delivered.txt"), keys = join(dir, "keys.txt");
const linesOf = (file: string) => (existsSync(file) ? readFileSync(file, "utf8").split("\n") : []);
const note = (file: string, line: string) => {
  appendFileSync(file, `${line}\n`);
  const handle = openSync(file, "r+");
  fsyncSync(handle);
  closeSync(handle);
};
const die = () => { process.kill(process.pid, "SIGKILL"); for (;;) { /* the signal is on its way */ } };

const messengers = openMessengers(dir), vault = createVault(messengers), real = vault.sessionOf("c1");
/** An entry on disk has its conversation before its value. */
const idOf = (value: Buffer) => String(JSON.parse(value.toString("utf8", value.indexOf("{"))).key.id);
/** Something new was received: what an earlier server left in the journal is not what this one dies at. */
let fresh = false;
const session: DriverContext["session"] = {
  ...real,
  commit(change) {
    const entry = change.write?.find(({ name }) => name.startsWith("journal/")), leaves = change.remove?.some((name) => name.startsWith("journal/"));
    if (entry && dies === "before-commit") die();
    if (leaves && fresh && dies === "after-receive") die();
    real.commit(change);
    if (entry) note(kept, idOf(entry.value));
    if (entry && dies === "after-commit") die();
  },
};
const intake = createIntake({
  store: messengers, blocks: createBlocks(messengers, () => "whatsapp-qr/c1"), service: () => ({ space: "whatsapp-qr/c1" }), personOf: () => "lia", attends: () => ({ bot: "orders", link: "l1", by: "default", as: "person" }),
  brought: () => null, waitsForYes: () => false, askAgain: () => null, notice: () => {}, ended: async () => {}, log: () => {},
  // Killed before it noted that this was delivered, the core delivers it again by the same key, and who takes it lets it go
  // (host/messenger-person.ts).
  async deliver({ messages }) { take(messages); },
  ...(group === undefined ? {} : { groups: {
    standing: () => ({ is: "active", mode: "called", bots: ["orders"], readsSince: 0 }), nameOf: () => "Orders", uses: () => true, busy: () => false, taken: () => false,
    async deliver({ messages }) { take(messages); }, decided: () => true, left: () => {}, joined: () => {}, back: () => {}, changed: () => {}, pending: () => {}, endless: () => {},
  } }),
});
function take(messages: readonly { key: string; text?: string | undefined }[]): void {
  for (const { key, text } of messages) {
    if (!linesOf(keys).includes(key)) { note(keys, key); note(delivered, text!); }
  }
}
// The group was let in before, so the connection may keep what is written there.
if (group !== undefined) await intake.receive("c1", { is: "joined", bot: true, id: "room/0", at: 1, conversation: { id: group, kind: "group" }, from: { id: "someone" } });
intake.resume();
const over = (why: string, code: number) => { process.stderr.write(`${why}\n`); process.exit(code); };
await createWhatsAppQr({ thread: { file: new URL("./whatsapp-qr-test.worker.ts", import.meta.url), data: { url, root: { ...root, publicKey: Buffer.from(root.publicKey, "base64") } } } }).open({
  channel: { id: "c1", kind: "whatsapp-qr", settings: {} }, session, secrets: vault.secretsOf("c1"), cursor: vault.cursorOf("c1"),
  keeps: (conversation) => intake.keeps("c1", conversation), address: () => {}, accountName: () => {}, account: () => ({ read: () => null, write: () => {} }), mayResend: () => false, pairing: () => {}, notDelivered: () => {}, signal: new AbortController().signal,
  state({ is }) { if (is === "down" || is === "refused") over(`the connection is ${is}`, 4); },
  async receive(message) {
    // What is said of a group is not what was written.
    if (message.is !== "message") return intake.receive("c1", message, { missed: false });
    const had = linesOf(received);
    // The test kills it, once the fake was told the message is here.
    if (dies === "before-receive" && !had.includes(message.id)) return new Promise<never>(() => {});
    // Whether it is the second time is for the core to know.
    await intake.receive("c1", message, { missed: false });
    if (!had.includes(message.id)) { note(received, message.id); fresh = true; }
  },
}).catch((error: Error) => over(`did not open: ${error.message}`, 5));

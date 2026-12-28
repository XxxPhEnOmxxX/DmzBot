// A server small enough to be killed over and over: the real database, journal and thread, against the fake WhatsApp of
// the test that started it. It dies at the step the test names, and writes down, on disk, what was kept and received.
import { appendFileSync, closeSync, existsSync, fsyncSync, openSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { openMessengers } from "../db.ts";
import type { DriverContext } from "../driver.ts";
import { createJournal } from "../drivers/whatsapp-qr-journal.ts";
import { openLink } from "../drivers/whatsapp-qr-link.ts";
import { createVault } from "../secrets.ts";

export type DiesAt = "before-commit" | "after-commit" | "before-receive" | "after-receive" | null;
interface Orders { dir: string; url: string; root: { publicKey: string; serial: number }; dies: DiesAt }

const { dir, url, root, dies }: Orders = JSON.parse(readFileSync(0, "utf8"));
const kept = join(dir, "kept.txt"), received = join(dir, "received.txt");
const note = (file: string, line: string) => {
  appendFileSync(file, `${line}\n`);
  const handle = openSync(file, "r+");
  fsyncSync(handle);
  closeSync(handle);
};
const die = () => { process.kill(process.pid, "SIGKILL"); for (;;) { /* the signal is on its way */ } };

const messengers = openMessengers(dir), real = createVault(messengers).sessionOf("c1");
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
const journal = createJournal({
  session,
  stuck: () => process.exit(3),
  async deliver(value) {
    const id = idOf(value), had = existsSync(received) ? readFileSync(received, "utf8").split("\n") : [];
    // The test kills it, once the fake was told the message is here.
    if (dies === "before-receive" && !had.includes(id)) return new Promise<never>(() => {});
    // As the core does: the same id a second time is not a second message.
    if (!had.includes(id)) { note(received, id); fresh = true; }
  },
});
await journal.empty();
openLink({
  session, journal, thread: { file: new URL("./whatsapp-qr-test.worker.ts", import.meta.url), data: { url, root: { ...root, publicKey: Buffer.from(root.publicKey, "base64") } } },
  said: () => {},
}).ended.then((why: string) => { process.stderr.write(`line over: ${why}\n`); process.exit(4); });

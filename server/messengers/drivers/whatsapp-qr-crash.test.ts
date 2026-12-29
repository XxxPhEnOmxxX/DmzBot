// The first proof of the connection: killed at any point between opening a message and handing it over, nothing it was
// told is lost, nothing arrives twice, and WhatsApp is never told that something is here before it is on disk.
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BufferJSON } from "baileys";
import { afterEach, describe, expect, it } from "vitest";

import { openMessengers } from "../db.ts";
import { createVault } from "../secrets.ts";
import { startFakeWhatsApp, type FakeWhatsApp } from "../testing/fake-whatsapp.ts";
import type { DiesAt } from "../testing/whatsapp-qr-crash.ts";

/** The whole proof is 20 of each: DMZ_CRASH_ROUNDS=20. */
const ROUNDS = Number(process.env.DMZ_CRASH_ROUNDS ?? 2);
const SERVER = join(import.meta.dirname, "../testing/whatsapp-qr-crash.ts");

const lines = (file: string) => existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean) : [];
async function until(what: string, done: () => boolean, ms = 60_000): Promise<void> {
  const end = Date.now() + ms;
  while (!done()) {
    if (Date.now() > end) throw new Error(`Timed out: ${what}`);
    await new Promise((next) => { setTimeout(next, 10); });
  }
}

const clean: (() => Promise<void> | void)[] = [];
afterEach(async () => { for (const undo of clean.splice(0).reverse()) await undo(); });

function serverOf(dir: string, fake: FakeWhatsApp, dies: DiesAt, group?: string) {
  const child: ChildProcess = spawn(process.execPath, [SERVER], { stdio: ["pipe", "ignore", "pipe"], env: { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR } });
  let errors = "";
  child.stderr!.on("data", (part) => { errors += part; });
  const over = new Promise<string>((done) => { child.once("exit", (code, signal) => done(signal ?? `code ${code}: ${errors}`)); });
  child.stdin!.end(JSON.stringify({ dir, url: fake.url, root: { ...fake.root, publicKey: Buffer.from(fake.root.publicKey).toString("base64") }, dies, group }));
  const kill = async () => { child.kill("SIGKILL"); await over; };
  clean.push(kill);
  return { over, kill, errors: () => errors };
}

describe("the WhatsApp connection, killed", () => {
  const STEPS: [string, DiesAt][] = [
    ["before what it opened is kept", "before-commit"],
    ["once it is kept, and before WhatsApp is told", "after-commit"],
    ["once WhatsApp is told, and before the core has it", "before-receive"],
    ["once the core has it, and before it leaves the journal", "after-receive"],
  ];
  const GROUP = "120363000000000001@g.us", HERE = `90000000000001/${GROUP}`;
  it.each(["a person", "a group"].flatMap((where) => STEPS.map(([name, dies]) => [where, name, dies] as const)))("by what %s writes, %s, loses nothing and repeats nothing", async (where, _name, dies) => {
    const group = where === "a group" ? HERE : undefined;
    const dir = mkdtempSync(join(tmpdir(), "dmz-crash-")), kept = join(dir, "kept.txt"), received = join(dir, "received.txt"), delivered = join(dir, "delivered.txt");
    clean.push(() => rmSync(dir, { recursive: true, force: true }));
    const early: string[] = [];
    const fake = await startFakeWhatsApp({ confirmed: ({ id }) => { if (!lines(kept).includes(id)) early.push(id); } });
    clean.push(() => fake.close());
    const messengers = openMessengers(dir);
    createVault(messengers).sessionOf("c1").commit({ write: [{ name: "creds/main", value: Buffer.from(JSON.stringify(fake.pair(), BufferJSON.replacer)) }] });
    messengers.close();

    const ana = fake.person("5511900000002", "90000000000002"), sent: string[] = [];
    if (group) fake.group(GROUP, ["90000000000001@lid", "90000000000002@lid"]);
    const write = (text: string) => group ? ana.writeIn(GROUP, { extendedTextMessage: { text, contextInfo: { mentionedJid: ["90000000000001@lid"] } } }) : ana.write(text);
    for (let round = 0; round < ROUNDS; round += 1) {
      sent.push(await write(`round ${round}`));
      const dying = serverOf(dir, fake, dies, group);
      if (dies === "before-receive") {
        await until(`round ${round} confirmed; ${dying.errors()}`, () => fake.confirmations.some(({ id }) => id === sent.at(-1)));
        await dying.kill();
      } else expect(await dying.over, `round ${round}`).toBe("SIGKILL");
      expect(lines(received).includes(sent.at(-1)!), "it died at the step meant").toBe(dies === "after-receive");
      if (dies === "before-commit" || dies === "after-commit") expect(fake.confirmations.map(({ id }) => id), "WhatsApp was told nothing").not.toContain(sent.at(-1));
      const back = serverOf(dir, fake, null, group);
      await until(`round ${round} received; ${back.errors()}`, () => lines(received).length >= sent.length && lines(delivered).length >= sent.length && fake.waiting.length === 0);
      await back.kill();
    }
    expect(lines(received)).toEqual(sent);
    expect(lines(delivered), "the bot has each once, in order").toEqual(sent.map((_id, round) => `round ${round}`));
    expect(early).toEqual([]);
    expect(fake.confirmations.filter(({ how }) => how === "retry"), "nobody was asked to send again").toEqual([]);
  }, 60_000 + ROUNDS * 30_000);

  it("leaves nothing that names a group not let in, killed with its key in hand", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dmz-crash-"));
    clean.push(() => rmSync(dir, { recursive: true, force: true }));
    const fake = await startFakeWhatsApp({});
    clean.push(() => fake.close());
    let messengers = openMessengers(dir);
    createVault(messengers).sessionOf("c1").commit({ write: [{ name: "creds/main", value: Buffer.from(JSON.stringify(fake.pair(), BufferJSON.replacer)) }] });
    messengers.close();
    const ana = fake.person("5511900000002", "90000000000002");
    fake.group(GROUP, ["90000000000001@lid", "90000000000002@lid"]);
    const sent = await ana.writeIn(GROUP, "oi");
    const dying = serverOf(dir, fake, "before-receive");
    await until(`confirmed; ${dying.errors()}`, () => fake.confirmations.some(({ id }) => id === sent));
    await dying.kill();
    messengers = openMessengers(dir);
    clean.push(() => messengers.close());
    const session = createVault(messengers).sessionOf("c1");
    expect(["sender-key", "message-secret", "journal", "unopened"].flatMap((kind) => session.names(kind))).toEqual([]);
    expect(session.names("session"), "the device that wrote, with no group").toEqual([expect.stringContaining("90000000000002")]);
  }, 90_000);
});

import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BufferJSON, type AuthenticationCreds } from "baileys";
import { afterEach, describe, expect, it, vi } from "vitest";

import { openMessengers } from "../db.ts";
import type { DriverContext } from "../driver.ts";
import { createVault } from "../secrets.ts";
import { startFakeWhatsApp } from "../testing/fake-whatsapp.ts";
import type { TestThread } from "../testing/whatsapp-qr-test.worker.ts";
import { createJournal } from "./whatsapp-qr-journal.ts";
import { createLogger } from "./whatsapp-qr-line.ts";
import { openLink, type Link, type LineSays } from "./whatsapp-qr-link.ts";
import { withJournal } from "./whatsapp-qr-store.ts";

const TEST_THREAD = new URL("../testing/whatsapp-qr-test.worker.ts", import.meta.url);
type Session = DriverContext["session"];
const nothingSent = { keep: () => {}, copy: () => null };
const WAIT = { timeout: 40_000, interval: 10 };

const clean: (() => Promise<unknown> | void)[] = [];
afterEach(async () => { for (const undo of clean.splice(0).reverse()) await undo(); });

async function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "dmz-link-"));
  clean.push(() => rmSync(dir, { recursive: true, force: true }));
  const messengers = openMessengers(dir), vault = createVault(messengers);
  clean.push(() => messengers.close());
  const fake = await startFakeWhatsApp();
  clean.push(() => fake.close());
  const said: Exclude<LineSays, { say: "over" }>[] = [], creds = fake.pair();

  function open(channel: string, { wrap = (session: Session) => session, thread = {} }: { wrap?: (session: Session, link: () => Link) => Session; thread?: Partial<TestThread> } = {}) {
    const received: string[] = [], session = wrap(vault.sessionOf(channel), () => link);
    const journal = createJournal({ session, stuck: () => {}, deliver: async (value) => { received.push(JSON.parse(value.toString()).key.id); } });
    const left = journal.empty();
    const link: Link = openLink({ session, journal, sending: nothingSent, said: (what) => said.push(what), thread: { file: TEST_THREAD, data: { url: fake.url, root: fake.root, ...thread } satisfies TestThread } });
    clean.push(() => link.kill());
    return { link, received, left };
  }
  const seed = (channel: string, value: AuthenticationCreds = creds) => vault.sessionOf(channel).commit({ write: [{ name: "creds/main", value: Buffer.from(JSON.stringify(value, BufferJSON.replacer)) }] });
  seed("c1");
  return { fake, creds, said, open, seed, session: vault.sessionOf("c1"), ana: fake.person("5511900000002", "90000000000002") };
}

/** Does `now` in place of the commit that brings an opened message, or `after` it. */
const onEntry = ({ now, after }: { now?: () => void; after?: () => void }) => (session: Session): Session => ({
  ...session,
  commit(change) {
    const entry = change.write?.some(({ name }) => name.startsWith("journal/"));
    if (entry && now) return now();
    session.commit(change);
    if (entry) after?.();
  },
});

describe("the thread of the WhatsApp connection, with a message on its way to disk", () => {
  it("does nothing a thread that is over asked for", async () => {
    const { session } = await fixture(), commit = vi.fn();
    // It says something and asks for a write, one after the other.
    const file = new URL(`data:text/javascript,${encodeURIComponent('import { parentPort } from "node:worker_threads"; parentPort.postMessage({ say: "connection", is: "open" }); parentPort.postMessage({ id: 1, ask: "commit", write: [], remove: [] }); setInterval(() => {}, 1000);')}`);
    const journal = createJournal({ session, stuck: () => {}, deliver: async () => {} });
    const link: Link = openLink({ session: { ...session, commit }, journal, sending: nothingSent, thread: { file, data: null }, said: () => { void link.kill(); } });
    await link.ended;
    expect(commit).not.toHaveBeenCalled();
  });

  it("keeps the message when the thread dies once the server has it, and takes the repeat for what it is", async () => {
    const { fake, open, ana } = await fixture(), id = await ana.write("hello");
    const first = open("c1", { wrap: (session, link) => onEntry({ after: () => { void link().kill(); } })(session) });
    await first.link.ended;
    expect(fake.confirmations).toEqual([]);
    const second = open("c1");
    await vi.waitFor(() => { expect(fake.waiting).toEqual([]); }, WAIT);
    expect([...first.received, ...second.received]).toContain(id);
    expect(second.received.filter((one) => one === id).length).toBeLessThanOrEqual(1);
  });

  it("ends without a word to WhatsApp when it is not told in time", async () => {
    const { fake, open, ana } = await fixture(), id = await ana.write("hello");
    const first = open("c1", { thread: { wrong: "deaf", answerMs: 1500 } });
    expect(await first.link.ended).toBe("late");
    expect(fake.confirmations).toEqual([]);
    expect(first.received).toEqual([id]);
    const second = open("c1");
    await vi.waitFor(() => { expect(fake.waiting).toEqual([]); }, WAIT);
    expect(second.received).toEqual([]);
  });

  it("ends without a word to WhatsApp, nor to who wrote, when the write fails", async () => {
    const { fake, open, ana } = await fixture(), id = await ana.write("hello");
    const first = open("c1", { wrap: onEntry({ now: () => { throw new Error("disk full"); } }) });
    expect(await first.link.ended).toBe("commit");
    expect(fake.confirmations).toEqual([]);
    expect(first.received).toEqual([]);
    const second = open("c1");
    await vi.waitFor(() => { expect(second.received).toEqual([id]); }, WAIT);
    await vi.waitFor(() => { expect(fake.confirmations.map(({ how }) => how)).toEqual(["inactive"]); }, WAIT);
  });
});

describe("the thread of the WhatsApp connection", () => {
  it("knows no variable of the server, only where its own files wait", async () => {
    const { session } = await fixture(), said = vi.fn();
    const file = new URL(`data:text/javascript,${encodeURIComponent('import { parentPort } from "node:worker_threads"; parentPort.postMessage({ say: "log", level: "warn", code: JSON.stringify([process.env, process.execArgv]) });')}`);
    await openLink({ session, sending: nothingSent, journal: createJournal({ session, stuck: () => {}, deliver: async () => {} }), thread: { file, data: null }, said }).ended;
    expect(said).toHaveBeenCalledOnce();
    expect(JSON.parse(said.mock.calls[0]![0].code)).toEqual([{ TMPDIR: expect.stringMatching(/\/dmzbot-whatsapp-[0-9a-f-]{36}$/) }, []]);
  });

  it("goes no further with a message the library opened where the journal does not see it", async () => {
    const over = vi.fn(), settled = vi.fn(), make = () => ({ decryptMessage: async () => Buffer.from("opened") });
    const repository = withJournal(make as never, async () => null, over)({ creds: {}, keys: {} } as never, createLogger(() => {}), async () => undefined);
    void repository.decryptMessage({ jid: "1@lid", type: "msg", ciphertext: Buffer.alloc(1) }).then(settled, settled);
    await new Promise((done) => { setTimeout(done, 20); });
    expect(over).toHaveBeenCalledExactlyOnceWith("unkept");
    expect(settled).not.toHaveBeenCalled();
  });

  it.each(["throws", "memory"] as const)("falls alone when it %s", async (wrong) => {
    const { fake, open, seed, said, ana } = await fixture(), well = open("c1");
    seed("c2");
    const broken = open("c2", { thread: { wrong } });
    expect(await broken.link.ended).toBe("crashed");
    const id = await ana.write("still here?");
    await vi.waitFor(() => { expect(well.received).toEqual([id]); }, WAIT);
    expect(JSON.stringify(said)).not.toContain("SECRET");
    expect(fake.connected()).toBe(true);
  }, 60_000);

  it("gives messages in order, and says it is open and closed", async () => {
    const { open, said, ana, fake } = await fixture(), one = open("c1");
    await vi.waitFor(() => { expect(said).toContainEqual({ say: "connection", is: "open" }); }, WAIT);
    const ids: string[] = [];
    for (let at = 0; at < 20; at += 1) ids.push(await ana.write(`message ${at}`));
    await vi.waitFor(() => { expect(one.received).toEqual(ids); }, WAIT);
    fake.drop();
    await vi.waitFor(() => { expect(said).toContainEqual({ say: "connection", is: "closed", status: 428 }); }, WAIT);
    await one.link.close();
    expect(await one.link.ended).toBe("closed");
  }, 60_000);

  /** Whether the bytes of a secret are anywhere in what was said, as bytes or written as text, however deep. */
  function carries(value: unknown, secret: Buffer): boolean {
    if (value instanceof Uint8Array) return Buffer.from(value).includes(secret);
    if (typeof value === "string") return ["base64", "hex", "latin1"].some((form) => value.includes(secret.toString(form as BufferEncoding)));
    if (Array.isArray(value) && value.every((one) => typeof one === "number")) return Buffer.from(value).includes(secret);
    return typeof value === "object" && value !== null && Object.values(value).some((one) => carries(one, secret));
  }

  it("would see a key however it travelled", () => {
    const secret = Buffer.from("0123456789abcdef0123456789abcdef");
    const forms = [secret, new Uint8Array(secret), secret.toJSON(), secret.toString("base64"), secret.toString("hex"), `a ${secret.toString("latin1")} b`, Buffer.concat([Buffer.from([1]), secret])];
    for (const form of forms) expect(carries([{ say: "x", value: { deep: [form] } }], secret)).toBe(true);
    expect(carries([{ say: "x", value: Buffer.from("other"), at: 1 }], secret)).toBe(false);
  });

  it("lets no key out", async () => {
    const { fake, open, said, ana, creds } = await fixture(), one = open("c1");
    await vi.waitFor(() => { expect(fake.connected()).toBe(true); }, WAIT);
    // One it cannot open makes the library write about it, with what it holds.
    fake.send({ tag: "message", attrs: { id: "BROKEN", from: ana.lid, type: "text", t: "1800000000" }, content: [{ tag: "enc", attrs: { v: "2", type: "msg" }, content: Buffer.alloc(80, 0x33) }] });
    await vi.waitFor(() => { expect(said.some((what) => what.say === "log" && what.level === "error")).toBe(true); }, WAIT);
    // Said as not opened in its own time, which under load is before the close and otherwise may not be.
    await vi.waitFor(() => { expect(said.some((what) => what.say === "unopened")).toBe(true); }, WAIT);
    await one.link.close();
    expect(one.received).toEqual([]);
    const out = JSON.stringify(said);
    for (const secret of [creds.noiseKey, creds.signedIdentityKey, creds.signedPreKey.keyPair]) expect(carries(said, Buffer.from(secret.private)), out).toBe(false);
    for (const what of said) {
      expect(Object.keys(what).toSorted(), out).toEqual(what.say === "log" ? ["code", "level", "say"] : what.say === "account" ? ["lid", "phone", "say"] : what.say === "unopened" ? ["conversation", "say", "value"] : expect.arrayContaining(["is", "say"]));
      if (what.say !== "unopened") continue;
      expect(["at", "key", "name"]).toEqual(expect.arrayContaining(Object.keys(what.value)));
      expect(["fromMe", "id", "remoteJid", "remoteJidAlt"]).toEqual(expect.arrayContaining(Object.keys(what.value.key)));
    }
  }, 60_000);
});

describe("the log of the WhatsApp library", () => {
  it("passes a level and a code, whatever it is given", () => {
    const said: LineSays[] = [], logger = createLogger((what) => said.push(what)), key = "SECRET-KEY";
    const error = Object.assign(new Error(key), { code: "ECONNRESET", data: key, stack: key });
    for (const one of [logger, logger.child({ key })]) for (const level of ["trace", "debug", "info", "warn", "error"] as const) {
      for (const what of [key, { key }, { err: error }, { error }, error, { err: { code: key } }, { err: { code: `${key} and more` } }, { err: { output: { statusCode: key } } }, null, undefined]) one[level](what, key);
    }
    expect(JSON.stringify(said)).not.toContain(key);
    expect(said).toContainEqual({ say: "log", level: "error", code: "ECONNRESET" });
    expect(["trace", "debug"]).not.toContain(logger.level);
  });
});

describe("the WhatsApp library", () => {
  const server = join(import.meta.dirname, "../.."), files = readdirSync(server, { recursive: true, encoding: "utf8" }).map((file) => file.replaceAll("\\", "/")).filter((file) => /\.(?:ts|mjs)$/.test(file) && !file.endsWith(".test.ts"));
  const read = (file: string) => readFileSync(join(server, file), "utf8");

  it("is loaded by the thread and the fake alone", () => {
    expect(files.filter((file) => /["']baileys(?:\/[^"']*)?["']/.test(read(file))).toSorted()).toEqual(["messengers/drivers/whatsapp-qr-line.ts", "messengers/drivers/whatsapp-qr-media.ts", "messengers/drivers/whatsapp-qr-out.ts", "messengers/drivers/whatsapp-qr-rooms.ts", "messengers/drivers/whatsapp-qr-store.ts", "messengers/testing/fake-whatsapp-files.ts", "messengers/testing/fake-whatsapp.ts"]);
    expect(files.filter((file) => /from "[^"]*whatsapp-qr-(?:line|media|out|rooms|store)\.ts"/.test(read(file).replace(/^import type .*$/gm, ""))).toSorted()).toEqual(["messengers/drivers/whatsapp-qr-line.ts", "messengers/drivers/whatsapp-qr.worker.ts", "messengers/testing/whatsapp-qr-test.worker.ts"]);
  });

  it("has one agent for its three ways out, and no other server in the thread that ships", () => {
    expect(read("messengers/drivers/whatsapp-qr-line.ts")).toContain("agent, fetchAgent: agent, options: { agent }");
    expect(read("messengers/drivers/whatsapp-qr.worker.ts")).toContain("startLine(parentPort!);");
  });
});

// The process killed right before and right after each thing it writes, from a message arriving to its answer leaving, and
// another started over the same files (spec, sections 8 and 9): nothing is lost, and nothing gets a second turn.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { MessengerPermission } from "../../shared/messengers.ts";
import type { MessengerChannel } from "../identity/messengers.ts";
import "../server-line-packs.ts";
import { createBlocks } from "./blocks.ts";
import { openMessengers, type MessengerDb } from "./db.ts";
import type { MessengerDriver } from "./driver.ts";
import { createSimulated } from "./drivers/simulated.ts";
import { createGate } from "./gate.ts";
import { createIntake } from "./intake.ts";
import { createNotices } from "./notices.ts";
import { createOutbox, type Outcome } from "./outbox.ts";
import { createSupervisor } from "./supervisor.ts";
import { testLink } from "./testing/link.ts";
import { PROFILES } from "./testing/profiles.ts";

const MINUTE = 60_000, CHANNEL = "c", BOT = "orders", EVE = "eve", REMINDER = "The truck is late.";
beforeEach(() => { vi.useFakeTimers({ now: 1_800_000_000_000 }); });
afterEach(() => { vi.useRealTimers(); });

class Killed extends Error { override name = "Killed"; }
interface Death { at: number; when: "before" | "after" }

/** The same store, whose process dies at one of its writes: from then on nothing of it reads, writes or sends. */
function mortal(store: MessengerDb, death: Death | null) {
  const life = { dead: false, writes: 0, last: "", reachedOut: new Set<number>() };
  const alive = () => { if (life.dead) throw new Killed(); };
  const writing = <T>(what: string, write: () => T): T => {
    alive();
    const mine = ++life.writes === death?.at;
    if (mine) life.last = what;
    if (mine && death.when === "before") { life.dead = true; throw new Killed(); }
    const done = write();
    if (mine) { life.dead = true; throw new Killed(); }
    return done;
  };
  const db = new Proxy(store.db, {
    get(target, name) {
      if (name === "exec") return (sql: string) => writing(sql, () => target.exec(sql));
      if (name !== "prepare") return Reflect.get(target, name, target) as unknown;
      return (sql: string) => {
        alive();
        const made = target.prepare(sql);
        return {
          get: (...values: never[]) => { alive(); return made.get(...values); }, all: (...values: never[]) => { alive(); return made.all(...values); },
          run: (...values: never[]) => writing(sql, () => made.run(...values)),
        };
      };
    },
  });
  const transaction = <T>(work: () => T): T => writing("COMMIT", () => store.transaction(work));
  return { life, alive, store: { ...store, db, transaction } as MessengerDb };
}

/** What outlives the process: the files, the service on the other side, and what the bot's conversation has. */
function world(can: (typeof PROFILES)[keyof typeof PROFILES]) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-crash-")), driver = createSimulated({ can }), service = driver.service(CHANNEL);
  const heard = new Map<string, string>(), said: { key: string; conversation: string; purpose: "reply" | "to-contact"; text: string }[] = [], outcomes: Outcome[] = [];
  const permissions: MessengerPermission[] = ["reply-direct", "write-contact", "media"];
  const link = testLink({ id: "l1", channel: CHANNEL, to: { bot: BOT }, permissions });
  const channel = { id: CHANNEL, kind: driver.kind, settings: {}, on: true };

  const start = (death: Death | null) => {
    const opened = openMessengers(dir), { store, life, alive } = mortal(opened, death), serving = () => ({ space: "one", can }), blocks = createBlocks(store, () => "org/simulated");
    const gate = createGate({ startWaits: () => null, uses: () => true, store, blocks, service: serving, messengers: { channel: () => channel as unknown as MessengerChannel, linkFor: () => link }, personOf: () => null, accountBefore: () => false });
    const outbox = createOutbox({
      store, gate, service: serving, connectionOf: (id) => supervisor.connectionOf(id), signatureOf: () => null, webOf: () => null, language: () => "en", log: () => {},
      fileOf: () => async function* () { yield Buffer.from("bytes"); },
    });
    outbox.onOutcome((one) => { outcomes.push(one); });
    const notices = createNotices({ enqueue: outbox.enqueue, personIn: () => null, language: () => "en" });
    /** As the host does with a line of the bot's: it goes unless it is already on its way. */
    const brings = () => {
      for (const { key, conversation, purpose, text } of said) {
        if (store.db.prepare("SELECT 1 FROM outbox WHERE message = ?").get(key)) continue;
        // What a bot starts leaves only with its record, kept with it.
        store.transaction(() => {
          const out = outbox.enqueue({ conversation, purpose, bot: BOT, text, from: { thread: "t", message: key }, ...(purpose === "reply" ? { files: [{ ref: "f", kind: "document" as const, name: `${text}.txt`, mime: "text/plain", bytes: 5 }] } : {}) });
          if (purpose === "to-contact") store.db.prepare("INSERT INTO starts (id, channel, link, way, out, fresh, at) VALUES (?, ?, 'l1', 'order', ?, 0, ?)").run(`start-${out}`, CHANNEL, out, Date.now());
        });
      }
    };
    const intake = createIntake({
      store, blocks, service: serving, attends: () => ({ bot: BOT, link: "l1", by: "default", as: "contact" }), brought: () => null, waitsForYes: () => false, askAgain: () => null, ended: async () => { alive(); }, personOf: () => null,
      deliver: async ({ conversation, messages }) => {
        alive();
        reachesOut();
        for (const { key, text } of messages) {
          if (heard.has(key)) continue;
          heard.set(key, text!);
          said.push({ key: `answer-${key}`, conversation, purpose: "reply", text: `Re: ${text}` });
          if (text === "two") said.push({ key: "reminder", conversation, purpose: "to-contact", text: REMINDER });
        }
        brings();
      },
      notice: notices.say, log: () => {},
    });
    /** Something outside the files happens right after this write: dying before it or after it is not the same. */
    const reachesOut = () => { life.reachedOut.add(life.writes); };
    const watched: MessengerDriver = { ...driver, open: async (context) => {
      const connection = await driver.open(context);
      return { ...connection, send: (message) => { reachesOut(); return connection.send(message); } };
    } };
    const supervisor = createSupervisor({
      store, driverOf: () => watched, channels: { channel: () => channel, channels: () => [channel], mayManage: () => true }, receive: intake.receive,
      callAt: () => null, notDelivered: () => {}, mayResend: gate.mayResend, changed: (id) => { outbox.changed(id); }, out: () => {}, over: () => {}, connected: () => {}, accountChanged: () => {}, bannedSessionEnded: () => {},
    });
    try { supervisor.start(); intake.resume(); outbox.resume(); brings(); } catch (error) { if (!(error instanceof Killed)) throw error; }
    return {
      life,
      async stop() {
        intake.close();
        await Promise.all([supervisor.stop().catch(() => {}), outbox.close()]);
        await vi.advanceTimersByTimeAsync(0);
        opened.close();
      },
      rows: (sql: string) => opened.db.prepare(sql).all(),
    };
  };
  return { service, heard, outcomes, start, remove: () => { rmSync(dir, { recursive: true, force: true }); } };
}

const STEPS = ["one", "two", "three", "stop", "voltar", "a sticker", "four"];
/** Someone's day: `death` is of the first process, and what they write meanwhile waits on the other side. */
async function day(can: Parameters<typeof world>[0], death: Death | null) {
  vi.setSystemTime(1_800_000_000_000);
  const made = world(can);
  let run = made.start(death);
  const { life } = run;
  try {
    const goesOn = async (ms: number) => {
      await vi.advanceTimersByTimeAsync(ms);
      if (!run.life.dead) return;
      await run.stop();
      run = made.start(null);
      await vi.advanceTimersByTimeAsync(ms);
    };
    await goesOn(100);
    for (const [n, text] of STEPS.entries()) {
      made.service.write({ is: "message", ...(text === "a sticker" ? { unsupported: "sticker" } : { text }), id: `m${n}`, conversation: { id: EVE, kind: "direct" }, from: { id: EVE } });
      // "two" and "three" come together.
      await goesOn(text === "two" ? 0 : MINUTE);
    }
    await goesOn(10 * MINUTE);
    const waiting = run.rows("SELECT 1 FROM inbox WHERE sealed IS NOT NULL UNION ALL SELECT 1 FROM outbox WHERE sealed IS NOT NULL").length;
    return { life, waiting, heard: [...made.heard.values()], sent: made.service.sent().map(({ text, media }) => media ? `file ${media.name}` : text!), stops: run.rows("SELECT 1 FROM stops").length, outcomes: made.outcomes };
  } finally { await run.stop(); made.remove(); }
}

const kept = ["one", "two", "three", "four"];
const { free, replies } = PROFILES;
/** They differ in whether the same message sent again is known by its id, which is what a death while sending turns on. */
it.each(Object.entries({ free, replies }))("loses nothing and answers nothing twice, whenever the server dies (%s)", async (_name, can) => {
  const usual = await day(can, null);
  expect(usual).toMatchObject({ heard: kept, waiting: 0, stops: 0 });
  expect(new Set(usual.sent).size, "each once").toBe(usual.sent.length);
  expect(usual.sent).toEqual(expect.arrayContaining([REMINDER, ...kept.flatMap((text) => [`Re: ${text}`, `file Re: ${text}.txt`])]));

  const wrong: string[] = [], died = new Set<string>();
  for (let at = 1; ; at += 1) {
    let over = false;
    // After a write nothing outside follows is the same as before the next one.
    for (const when of usual.life.reachedOut.has(at) ? ["before", "after"] as const : ["before"] as const) {
      const { life, waiting, heard, sent, stops, outcomes } = await day(can, { at, when });
      if (!life.dead) { over = true; break; }
      died.add(/(?:INTO|UPDATE|FROM|COMMIT)\s*(\w*)/.exec(life.last)?.[1] || life.last);
      const says = (what: string) => { wrong.push(`${when} write ${at} (${life.last.slice(0, 90)}): ${what}`); };
      if (heard.join() !== kept.join()) says(`the bot was given ${heard.join()}`);
      if (waiting || stops) says(`${waiting} left waiting, ${stops} requests to stop`);
      const firsts = [...new Set(sent)], twice = sent.length - firsts.length, doubted = outcomes.some(({ purpose, why }) => purpose === "to-contact" && why === "in-doubt");
      const missing = usual.sent.filter((text) => !firsts.includes(text) && !(text === REMINDER && doubted));
      if (missing.length) says(`never said: ${missing.join(" | ")}`);
      if (sent.filter((text) => text === REMINDER).length > 1) says("reminded twice");
      if (twice > (can.sameIdOnRetry ? 0 : 1)) says(`${twice} said again`);
      const replies = firsts.filter((text) => /^(?:Re|file)/.test(text)), usually = usual.sent.filter((text) => /^(?:Re|file)/.test(text));
      if (replies.join() !== usually.join()) says(`in the order ${replies.join(" | ")}`);
    }
    if (over) break;
  }
  expect(wrong, wrong.join("\n")).toEqual([]);
  expect(usual.life.reachedOut.size).toBeGreaterThan(10);
  expect([...died]).toEqual(expect.arrayContaining(["COMMIT", "inbox", "outbox", "starts", "stops"]));
}, 600_000);

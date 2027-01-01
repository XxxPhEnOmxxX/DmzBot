// The first promise of a group (spec 2026-12-27-96, section 3): what the bot was not let read never reaches a file. From
// the service to the disk, by the supervisor and the simulated connection.
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createBlocks } from "./blocks.ts";
import { openMessengers } from "./db.ts";
import type { Incoming } from "./driver.ts";
import { createSimulated, type SimulatedNews } from "./drivers/simulated.ts";
import type { Standing } from "./group-intake.ts";
import { createIntake, type Received } from "./intake.ts";
import { createSupervisor } from "./supervisor.ts";
import { numberOf } from "./phone.ts";

const ends: (() => Promise<void> | void)[] = [];
afterEach(async () => { for (const end of ends.splice(0).reverse()) await end(); vi.restoreAllMocks(); });

const GROUP = { id: "group-775533", kind: "group" as const, name: "Night shift" }, EVE = { id: "id-of-eve", name: "Eve Tran", phone: "+5511987654321" };
const active = (mode: "called" | "follows" | "acts"): Standing => ({ is: "active", mode, bots: ["orders"], readsSince: 1 });

async function fixture(standing?: () => Standing | null) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-group-")), store = openMessengers(dir), blocks = createBlocks(store, () => "org/one"), driver = createSimulated();
  const delivered: Received[] = [], notices: string[] = [], logged: string[] = [], handed = vi.fn();
  for (const way of ["log", "warn", "error"] as const) vi.spyOn(console, way).mockImplementation((...said) => { logged.push(said.map(String).join(" ")); });
  const intake = createIntake({
    store, blocks, service: () => ({ space: "one" }), personOf: () => null, attends: () => ({ bot: "orders", link: "l1", by: "default", as: "contact" }), brought: () => null, waitsForYes: () => false, askAgain: () => null, ended: async () => {},
    deliver: async (item) => { delivered.push(item); }, notice: (_conversation, what) => { notices.push(what); }, ...(standing ? { groups: { standing } } : {}),
  });
  const channel = { id: "c", kind: "simulated", settings: {}, on: true };
  const supervisor = createSupervisor({
    store, channels: { channel: () => channel, channels: () => [channel], mayManage: () => true }, driverOf: () => driver,
    receive: async (id, message: Incoming, how) => { await intake.receive(id, message, how); handed(message.id); }, callAt: () => null, notDelivered: () => {}, mayResend: () => false, out: () => {}, over: () => {}, connected: () => {}, accountChanged: () => {}, bannedSessionEnded: () => {},
  });
  ends.push(async () => { intake.close(); await supervisor.stop(); store.close(); rmSync(dir, { recursive: true, force: true }); });
  supervisor.start();
  const service = driver.service("c");
  return {
    dir, store, delivered, notices, logged, handed, intake,
    /** Someone writes in the group. Resolves once the connection was told that it is dealt with. */
    async writes(news: Partial<SimulatedNews> & { is?: string } = {}) {
      const id = service.write({ is: "message", conversation: GROUP, from: EVE, ...news } as SimulatedNews);
      await vi.waitFor(() => expect(handed).toHaveBeenCalledWith(id));
      return id;
    },
    kept: () => store.db.prepare("SELECT number, conversation, sealed FROM inbox ORDER BY number").all().map((row) => JSON.parse(store.open("incoming", `inbox/${row.number}`, row.sealed as Uint8Array)!.toString("utf8")) as Record<string, unknown>),
    /** Every row of every table, but the one that says there is such a group. */
    rows: () => Object.fromEntries(store.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT IN ('meta', 'cursors')").all()
      .map(({ name }) => [String(name), Number(store.db.prepare(`SELECT count(*) AS n FROM "${name}"`).get()!.n)]).filter(([, count]) => count !== 0)),
    /** What is on the disk and in the log, as bytes. */
    bytes: () => [...readdirSync(dir).map((name) => readFileSync(join(dir, name)).toString("latin1")), ...logged].join("\n"),
  };
}
const PLANTED = ["the planted line", "id-of-eve", "Eve Tran", "+5511987654321", "group-775533", "Night shift"];

describe("a group nobody let the bot into", () => {
  it.each<[string, (() => Standing | null) | undefined]>([
    ["that nobody decided on", undefined], ["pending", () => ({ is: "pending" })], ["stopped", () => ({ is: "stopped" })], ["refused", () => ({ is: "refused" })],
    ["the bot is out of", () => ({ is: "out" })], ["whose standing is not known", () => null], ["whose standing cannot be read", () => { throw new Error("the planted line"); }],
  ])("leaves nothing but that it is there: %s", async (_what, standing) => {
    const box = await fixture(standing), text = "the planted line";
    await box.writes({ is: "joined", bot: true });
    for (const more of [{}, { mentioned: true }, { replyTo: "s1" }, { forwarded: true, mentioned: true }, { media: [{ ref: "r", kind: "voice", name: text }] }]) await box.writes({ text, ...more } as object);
    const first = await box.writes({ text });
    await box.writes({ is: "edit", of: first, text } as object);
    await box.writes({ is: "delete", of: first } as object);
    expect(box.rows()).toEqual({ conversations: 1, group_ids: 1 });
    expect(box.store.db.prepare("SELECT kind, contact, pending FROM conversations").all()).toEqual([{ kind: "group", contact: null, pending: 1 }]);
    const row = box.store.db.prepare("SELECT id, sealed FROM conversations").get()!;
    expect(JSON.parse(box.store.open("conversation", String(row.id), row.sealed as Uint8Array)!.toString("utf8"))).toEqual({ id: GROUP.id, name: GROUP.name });
    for (const planted of PLANTED) expect(box.bytes().includes(planted), planted).toBe(false);
    expect([box.delivered, box.notices]).toEqual([[], []]);
  });

  it("has each message once: one that is let go does not come again", async () => {
    const box = await fixture(() => { throw new Error("unreadable"); });
    await box.writes({ text: "one" });
    await box.writes({ text: "two" });
    expect(box.handed).toHaveBeenCalledTimes(2);
    expect(box.logged.filter((line) => line.includes("standing"))).toHaveLength(1);
  });

  it("has no trace of a group it only hears the end of, nor of such news in a direct conversation", async () => {
    const box = await fixture(() => active("acts"));
    for (const conversation of [GROUP, { id: "direct-1", kind: "direct" as const }]) {
      for (const news of [{ is: "left" }, { is: "moved", to: "group-9" }, { is: "group", reads: "all", writes: true }]) await box.writes({ ...news, conversation } as object);
    }
    expect(box.rows()).toEqual({});
  });

  it("leaves nothing when the server dies as it decides", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dmz-group-"));
    ends.push(() => rmSync(dir, { recursive: true, force: true }));
    openMessengers(dir).close();
    const at = (file: string) => JSON.stringify(new URL(file, import.meta.url).href);
    const child = spawn(process.execPath, ["--input-type=module", "-e", `
      const { openMessengers } = await import(${at("./db.ts")}), { createIntake } = await import(${at("./intake.ts")}), { createBlocks } = await import(${at("./blocks.ts")});
      const store = openMessengers(process.argv[1]), intake = createIntake({ store, blocks: createBlocks(store, () => "org/one"), service: () => ({ space: "one" }), personOf: () => null, attends: () => ({ refuse: "strangers" }), brought: () => null,
        waitsForYes: () => false, askAgain: () => null, ended: async () => {}, deliver: async () => {}, notice: () => {}, groups: { standing: () => process.kill(process.pid, "SIGKILL") } });
      await intake.receive("c", { is: "message", id: "m", at: 5, conversation: ${JSON.stringify(GROUP)}, from: ${JSON.stringify(EVE)}, text: "the planted line", forwarded: false, mentioned: true, ownNumber: false });
    `, dir], { stdio: "ignore" });
    expect(await new Promise((resolve) => child.on("exit", (_code, signal) => resolve(signal)))).toBe("SIGKILL");
    const store = openMessengers(dir);
    ends.push(() => store.close());
    for (const table of ["inbox", "contacts", "conversations"]) expect(store.db.prepare(`SELECT count(*) AS n FROM ${table}`).get(), table).toEqual({ n: 0 });
    for (const name of readdirSync(dir)) for (const planted of PLANTED) expect(readFileSync(join(dir, name)).includes(planted), `${planted} in ${name}`).toBe(false);
  }, 30_000);
});

describe("a group the bot is in", () => {
  it("keeps only what calls the bot, where it answers when called", async () => {
    const box = await fixture(() => active("called"));
    await box.writes({ text: "the planted line" });
    await box.writes({ text: "the planted line", forwarded: true, mentioned: true });
    expect(box.rows()).toEqual({ conversations: 1, group_ids: 1 });
    await box.writes({ text: "@bot what time", mentioned: true });
    expect(box.kept()).toMatchObject([{ text: "@bot what time", from: { id: EVE.id, name: EVE.name } }]);
    expect(JSON.stringify(box.kept())).not.toContain(EVE.phone);
  });

  it("knows an answer to what the bot sent there, and not one to what it sent elsewhere", async () => {
    const box = await fixture(() => active("called")), add = (id: string, conversation: string) => box.store.db
      .prepare("INSERT INTO outbox (id, conversation, purpose, state, sent_ref, created_at, due_at) VALUES (?, ?, 'reply', 'sent', ?, 1, 1)").run(id, conversation, box.store.refOf(`message/${conversation}`, id));
    await box.writes({ is: "joined", bot: true });
    const here = String(box.store.db.prepare("SELECT id FROM conversations").get()!.id);
    box.store.db.prepare("INSERT INTO conversations (id, channel, ref, kind, sealed, last_at) VALUES ('v2', 'c', ?, 'group', x'00', 1)").run(box.store.refOf("conversation/c", "another"));
    add("s-here", here);
    add("s-there", "v2");
    await box.writes({ text: "to the other", replyTo: "s-there" });
    await box.writes({ text: "to the bot", replyTo: "s-here" });
    expect(box.kept()).toMatchObject([{ text: "to the bot" }]);
  });

  it.each(["follows", "acts"] as const)("keeps what everyone writes, where it %s", async (mode) => {
    const box = await fixture(() => active(mode));
    await box.writes({ text: "one" });
    await box.writes({ text: "two", media: [{ ref: "secret-ref", kind: "image", name: "wall.jpg" }] } as object);
    expect(box.kept()).toMatchObject([{ text: "one" }, { text: "two", media: [{ kind: "image", name: "wall.jpg" }] }]);
    expect(JSON.stringify(box.kept())).not.toContain("secret-ref");
    expect(box.rows()).toEqual({ conversations: 1, group_ids: 1, inbox: 2 });
    for (const planted of PLANTED.slice(1)) expect(box.bytes().includes(planted), planted).toBe(false);
  });

  it("keeps nothing of who is blocked in the channel, by whoever asked for it", async () => {
    for (const why of ["asked", "admin"] as const) {
      const box = await fixture(() => active("acts"));
      if (why === "admin") box.store.db.prepare("INSERT INTO blocks (channel, ref, why, by, at) VALUES ('c', ?, 'admin', NULL, 1)").run(box.store.refOf("one", EVE.id));
      else box.store.db.prepare("INSERT INTO stops (scope, ref, at) VALUES ('org/one', ?, 1)").run(box.store.refOf("one", EVE.id));
      await box.writes({ text: "the planted line", mentioned: true });
      await box.writes({ text: "from another", from: { id: "someone" } });
      expect(box.kept()).toMatchObject([{ text: "from another" }]);
    }
  });

  it("keeps nothing of who comes by the phone alone, when an admin blocked whoever has it", async () => {
    const box = await fixture(() => active("acts"));
    box.store.db.prepare("INSERT INTO blocks (channel, ref, why, by, at) VALUES ('c', ?, 'admin', NULL, 1)").run(box.store.refOf("phone", numberOf(EVE.phone)));
    await box.writes({ text: "the planted line", mentioned: true, from: { id: "day-1", passing: true, phone: EVE.phone } } as object);
    await box.writes({ text: "from who has it now", from: { id: "someone", phone: EVE.phone } } as object);
    expect(box.kept()).toMatchObject([{ text: "from who has it now" }]);
  });

  it("takes a change of what it kept, and lets go one of what it did not", async () => {
    const box = await fixture(() => active("called")), called = await box.writes({ text: "@bot hi", mentioned: true }), other = await box.writes({ text: "the planted line" });
    await box.writes({ is: "edit", of: other, text: "@bot the planted line" } as object);
    await box.writes({ is: "edit", of: called, text: "@bot hello" } as object);
    expect(box.kept()).toMatchObject([{ text: "@bot hi" }, { is: "edit", of: called, text: "@bot hello" }]);
  });

  it("asks again at each message, so what was just stopped keeps nothing more", async () => {
    let standing = active("acts");
    const box = await fixture(() => standing);
    await box.writes({ text: "one" });
    standing = { is: "stopped" };
    await box.writes({ text: "two", mentioned: true });
    expect(box.kept()).toMatchObject([{ text: "one" }]);
  });

  it("gives nothing of it to the way of a direct conversation, also after a restart, and refuses it when it cannot be stored", async () => {
    const box = await fixture(() => active("acts"));
    await box.writes({ text: "one", mentioned: true });
    box.intake.resume();
    await new Promise((done) => setTimeout(done, 30));
    expect([box.delivered, box.notices, box.kept().length]).toEqual([[], [], 1]);
    box.store.db.exec("ALTER TABLE inbox RENAME TO away");
    await expect(box.intake.receive("c", { is: "message", id: "m9", at: 5, conversation: GROUP, from: EVE, text: "x", forwarded: false, mentioned: true, ownNumber: false })).rejects.toThrow();
    box.store.db.exec("ALTER TABLE away RENAME TO inbox");
  });
});

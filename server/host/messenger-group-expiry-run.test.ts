// What a pass of the term touches and what it leaves (spec 2026-12-27-96, section 3; U1).
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { openMessengers, type MessengerDb } from "../messengers/db.ts";
import { createGroupBlocks } from "../messengers/group-blocks.ts";
import type { Message } from "../store.ts";
import { createWho } from "../messengers/who.ts";
import { openWorkLines, type WorkLines } from "../work-lines/lines.ts";
import { createGroupExpiry, oweUploads, type GroupExpiryDeps } from "./messenger-group-expiry.ts";

const DAY = 24 * 60 * 60_000, START = 100 * DAY;
let dir: string, lines: WorkLines, channels: MessengerDb, clock: number, said: Record<string, Message[]>, running: Set<string>, engines: boolean;
let forgotten: string[], runs: string[], copies: string[], uploads: string[][], resumed: string[], closed: string[];

const call = (who: "linked" | "from outside", text: string, extra = ""): Message => ({
  id: `u-${text}`, at: clock, role: "user", kind: "text", sendId: `messenger-${text}`, text: `Message 1 of 1, 2025-01-01 10:00 UTC, member 1, ${who}:\n[UNTRUSTED GROUP MESSAGE]\n${text}${extra}\n[/UNTRUSTED GROUP MESSAGE]`,
}) as Message;
const session = (bot: string, origin: string, source: string, thread: string, messages: Message[]) => {
  lines.openSession(lines.lineFor({ bot, origin: origin as never, source, ref: channels.refOf("t", thread) }).id, thread);
  said[thread] = messages;
};
const expiry = (change?: (deps: GroupExpiryDeps) => void) => {
  const deps: GroupExpiryDeps = {
    dataDir: dir, lines: { registry: () => lines }, now: () => clock, busy: (_bot, thread) => running.has(thread), queues: channels, threadLanguage: () => "en",
    store: {
      bots: [{ id: "orders", name: "Orders" }] as never, taskByThread: () => undefined, messagesFor: (thread) => said[thread] ?? [],
      cutMessage(thread, next) { said[thread] = said[thread]!.map((one) => (one.id === next.id ? next : one)); },
      setTaskClosedBy(_bot, thread) { closed.push(thread); return null; }, forgetResumeCursors(_bot, thread) { resumed.push(thread); },
    },
    forgetSessions: (going) => { forgotten.push(...going.map(({ threadId }) => threadId)); return engines; },
    forgetCopies: (threads) => { copies.push(...threads); }, forgetRuns: (threads) => { runs.push(...threads); }, removeUploads: async (names) => { uploads.push([...names]); },
  };
  change?.(deps);
  return createGroupExpiry(deps);
};
const textsOf = (thread: string) => said[thread]!.map(({ text }) => text).join("\n");

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-expiry-")); clock = START; lines = openWorkLines(dir, { now: () => clock }); channels = openMessengers(dir);
  said = {}; running = new Set(); engines = true; forgotten = []; runs = []; copies = []; uploads = []; resumed = []; closed = [];
  session("orders", "group", "messenger:office", "group-old", [call("from outside", "segredo", " attachments/a1-foto.png")]);
  session("orders", "group", "messenger:office", "other-group-linked", [call("linked", "meu-pedido", " attachments/a2-meu.png")]);
  // A demand and an event channel have lines of a group too, and only a messenger's has a term.
  session("orders", "group", "demands", "demand", [call("from outside", "demanda")]);
  session("orders", "contact", "messenger:office", "direct", [call("from outside", "direto")]);
});
afterEach(() => { lines.close(); channels.close(); rmSync(dir, { recursive: true, force: true }); });

describe("a pass of the term", () => {
  it("cuts the group past it, and touches no other conversation", async () => {
    clock += 30 * DAY;
    const done = expiry().expire();
    await done.uploads;
    expect(done.sessions).toBe(1);
    expect(textsOf("group-old")).not.toContain("segredo");
    expect(textsOf("other-group-linked")).toContain("meu-pedido");
    expect([textsOf("demand"), textsOf("direct")]).toEqual([expect.stringContaining("demanda"), expect.stringContaining("direto")]);
    expect(forgotten.sort()).toEqual(["group-old", "other-group-linked"]);
    expect(copies.sort()).toEqual(forgotten.sort());
    expect(runs.sort()).toEqual(forgotten.sort());
    expect(uploads).toEqual([["a1-foto.png"]]);
  });

  it("leaves a group's session whole a day before, but ends it, so no call goes on in it", () => {
    clock += 29 * DAY;
    expect(expiry().expire().sessions).toBe(0);
    expect(textsOf("group-old")).toContain("segredo");
    expect(forgotten).toEqual([]);
    expect(lines.sessionOf("group-old")).toMatchObject({ outcome: "done" });
    expect(lines.sessionOf("direct")!.endedAt).toBeNull();
  });

  it("does not touch a conversation while a turn runs in it, and does once it is over", () => {
    clock += 40 * DAY;
    running.add("group-old");
    const pass = expiry();
    pass.expire();
    expect(textsOf("group-old")).toContain("segredo");
    expect(lines.sessionOf("group-old")!.endedAt).toBeNull();
    expect(forgotten).not.toContain("group-old");
    running.clear();
    pass.expire();
    expect(textsOf("group-old")).not.toContain("segredo");
  });

  it("comes back for the engine's files that would not go, and only then forgets their cursor", () => {
    clock += 40 * DAY;
    engines = false;
    const pass = expiry();
    pass.expire();
    expect(resumed).toEqual([]);
    engines = true; forgotten = [];
    pass.expire();
    expect(forgotten).toContain("group-old");
    expect(resumed).toContain("group-old");
    forgotten = [];
    pass.expire();
    expect(forgotten, "nothing left to lose").toEqual([]);
  });

  it("cuts nothing while the record of what ran cannot go, and does at the next pass", () => {
    clock += 40 * DAY;
    let fails = true;
    const pass = expiry((deps) => { deps.forgetRuns = () => { if (fails) throw new Error("runtime.db is busy"); }; });
    expect(pass.expire().sessions).toBe(0);
    expect(textsOf("group-old")).toContain("segredo");
    expect(forgotten).toEqual([]);
    fails = false;
    pass.expire();
    expect(textsOf("group-old")).not.toContain("segredo");
  });

  it("comes back for what was written late in an old session", () => {
    clock += 40 * DAY;
    said["group-old"] = [call("from outside", "antigo")];
    said["group-old"]![0]!.at = START;
    said["group-old"]!.push(call("from outside", "tardio"));
    const pass = expiry();
    pass.expire();
    expect(textsOf("group-old")).toContain("tardio");
    clock += 30 * DAY;
    pass.expire();
    expect(textsOf("group-old")).not.toContain("tardio");
  });

  it("removes at the next start the uploads of a cut that a stop left behind", async () => {
    writeFileSync(join(dir, "group-expiry.json"), JSON.stringify(["a9-antigo.png"]));
    await expiry().expire().uploads;
    expect(uploads).toEqual([["a9-antigo.png"]]);
    expect(existsSync(join(dir, "group-expiry.json"))).toBe(false);
  });

  // A message deleted while the uploads go hands its own over, and must not be lost with the ones being removed.
  it("keeps what was handed over while it removed", async () => {
    writeFileSync(join(dir, "group-expiry.json"), JSON.stringify(["a9-antigo.png"]));
    const pass = expiry((deps) => { deps.removeUploads = async () => { oweUploads(dir, ["late-1.pdf"]); }; }).expire();
    await pass.uploads;
    expect(JSON.parse(readFileSync(join(dir, "group-expiry.json"), "utf8"))).toEqual(["late-1.pdf"]);
  });

  it("writes down the uploads before it cuts, and rewrites the journal after", async () => {
    clock += 40 * DAY;
    const order: string[] = [];
    const done = expiry((deps) => {
      deps.store.cutMessage = () => { order.push(readFileSync(join(dir, "group-expiry.json"), "utf8").includes("a1-foto.png") ? "cut, owed" : "cut"); };
      deps.forgetCopies = () => { order.push("journal"); };
    }).expire();
    await done.uploads;
    expect(order).toEqual(["cut, owed", "journal", "journal"]);
  });

  it("empties what waited from a group for the whole term, and nothing of a direct conversation", () => {
    for (const [id, kind] of [["g", "group"], ["d", "direct"]] as const) {
      channels.db.prepare("INSERT INTO conversations (id, channel, ref, kind, sealed, last_at) VALUES (?, 'office', ?, ?, x'00', 1)").run(id, channels.refOf("c", id), kind);
      channels.db.prepare("INSERT INTO inbox (conversation, ref, at, received_at, sealed) VALUES (?, ?, 1, ?, x'01')").run(id, channels.refOf("m", id), clock);
    }
    channels.db.prepare("INSERT INTO inbox (conversation, ref, at, received_at, sealed) VALUES ('g', ?, 1, ?, x'01')").run(channels.refOf("m", "fresh"), clock + 20 * DAY);
    clock += 30 * DAY;
    expiry().expire();
    expect(channels.db.prepare("SELECT conversation, received_at AS at, sealed IS NULL AS emptied FROM inbox ORDER BY number").all().map((row) => ({ ...row }))).toEqual([
      { conversation: "g", at: START, emptied: 1 }, { conversation: "d", at: START, emptied: 0 }, { conversation: "g", at: START + 20 * DAY, emptied: 0 },
    ]);
  });

  it("lets go of where a message of a group went once it is as old as the term", () => {
    channels.db.prepare("INSERT INTO conversations (id, channel, ref, kind, sealed, last_at) VALUES ('g', 'office', ?, 'group', x'00', 1)").run(channels.refOf("c", "g"));
    const blocks = createGroupBlocks(channels.db);
    blocks.keep("g", "t1", "messenger-a", [{ ref: channels.refOf("m", "old"), position: 1, quoted: false, at: clock }, { ref: channels.refOf("m", "new"), position: 2, quoted: false, at: clock + 20 * DAY }]);
    clock += 30 * DAY;
    expiry().expire();
    expect(channels.db.prepare("SELECT position FROM group_blocks").all().map((row) => Number(row.position))).toEqual([2]);
  });
});

describe("the names of who wrote in a group", () => {
  /** What is kept of each member of the group: their number there, and the name if it is still there. */
  const kept = () => channels.db.prepare("SELECT conversation, ref, label, sealed FROM group_members ORDER BY label").all()
    .map((row) => ({ label: Number(row.label), ...JSON.parse(channels.open("member", `${String(row.conversation)}/${String(row.ref)}`, row.sealed as Uint8Array)!.toString()) as { name?: string; linked?: true } }));
  const wrote = (group: string, id: string, name: string, linked = false) => createWho({ store: channels, spaceOf: () => "one", personOf: () => null }).memberOf(group, { id, name }, clock, linked);
  const groupAt = (id: string) => createWho({ store: channels, spaceOf: () => "one", personOf: () => null }).conversationOf("c", { is: "message", id: "m", at: clock, conversation: { id, kind: "group" }, from: { id: "x" }, text: "x" } as never);

  it("go once they are silent for the whole term, and only of who is from outside", async () => {
    const group = groupAt("g1");
    wrote(group, "1", "Silentino");
    wrote(group, "2", "Vinculada", true);
    clock += 29 * DAY;
    wrote(group, "3", "Recente");
    await expiry().expire().uploads;
    expect(kept().map(({ name }) => name)).toEqual(["Silentino", "Vinculada", "Recente"]);
    clock += DAY;
    await expiry().expire().uploads;
    expect(kept()).toEqual([{ label: 1 }, { label: 2, name: "Vinculada", linked: true }, { label: 3, name: "Recente" }]);
  });

  it("come back, under the same number, with who writes again", async () => {
    const group = groupAt("g1");
    wrote(group, "1", "Silentino");
    clock += 30 * DAY;
    await expiry().expire().uploads;
    expect(wrote(group, "1", "Silentino").label).toBe(1);
    expect(kept()).toEqual([{ label: 1, name: "Silentino" }]);
  });
});

describe("a pass of the term over the work of the triggers of groups (2026-12-27-99)", () => {
  let steps: string[], fails: boolean;
  const trigger = (thread: string) => lines.startSession({ bot: "orders", origin: "group", source: "messenger-trigger:one", ref: channels.refOf("trigger-line", "sales") }, thread).id;
  const found = (line: string) => () => [{ bot: "orders", line, sessions: lines.sessionsOf(line) }];
  const pass = (line: string) => expiry((deps) => {
    // The same pass cuts the file's group sessions, which are another matter.
    const mine = (what: string) => (threads: readonly string[]) => { if (threads.every((thread) => thread.startsWith("t-"))) steps.push(`${what} ${threads.join()}`); };
    deps.forgetRuns = mine("runs");
    deps.forgetCopies = mine("copies");
    deps.triggers = {
      lines: found(line),
      erase: async (going) => { if (fails) throw new Error("still working"); steps.push(`erase ${going.flatMap(({ sessions }) => sessions.map(({ thread }) => thread)).join()}`); },
      forgetLearned: async (gone) => { steps.push(gone === line ? "learned" : `learned ${gone}`); },
      dropMarks: () => {},
    };
  });
  beforeEach(() => { steps = []; fails = false; said = {}; });

  it("deletes the conversations past it, with what the line learned, and leaves the younger ones", async () => {
    const line = trigger("t-old");
    clock += DAY;
    trigger("t-new");
    clock += 29 * DAY - 1;
    await pass(line).expire().uploads;
    expect(steps).toEqual([]);
    clock += 1;
    await pass(line).expire().uploads;
    expect(steps).toEqual(["runs t-old", "learned", "erase t-old", "copies t-old", "learned"]);
  });

  it("asks again at the next pass for what could not go", async () => {
    const line = trigger("t-old");
    clock += 30 * DAY;
    fails = true;
    await pass(line).expire().uploads;
    expect(steps).toEqual(["runs t-old", "learned"]);
    fails = false; steps = [];
    await pass(line).expire().uploads;
    expect(steps).toContain("erase t-old");
  });

  it("drops what a trigger of a group still waits with past the term, and nothing of a channel that fell", () => {
    channels.db.prepare("INSERT INTO conversations (id, channel, ref, kind, sealed, last_at) VALUES ('sales', 'office', ?, 'group', x'00', 1)").run(channels.refOf("c", "sales"));
    const insert = channels.db.prepare("INSERT INTO trigger_events (trigger, place, ref, at, received_at, sealed, batch) VALUES ('one', ?, ?, ?, ?, x'00', 'mt_1')");
    insert.run("sales", "a".repeat(43), clock, clock);
    insert.run("office", "b".repeat(43), clock, clock);
    clock += 30 * DAY;
    expiry().expire();
    expect(channels.db.prepare("SELECT place, sealed IS NULL AS gone, batch FROM trigger_events ORDER BY place").all().map((row) => ({ ...row }))).toEqual([{ place: "office", gone: 0, batch: "mt_1" }, { place: "sales", gone: 1, batch: null }]);
  });
});

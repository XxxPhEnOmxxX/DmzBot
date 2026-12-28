// The end of asking, on a real server with the fake engine (2026-12-27-81, P8): what nobody answers goes up to the group's
// resource bot, whose person's words bring the first bot back; and a question asked again leaves by the messenger, but
// never to who asked there to be left alone.
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";

import type { Demand, NewDemand } from "../shared/demands.ts";
import { openDemands } from "./demands/store.ts";
import { createMessengers } from "./identity/messengers.ts";
import { createOrg } from "./identity/org.ts";
import { reachOf } from "./messengers/blocks.ts";
import { openMessengers } from "./messengers/db.ts";
import { readSeal } from "./messengers/seal.ts";
import { sealSender } from "./messengers/sender.ts";
import { openRuntimeStore } from "./runtime/store.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { hostTimeout } from "./testing/host-timeout.ts";
import { type IdentityServer, startIdentityServer } from "./testing/identity-server.ts";

const DAY = 24 * 60 * 60_000, features = { singleLine: true };
const until = <T>(look: () => T | Promise<T>) => expect.poll(look, { timeout: 60_000 });

/** Reads what the server wrote, and writes into its folder what only days would bring. */
function inside({ dumpPath }: IdentityServer) {
  const data = join(dumpPath, "..");
  const demands = () => {
    const db = new DatabaseSync(join(data, "runtime.db"), { readOnly: true });
    try { return (db.prepare("SELECT json, (SELECT thread_id FROM demand_runs WHERE demand_id = demands.id ORDER BY at DESC LIMIT 1) AS thread FROM demands ORDER BY created_at, rowid").all() as { json: string; thread: string }[]).map(({ json, thread }) => ({ ...JSON.parse(json) as Demand, thread })); } finally { db.close(); }
  };
  /** While the server is off: a demand like that one, whose person was asked `asked` times, the last one ten days ago. */
  const owe = ({ thread, ...like }: Demand & { thread: string }, asked: number, more: Partial<NewDemand> = {}): string => {
    const runtime = openRuntimeStore(join(data, "runtime.db")), at = Date.now() - 10 * DAY;
    try {
      const store = openDemands(runtime), { id: _id, version: _version, createdAt: _created, updatedAt: _updated, closedAt: _closed, ...base } = like;
      const made = store.insert({ ...base, title: "Order shirts", status: "waiting", owes: "person", reason: "question", asked, askedAt: at, nextCheckAt: at, evidence: "", ...more }, { kind: "opened", at, by: { kind: "server" } });
      store.addRun(made.id, `opened-${made.id}`, thread);
      return made.id;
    } finally { runtime.close(); }
  };
  /** So that the hour this runs at changes nothing. */
  const noQuiet = (...people: string[]) => { for (const person of people) { mkdirSync(join(data, "people", person), { recursive: true }); writeFileSync(join(data, "people", person, "preferences.json"), "{\"quiet\":\"off\"}\n"); } };
  return { demands, owe, noQuiet };
}

it.each([["", false], [", and with what that bot read from outside: what the first one does next waits for a yes", true]] as const)("goes up to the resource bot when nobody answers, and comes back with the words of its person%s", async (_name, outside) => {
  const folder = mkdtempSync(join(tmpdir(), "dmz-demands-up-")), replies = join(folder, "replies.json"), calls = join(folder, "calls.json");
  writeFileSync(replies, JSON.stringify({ "HELLO": "Hi.", "could not go on": "WHAT-SHOULD-KIWI-DO", "brought back": "GOING-ON", "the menu": "Soup.", "the old price": "Told." }));
  const server = await startIdentityServer({ FAKE_CLAUDE_MARKER_REPLIES: replies, FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_TOOL_CALLS_FILE: calls }, { features });
  const files = inside(server);
  try {
    const owner = server.ownerCookie(), gina = server.cookieFor(["bots.create"]);
    const ok = async (who: string, method: string, path: string, body?: unknown) => { const answer = await server.answer(method, path, who, {}, body); expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300); return answer.body as any; };
    const said = async (who: string, thread: string) => JSON.stringify(await ok(who, "GET", `/api/threads/${thread}/messages?limit=50`));
    const [kiwi, helper] = [(await ok(owner, "POST", "/api/bots", { name: "Kiwi", visibility: "everyone" })).bot, (await ok(owner, "POST", "/api/bots", { name: "Helper", visibility: "everyone" })).bot];
    await ok(owner, "PATCH", `/api/bots/${kiwi.id}`, { approvalMode: "full" });
    const unit = (await ok(owner, "POST", "/api/org/units", { name: "Sales" })).unit.id as string;
    const ginaId = server.database((db) => String(db.prepare("SELECT id FROM people WHERE email = 'person1@example.test'").get()!.id));
    await ok(owner, "PUT", `/api/org/units/${unit}/people/${ginaId}`, { role: "responsible" });
    for (const { id } of [kiwi, helper]) await ok(owner, "PUT", `/api/bots/${id}/unit`, { unitId: unit });
    await ok(owner, "POST", `/api/bots/${kiwi.id}/messages`, { text: "HELLO", threadId: kiwi.threadId, sendId: randomUUID() });
    await until(() => files.demands().map(({ status }) => status)).toEqual(["done"]);

    let original = "";
    const [first] = files.demands();
    await server.restart(() => {
      server.database((db) => {
        db.prepare("INSERT INTO org_unit_work (unit_id, resource_bot_id, resource_person_id, pick, types) VALUES (?, ?, ?, 'load', '[]')").run(unit, helper.id, ginaId);
      });
      original = files.owe(first!, 3, { label: "Order" });
      files.noQuiet(first!.person!);
    });
    const one = (id: string) => files.demands().find((demand) => demand.id === id)!, child = () => files.demands().find(({ raised }) => raised);
    await until(() => one(original)).toMatchObject({ status: "stalled", reason: "no-answer" });
    await until(child).toMatchObject({ owner: helper.id, title: "Kiwi needs help: nobody answered it (Order)", raised: { bot: kiwi.id, cause: "no-answer", count: 1 }, need: "" });
    expect(await said(owner, first!.thread), "nobody is asked a fourth time").not.toContain("WHAT-SHOULD");
    // Gina's own quiet hours may hold it: the restart takes them away.
    const raised = child()!;
    await server.restart((dir) => {
      files.noQuiet(raised.person!);
      const db = new DatabaseSync(join(dir, "runtime.db"));
      try { const now = Date.now(), held = one(raised.id); if (held.nextCheckAt !== null && held.nextCheckAt > now && held.asked === 0) db.prepare("UPDATE demands SET next_check_at = ?, json = json_set(json, '$.nextCheckAt', ?) WHERE id = ?").run(now, now, raised.id); } finally { db.close(); }
    });
    await until(() => one(raised.id)).toMatchObject({ status: "waiting", owes: "person", asked: 1 });
    const thread = one(raised.id).thread;
    expect(await said(gina, thread)).toContain("WHAT-SHOULD-KIWI-DO");
    expect((await server.answer("GET", `/api/threads/${thread}/messages`, server.cookieFor([]))).status, "it is hers alone").toBeGreaterThanOrEqual(400);

    await ok(gina, "POST", `/api/bots/${helper.id}/messages`, { text: "What is on the menu today?", threadId: thread, sendId: randomUUID() });
    await until(() => files.demands().find(({ title }) => title === "What is on the menu today?")).toMatchObject({ status: "done", owner: helper.id });
    expect([one(raised.id), one(original)], "she wrote of something else").toMatchObject([{ status: "waiting", owes: "person", asked: 1 }, { status: "stalled" }]);
    writeFileSync(calls, JSON.stringify({
      // First: that turn has her words in it too.
      "brought back": [{ server: "agents", name: "memory_log", input: { text: "The old price holds." } }],
      "Use the old price": [...(outside ? [{ server: "data", name: "data_sql", input: { sql: "SELECT 1 AS one" } }] : []), { server: "agents", name: "demands", input: { action: "same", id: raised.id } }],
    }));
    await ok(gina, "POST", `/api/bots/${helper.id}/messages`, { text: "Use the old price", threadId: thread, sendId: randomUUID() });
    await until(() => said(owner, first!.thread)).toContain("GOING-ON");
    const kept = readdirSync(join(server.dumpPath, ".."), { recursive: true, encoding: "utf8" }).filter((path) => path.endsWith(".md") && path.includes(kiwi.id)).some((path) => readFileSync(join(server.dumpPath, "..", path), "utf8").includes("The old price holds."));
    const asked = (await said(owner, first!.thread)).includes("Waiting for a yes: memory_log");
    expect([asked, kept], "what the bot brought back does as much as it read").toEqual([outside, !outside]);
    if (outside) await until(() => one(original)).toMatchObject({ status: "authorization", owes: "person" });
    if (outside) return;
    await until(() => [one(raised.id).status, one(original).status]).toEqual(["done", "done"]);
    expect(files.demands().filter((demand) => demand.raised)).toHaveLength(1);
  } finally { await server.stop(); await removeTempDir(folder); }
}, hostTimeout(300_000));

it("asks again by the messenger the person wrote by, but not one who asked there to be left alone", async () => {
  const folder = mkdtempSync(join(tmpdir(), "dmz-demands-asks-")), at = (name: string) => join(folder, name);
  writeFileSync(at("replies.json"), JSON.stringify({ "good morning": "Morning.", "ask again": "ANY-NEWS" }));
  const server = await startIdentityServer({
    NODE_OPTIONS: `--import=${new URL("./testing/simulated-messenger-hooks.mjs", import.meta.url).href}`, DMZ_TEST_SIMULATED_MESSENGER: folder,
    FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_MARKER_REPLIES: at("replies.json"),
  }, { features });
  const files = inside(server), PHONES = ["ana-phone", "rui-phone"];
  try {
    server.ownerCookie();
    const people = PHONES.map(() => server.cookieFor(["bots.create", "connectors.manage", "bots.manage", "bots.trust"]));
    const bots = await Promise.all(people.map(async (who) => ((await server.answer("GET", "/api/bots", who)).body.bots as { id: string; threadId: string; defaultBot?: object }[]).find((one) => one.defaultBot)!));
    let channel = "";
    await server.restart((dir) => server.database((db) => {
      const idOf = (n: number) => String(db.prepare("SELECT id FROM people WHERE email = ?").get(`person${n}@example.test`)!.id), seal = readSeal(dir)!, messengers = createMessengers(db, createOrg(db).read);
      messengers.judgeWith({ bot: () => null, ownBotOf: (person) => bots[person === idOf(1) ? 0 : 1]!.id, gaps: () => ({}) });
      const made = messengers.add(idOf(1), { kind: "simulated", name: "Office", place: { at: "company" }, default: { own: true } });
      channel = messengers.change(idOf(1), made.id, made.revision, { on: true }).id;
      PHONES.forEach((phone, n) => {
        const row = randomUUID(), person = idOf(n + 1);
        db.prepare("INSERT INTO messenger_people (id, space, ref, person_id, sealed, how, created_by, created_at) VALUES (?, ?, ?, ?, ?, 'hand', ?, ?)")
          .run(row, "simulated", seal.refOf("simulated", phone), person, sealSender(seal, "person", row, { id: phone }), idOf(1), Date.now());
      });
    }));
    const out = (to: string): string[] => (existsSync(at("out.jsonl")) ? readFileSync(at("out.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as { conversation: string; text: string }) : [])
      .filter(({ conversation }) => conversation === to).map(({ text }) => text);
    for (const phone of PHONES) appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel, news: { is: "message", id: randomUUID(), at: Date.now(), conversation: { id: phone, kind: "direct" }, from: { id: phone, name: phone }, text: "good morning" } })}\n`);
    for (const phone of PHONES) await until(() => out(phone)).toEqual(["Morning."]);
    await until(() => files.demands().map(({ status }) => status)).toEqual(["done", "done"]);

    const like = files.demands();
    await server.restart((dir) => {
      const messengers = openMessengers(dir);
      try { messengers.db.prepare("INSERT INTO stops (scope, ref, at) VALUES (?, ?, ?)").run(reachOf({ kind: "simulated", owner: null }), readSeal(dir)!.refOf("simulated", "rui-phone"), Date.now()); } finally { messengers.close(); }
      files.noQuiet(...like.map(({ person }) => person!));
      for (const one of like) files.owe(one, 1);
    });
    for (const [n, bot] of bots.entries()) await until(async () => JSON.stringify((await server.answer("GET", `/api/threads/${bot.threadId}/messages?limit=50`, people[n]!)).body)).toContain("ANY-NEWS");
    await until(() => files.demands().filter(({ asked }) => asked === 2)).toHaveLength(2);
    for (const { version } of files.demands().filter(({ asked }) => asked === 2)) expect(version, "opened, woken, asked").toBe(3);
    await until(() => out("ana-phone")).toEqual(["Morning.", "ANY-NEWS"]);
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    expect(out("rui-phone"), "on the web alone").toEqual(["Morning."]);
  } finally { await server.stop(); await removeTempDir(folder); }
}, hostTimeout(300_000));

it("asks a person once: what they left unanswered does not go up to them again by the resource bot, and another's does", async () => {
  const folder = mkdtempSync(join(tmpdir(), "dmz-demands-once-")), replies = join(folder, "replies.json");
  writeFileSync(replies, JSON.stringify({ "HELLO": "Hi.", "could not go on": "WHAT-SHOULD-KIWI-DO" }));
  const server = await startIdentityServer({ FAKE_CLAUDE_MARKER_REPLIES: replies, FAKE_CLAUDE_MARKERS_LATEST: "1" }, { features });
  const files = inside(server);
  try {
    const owner = server.ownerCookie(), gina = server.cookieFor(["bots.create"]), rui = server.cookieFor([]);
    const ok = async (who: string, method: string, path: string, body?: unknown) => { const answer = await server.answer(method, path, who, {}, body); expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300); return answer.body as any; };
    const [kiwi, helper] = [(await ok(owner, "POST", "/api/bots", { name: "Kiwi", visibility: "everyone" })).bot, (await ok(owner, "POST", "/api/bots", { name: "Helper", visibility: "everyone" })).bot];
    const unit = (await ok(owner, "POST", "/api/org/units", { name: "Sales" })).unit.id as string;
    const ginaId = server.database((db) => String(db.prepare("SELECT id FROM people WHERE email = 'person1@example.test'").get()!.id));
    await ok(owner, "PUT", `/api/org/units/${unit}/people/${ginaId}`, { role: "responsible" });
    for (const { id } of [kiwi, helper]) await ok(owner, "PUT", `/api/bots/${id}/unit`, { unitId: unit });
    for (const who of [gina, rui]) {
      const { threadId } = (await ok(who, "POST", `/api/bots/${kiwi.id}/tasks`, { title: "Mine" })).task;
      await ok(who, "POST", `/api/bots/${kiwi.id}/messages`, { text: "HELLO", threadId, sendId: randomUUID() });
    }
    await until(() => files.demands().map(({ status }) => status)).toEqual(["done", "done"]);

    const [hers, his] = files.demands();
    expect(hers!.person).not.toBe(his!.person);
    let first = "", second = "";
    await server.restart(() => {
      server.database((db) => { db.prepare("INSERT INTO org_unit_work (unit_id, resource_bot_id, resource_person_id, pick, types) VALUES (?, ?, ?, 'load', '[]')").run(unit, helper.id, ginaId); });
      files.noQuiet(hers!.person!, his!.person!);
      first = files.owe(hers!, 3, { label: "Hers" });
      second = files.owe(his!, 3, { label: "His" });
    });
    const one = (id: string) => files.demands().find((demand) => demand.id === id)!, raised = () => files.demands().filter((demand) => demand.raised);
    await until(() => [one(first), one(second)]).toMatchObject([{ status: "stalled", reason: "no-answer" }, { status: "stalled", reason: "no-answer" }]);
    // Rui's goes up to Gina, so the way up works; and it is the only thing she is asked by that bot.
    await until(() => raised().map(({ title, status, person, asked }) => ({ title, status, person, asked })))
      .toEqual([{ title: "Kiwi needs help: nobody answered it (His)", status: "waiting", person: hers!.person, asked: 1 }]);
    const said = async (thread: string) => ((await ok(gina, "GET", `/api/threads/${thread}/messages?limit=50`)).messages as { role: string; kind: string; text?: string }[]).filter(({ role, kind }) => role === "bot" && kind === "text").map(({ text }) => text);
    expect(await said(raised()[0]!.thread)).toEqual(["WHAT-SHOULD-KIWI-DO"]);
    expect(await said(hers!.thread), "nor a fourth time by the first").toEqual(["Hi."]);
  } finally { await server.stop(); await removeTempDir(folder); }
}, hostTimeout(300_000));

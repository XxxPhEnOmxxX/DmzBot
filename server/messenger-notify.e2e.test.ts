// A bot tells its person something nobody asked for just then, by the channel they prefer beside the web (spec
// 2026-12-27-97, section 8), on a real server with a fake engine and the simulated service.
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import type { StartRule } from "../shared/messengers.ts";
import { createMessengers } from "./identity/messengers.ts";
import { createOrg } from "./identity/org.ts";
import { readSeal } from "./messengers/seal.ts";
import { sealSender } from "./messengers/sender.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { demandFiles } from "./testing/demand-files.ts";
import { hostTimeout } from "./testing/host-timeout.ts";
import { startIdentityServer } from "./testing/identity-server.ts";

const until = <T>(look: () => T | Promise<T>) => expect.poll(look, { timeout: 60_000 });
const PHONES = ["ana-phone", "rui-phone"];

it("tells what a routine found and what the bot itself owes to who prefers a messenger there, and to who does not, on the web alone", async () => {
  const folder = mkdtempSync(join(tmpdir(), "dmz-notify-")), at = (name: string) => join(folder, name);
  writeFileSync(at("replies.json"), JSON.stringify({ "good morning": "Morning.", "from the desk": "Seen.", "ask again": "ANY-NEWS", "check the stock": "STOCK-IS-LOW" }));
  const server = await startIdentityServer({
    NODE_OPTIONS: `--import=${new URL("./testing/simulated-messenger-hooks.mjs", import.meta.url).href}`, DMZ_TEST_SIMULATED_MESSENGER: folder,
    FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_MARKER_REPLIES: at("replies.json"),
  }, { features: { singleLine: true } });
  const files = demandFiles(server);
  try {
    server.ownerCookie();
    const people = PHONES.map(() => server.cookieFor(["bots.create", "connectors.manage", "bots.manage", "bots.trust", "routines.create"]));
    const ok = async (who: string, method: string, path: string, body?: unknown) => {
      const answer = await server.answer(method, path, who, {}, body) as { status: number; body: any };
      expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
      return answer.body;
    };
    const bots = await Promise.all(people.map(async (who) => ((await ok(who, "GET", "/api/bots")).bots as { id: string; threadId: string; defaultBot?: object }[]).find((one) => one.defaultBot)!));
    const seen = async (n: number) => JSON.stringify(await ok(people[n]!, "GET", `/api/threads/${bots[n]!.threadId}/messages?limit=100`));
    let channel = "";
    const channels = (use: (messengers: ReturnType<typeof createMessengers>, idOf: (n: number) => string, db: Parameters<typeof createMessengers>[0]) => void) => server.database((db) => {
      const idOf = (n: number) => String(db.prepare("SELECT id FROM people WHERE email = ?").get(`person${n + 1}@example.test`)!.id), messengers = createMessengers(db, createOrg(db).read);
      messengers.judgeWith({ bot: () => null, ownBotOf: (person) => bots[person === idOf(0) ? 0 : 1]!.id, gaps: () => ({}) });
      use(messengers, idOf, db);
    });
    const rule = (start: StartRule) => { channels((messengers, idOf) => { messengers.changeLink(idOf(0), channel, messengers.channel(channel)!.revision, messengers.linksOf(channel)[0]!.id, { permissions: ["reply-direct", "start-user"], start }); }); };
    await server.restart((dir) => {
      channels((messengers, idOf, db) => {
        const seal = readSeal(dir)!, made = messengers.add(idOf(0), { kind: "simulated", name: "Office", place: { at: "company" }, default: { own: true } });
        channel = messengers.change(idOf(0), made.id, made.revision, { on: true }).id;
        PHONES.forEach((phone, n) => {
          const row = randomUUID();
          db.prepare("INSERT INTO messenger_people (id, space, ref, person_id, sealed, how, created_by, created_at) VALUES (?, ?, ?, ?, ?, 'hand', ?, ?)")
            .run(row, "simulated", seal.refOf("simulated", phone), idOf(n), sealSender(seal, "person", row, { id: phone }), idOf(0), Date.now());
        });
      });
      rule({ ways: ["order", "automation", "own"], orders: "users", perDay: 20 });
    });
    const out = (to: string): string[] => (existsSync(at("out.jsonl")) ? readFileSync(at("out.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as { conversation: string; text: string }) : [])
      .filter(({ conversation }) => conversation === to).map(({ text }) => text);
    for (const phone of PHONES) appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel, news: { is: "message", id: randomUUID(), at: Date.now(), conversation: { id: phone, kind: "direct" }, from: { id: phone, name: phone }, text: "good morning" } })}\n`);
    for (const phone of PHONES) await until(() => out(phone)).toEqual(["Morning."]);
    // The last thing each said was on the web, so nothing after it is an answer to the phone.
    for (const [n, bot] of bots.entries()) await ok(people[n]!, "POST", `/api/bots/${bot.id}/messages`, { text: "from the desk", threadId: bot.threadId, sendId: randomUUID() });
    for (const n of [0, 1]) await until(() => seen(n)).toContain("Seen.");
    await until(() => files.demands().every(({ status }) => status === "done")).toBe(true);

    const like = PHONES.map((_, n) => files.demands().findLast(({ owner }) => owner === bots[n]!.id)!);
    await server.restart((dir) => {
      like.forEach(({ person }, n) => {
        mkdirSync(join(dir, "people", person!), { recursive: true });
        writeFileSync(join(dir, "people", person!, "preferences.json"), JSON.stringify({ quiet: "off", ...(n === 0 ? { channel: "simulated" } : {}) }));
      });
      for (const one of like) files.owe(one, 1);
    });
    for (const n of [0, 1]) await until(() => seen(n)).toContain("ANY-NEWS");
    await until(() => out("ana-phone")).toEqual(["Morning.", "ANY-NEWS"]);

    const report = async (n: number) => {
      const { routine } = await ok(people[n]!, "POST", "/api/routines", { name: "Stock", prompt: "check the stock", botId: bots[n]!.id, enabled: true, schedule: { type: "interval", everyMinutes: 1440, anchorAt: Date.now() + 86_400_000 } });
      await ok(people[n]!, "POST", `/api/routines/${routine.id}/run`, {});
      await until(() => seen(n)).toContain("STOCK-IS-LOW");
      return routine.id as string;
    };
    const routine = await report(0);
    await report(1);
    await until(() => out("ana-phone")).toEqual(["Morning.", "ANY-NEWS", "STOCK-IS-LOW"]);
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    expect(out("rui-phone"), "on the web alone").toEqual(["Morning."]);
    const told = server.database((db) => db.prepare("SELECT details FROM audit WHERE event = 'agents.messenger-started' ORDER BY seq").all().map(({ details }) => JSON.parse(String(details)) as { way: string }));
    expect(told.map(({ way }) => way)).toEqual(["own", "automation"]);

    const { starts } = await ok(people[0]!, "GET", `/api/messengers/${channel}/starts`);
    expect(starts).toMatchObject([{ way: "automation", to: "user", state: "sent", by: null, fresh: false }, { way: "own", to: "user", state: "sent" }]);
    expect(JSON.stringify(starts)).not.toMatch(/phone|STOCK|ANY-NEWS/);

    // The rule of the channel no longer takes automations: it stays on the web, which says why, once.
    await server.restart(() => { rule({ ways: ["order", "own"], orders: "users", perDay: 20 }); });
    for (let n = 0; n < 2; n += 1) {
      await ok(people[0]!, "POST", `/api/routines/${routine}/run`, {});
      await until(async () => (await seen(0)).split('"text":"STOCK-IS-LOW"').length - 1).toBe(2 + n);
    }
    await until(async () => ((await ok(people[0]!, "GET", "/api/inbox")).rows as { text: string }[]).filter(({ text }) => text.includes("does not let")).length).toBe(1);
    expect(out("ana-phone")).toHaveLength(3);
  } finally { await server.stop(); await removeTempDir(folder); }
}, hostTimeout(300_000));

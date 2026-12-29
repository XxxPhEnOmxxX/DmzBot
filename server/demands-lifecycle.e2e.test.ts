// The demands of a real server on the fake engine (2026-12-27-81, P3): with the single line off nothing of them is
// written; on, a conversation, a card, a hand-off and a team goal each open theirs and close it.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";

import type { Demand } from "../shared/demands.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";
import { hostTimeout } from "./testing/host-timeout.ts";
import { launchRestartableServer } from "./testing/restartable-server.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

it("follow the work of the server from its first message to its end", async () => {
  const from = Date.now(), server = await launchRestartableServer({ scripted: true });
  console.info(JSON.stringify({ serverReadyMs: Date.now() - from }));
  const api = async (path: string, body?: unknown, method = body === undefined ? "GET" : "POST"): Promise<any> => {
    const response = await fixtureFetch(server.url + path, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, server.auth!);
    const parsed = await response.json() as any;
    expect(response.status, `${method} ${path}: ${JSON.stringify(parsed)}`).toBeLessThan(300);
    return parsed;
  };
  const read = <T>(file: string, query: string): T[] => {
    const db = new DatabaseSync(join(server.dataDir, file), { readOnly: true });
    try { return db.prepare(query).all() as T[]; } finally { db.close(); }
  };
  const demands = () => read<{ json: string }>("runtime.db", "SELECT json FROM demands ORDER BY created_at, rowid").map(({ json }) => JSON.parse(json) as Demand);
  const settled = (thread: string, bot: string) => expect.poll(async () => (await api("/api/bots?messages=0")).bots.find((one: any) => one.id === bot).tasks.find((one: any) => one.threadId === thread)?.busy, { timeout: 30_000 }).toBe(false);
  const say = (bot: any, text: string) => api(`/api/bots/${bot.id}/messages`, { text, threadId: bot.threadId, sendId: crypto.randomUUID() });
  try {
    const kiwi = (await api("/api/bots", withOnly({ name: "Kiwi" }, "teamwork", "credentials"))).bot, mango = (await api("/api/bots", withOnly({ name: "Mango" }, "teamwork"))).bot;
    writeFileSync(server.planPath, JSON.stringify({
      [kiwi.id]: { script: [
        { key: "ask", match: ["READ-MAIL"], steps: [{ tool: "request_credential", arguments: { label: "Mailbox password", reason: "To read the mail.", delivery: "ref" } }], reply: "Waiting." },
        { key: "back", match: ["HOTEL-FOUND"], reply: "Booked." },
        { key: "hand", match: ["PLAN-TRIP"], steps: [{ tool: "coordinate_bots", arguments: { bot_ids: [mango.id], message: "FIND-HOTEL for the trip", reason: "It knows hotels." } }], reply: "Asked." },
        { key: "off", match: ["HELLO off"], reply: "Hi." }, { key: "on", match: ["HELLO on"], reply: "Hi." },
        { key: "goal", match: ["WRITE-PLAN"], reply: 'Written.\n<dmzbot-goal>{"status":"completed","detail":"The plan is written."}</dmzbot-goal>' },
      ] },
      [mango.id]: { script: [{ key: "hotel", match: ["FIND-HOTEL"], reply: "HOTEL-FOUND: by the sea." }] },
    }));
    await say(kiwi, "HELLO off"); await settled(kiwi.threadId, kiwi.id);
    expect(read("runtime.db", "SELECT name FROM sqlite_master WHERE name LIKE 'demand%'")).toEqual([]);

    await server.stop();
    const config = join(server.dataDir, "config.json"), saved = JSON.parse(readFileSync(config, "utf8"));
    writeFileSync(config, JSON.stringify({ ...saved, features: { ...saved.features, singleLine: true } }));
    await server.start();

    await say(kiwi, "HELLO on");
    await expect.poll(() => demands(), { timeout: 30_000 }).toMatchObject([{ title: "HELLO on", status: "done", owner: kiwi.id, requester: { kind: "person" } }]);
    const [hello] = demands();
    expect(hello!.person).toMatch(/^p_[\w-]{22}$/);
    expect(read("work-lines.db", "SELECT id, origin, source, ref FROM lines")).toEqual([{ id: hello!.line, origin: "person", source: "", ref: hello!.person }]);

    await say(kiwi, "PLAN-TRIP");
    await expect.poll(() => demands().slice(1).map(({ owner, status }) => [owner, status]), { timeout: 40_000 }).toEqual([[kiwi.id, "done"], [mango.id, "done"]]);
    expect(demands()[2]).toMatchObject({ requester: { kind: "bot", ref: kiwi.id }, person: hello!.person });
    expect(read("runtime.db", "SELECT kind FROM demand_links")).toEqual([{ kind: "part" }]);

    const room = (await api("/api/groups", { name: "Team", memberIds: [kiwi.id, mango.id], setup: { bulletin: "", defaultResponder: { kind: "member", botId: kiwi.id } } })).group;
    await api(`/api/groups/${room.id}/messages`, { text: "WRITE-PLAN", mode: "goal", sendId: crypto.randomUUID() });
    await expect.poll(() => demands().slice(3), { timeout: 30_000 }).toMatchObject([{ owner: kiwi.id, status: "done" }]);
    expect(read("work-lines.db", "SELECT origin, source, ref FROM lines WHERE origin = 'room'")).toEqual([{ origin: "room", source: "", ref: room.id }]);

    // The fixture has no words left for it: the server tries once more by itself, for the same demand.
    await say(mango, "NO-SCRIPT");
    await expect.poll(() => demands().slice(4), { timeout: 40_000 }).toMatchObject([{ owner: mango.id, title: "NO-SCRIPT", status: "stalled", reason: "failure" }]);

    await say(kiwi, "READ-MAIL"); await settled(kiwi.threadId, kiwi.id);
    await expect.poll(() => demands()[5], { timeout: 20_000 }).toMatchObject({ status: "waiting", owes: "person", reason: "question" });

    await api(`/api/bots/${mango.id}`, undefined, "DELETE");
    await expect.poll(() => demands().some(({ owner }) => owner === mango.id), { timeout: 10_000 }).toBe(false);
    expect(readFileSync(server.logPath, "utf8")).not.toMatch(/demands:|demand not/);
  } finally {
    await server.close();
  }
}, hostTimeout(150_000));

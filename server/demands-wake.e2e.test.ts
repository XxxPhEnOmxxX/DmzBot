// A real server on the fake engine wakes its bots for what is due (2026-12-27-81, P5): in a person's conversation and in
// a room, once each, also when the date passed while it was off; and not for a paused bot or line, nor for a person who is gone.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";

import type { Demand, NewDemand } from "../shared/demands.ts";
import { openDemands } from "./demands/store.ts";
import { openRuntimeStore } from "./runtime/store.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";
import { hostTimeout } from "./testing/host-timeout.ts";
import { launchRestartableServer } from "./testing/restartable-server.ts";

it("wakes a bot once for each thing that is due, wherever it is owed", async () => {
  const server = await launchRestartableServer({ scripted: true });
  const api = async (path: string, body?: unknown, method = body === undefined ? "GET" : "POST"): Promise<any> => {
    const response = await fixtureFetch(server.url + path, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, server.auth!);
    const parsed = await response.json() as any;
    expect(response.status, `${method} ${path}: ${JSON.stringify(parsed)}`).toBeLessThan(300);
    return parsed;
  };
  const read = <T>(query: string, ...params: string[]): T[] => {
    const db = new DatabaseSync(join(server.dataDir, "runtime.db"), { readOnly: true });
    try { return db.prepare(query).all(...params) as T[]; } finally { db.close(); }
  };
  const demands = () => read<{ json: string }>("SELECT json FROM demands ORDER BY created_at, rowid").map(({ json }) => JSON.parse(json) as Demand);
  const wakes = (id: string) => read("SELECT id FROM demand_events WHERE demand_id = ? AND kind = 'woken'", id).length;
  const said = async (path: string) => JSON.stringify(await api(path));
  /** While the server is off: what it owes, due since ten days ago. */
  const owe = (like: Demand, thread: string, title: string, more: Partial<NewDemand> = {}): string => {
    const runtime = openRuntimeStore(join(server.dataDir, "runtime.db")), store = openDemands(runtime), at = Date.now() - 10 * 24 * 60 * 60_000;
    try {
      const { id: _id, version: _version, createdAt: _created, updatedAt: _updated, closedAt: _closed, ...base } = like;
      const made = store.insert({ ...base, title, status: "waiting", owes: "outside", reason: null, nextCheckAt: at, idleWakes: 0, evidence: "", ...more }, { kind: "opened", at, by: { kind: "server" } });
      store.addRun(made.id, `opened-${made.id}`, thread);
      return made.id;
    } finally { runtime.close(); }
  };
  try {
    const kiwi = (await api("/api/bots", { name: "Kiwi" })).bot, mango = (await api("/api/bots", { name: "Mango" })).bot;
    writeFileSync(server.planPath, JSON.stringify({
      [kiwi.id]: { script: [
        { key: "hi", match: ["HELLO"], reply: "Hi." }, { key: "room", match: ["GOOD-MORNING"], reply: "Morning." },
        { key: "chat", match: ["WATCH-ORDER"], reply: "ORDER-STILL-OUT" }, { key: "group", match: ["WATCH-STOCK"], reply: "STOCK-STILL-LOW" },
        { key: "line", match: ["WATCH-LINE"], reply: "LINE-CHECKED" },
      ] },
      [mango.id]: { script: [{ key: "hi", match: ["HELLO"], reply: "Hi." }, { key: "held", match: ["WATCH-HELD"], reply: "HELD-CHECKED" }] },
    }));
    await server.stop();
    const config = join(server.dataDir, "config.json"), saved = JSON.parse(readFileSync(config, "utf8"));
    writeFileSync(config, JSON.stringify({ ...saved, features: { ...saved.features, singleLine: true } }));
    await server.start();

    const say = (bot: any, text: string) => api(`/api/bots/${bot.id}/messages`, { text, threadId: bot.threadId, sendId: crypto.randomUUID() });
    await say(kiwi, "HELLO"); await say(mango, "HELLO");
    const room = (await api("/api/groups", { name: "Team", memberIds: [kiwi.id, mango.id], setup: { bulletin: "", defaultResponder: { kind: "member", botId: kiwi.id } } })).group;
    await api(`/api/groups/${room.id}/messages`, { text: "GOOD-MORNING", sendId: crypto.randomUUID() });
    await expect.poll(() => demands().map(({ status }) => status), { timeout: 40_000 }).toEqual(["done", "done", "done"]);
    const inRoom = demands().find(({ line }) => line !== null && demands().filter((one) => one.line === line).length === 1 && demands().findIndex((one) => one.line === line) === 2)!;
    const ofKiwi = demands().find(({ owner, id }) => owner === kiwi.id && id !== inRoom.id)!, ofMango = demands().find(({ owner }) => owner === mango.id)!;
    await api("/api/paused", { kind: "bot", id: mango.id, paused: true });

    await server.stop();
    const chat = owe(ofKiwi, kiwi.threadId, "WATCH-ORDER"), stock = owe(inRoom, room.threadId, "WATCH-STOCK"), held = owe(ofMango, mango.threadId, "WATCH-HELD");
    const gone = owe(ofKiwi, kiwi.threadId, "WATCH-GONE", { person: `p_${"x".repeat(22)}` });
    await server.start();

    const one = (id: string) => demands().find((demand) => demand.id === id)!;
    await expect.poll(() => said(`/api/threads/${kiwi.threadId}/messages?limit=50`), { timeout: 40_000 }).toContain("ORDER-STILL-OUT");
    await expect.poll(() => said(`/api/threads/${room.threadId}/messages?limit=50`), { timeout: 40_000 }).toContain("STOCK-STILL-LOW");
    await expect.poll(() => one(gone), { timeout: 20_000 }).toMatchObject({ status: "stalled", reason: "access" });
    for (const id of [chat, stock]) {
      await expect.poll(() => one(id), { timeout: 20_000 }).toMatchObject({ status: "waiting", owes: "outside", idleWakes: 1 });
      expect(one(id).nextCheckAt).toBeGreaterThan(Date.now() + 23 * 60 * 60_000);
    }
    expect(wakes(held), "its bot is paused").toBe(0);

    const act = (action: string) => api(`/api/bots/${kiwi.id}/lines/${ofKiwi.line}/actions`, { action });
    await act("pause");
    await server.stop();
    const inLine = owe(ofKiwi, kiwi.threadId, "WATCH-LINE");
    await server.start();
    await api("/api/paused", { kind: "bot", id: mango.id, paused: false });
    await expect.poll(() => said(`/api/threads/${mango.threadId}/messages?limit=50`), { timeout: 50_000 }).toContain("HELD-CHECKED");
    expect(wakes(inLine), "its line is paused").toBe(0);
    // An operator has it now, which outlasts the pause; longer than the clock's own retry, so it did look.
    await api(`/api/bots/${kiwi.id}/operators`, { operators: [`person:${ofKiwi.person}`] }, "PUT");
    await act("take");
    await act("resume");
    await new Promise((resolve) => setTimeout(resolve, 20_000));
    expect(wakes(inLine), "an operator has its line").toBe(0);
    await act("return");
    await expect.poll(() => said(`/api/threads/${kiwi.threadId}/messages?limit=50`), { timeout: 50_000 }).toContain("LINE-CHECKED");
    expect([chat, stock, held, gone, inLine].map(wakes)).toEqual([1, 1, 1, 0, 1]);
    expect(demands(), "a wake opens nothing of its own").toHaveLength(8);
    expect(readFileSync(server.logPath, "utf8")).not.toMatch(/demands:|demand not/);
  } finally {
    await server.close();
  }
}, hostTimeout(240_000));

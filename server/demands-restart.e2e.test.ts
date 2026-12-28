// A turn that a restart cut goes on with the demand it had, on a real server (2026-12-27-81, P9): a channel's notice and a
// routine's run each owe one thing, which closes when the run ends, and so does their session.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";

import type { Demand } from "../shared/demands.ts";
import type { FlowDocument } from "../shared/event-channel.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { hostTimeout } from "./testing/host-timeout.ts";
import { startIdentityServer } from "./testing/identity-server.ts";

const flow = JSON.parse(readFileSync(new URL("./testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument;

it("opens no second demand for a turn that a restart cut", async () => {
  const folder = mkdtempSync(join(tmpdir(), "dmz-demands-restart-")), gate = join(folder, "finish");
  const server = await startIdentityServer({ FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate });
  const data = dirname(server.dumpPath);
  let owner = server.ownerCookie();
  const ok = async (method: string, path: string, body?: unknown) => { const answer = await server.answer(method, path, owner, {}, body) as { status: number; body: any }; expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300); return answer.body; };
  const read = <T>(file: string, query: string): T[] => { const db = new DatabaseSync(join(data, file), { readOnly: true }); try { return db.prepare(query).all() as T[]; } finally { db.close(); } };
  const demands = () => read<{ json: string }>("runtime.db", "SELECT json FROM demands ORDER BY created_at, rowid").map(({ json }) => JSON.parse(json) as Demand);
  const runs = async () => (await ok("GET", "/api/routines")).runs as { id: string; routineId: string; status: string; threadId?: string }[];
  const until = <T>(look: () => T | Promise<T>) => expect.poll(look, { timeout: 60_000 });
  try {
    await server.restart((dir) => { const file = join(dir, "config.json"), saved = JSON.parse(readFileSync(file, "utf8")); writeFileSync(file, JSON.stringify({ ...saved, features: { ...saved.features, singleLine: true } })); });
    owner = server.ownerCookie();
    const bot = (await ok("POST", "/api/bots", { name: "Support", visibility: "everyone" })).bot.id as string;
    const nodes = flow.nodes.map((node) => { const { needs: _needs, ...rest } = node as typeof node & { needs?: unknown }; return rest.type === "wait" ? { ...rest, ms: 500 } : rest; });
    const { id: channel } = (await ok("POST", "/api/event-channels", { edits: [{ channel: { name: "Orders" } }, ...nodes.map((node) => ({ add: node })), ...flow.links.map((link) => ({ link })), { slot: "north-team", to: { bots: [bot] } }, { slot: "south-team", to: { bots: [bot] } }] })).channel;
    const { secret } = await ok("POST", `/api/event-channels/${channel}/secret`, { revision: 1, confirmed: true });
    await ok("POST", `/api/event-channels/${channel}/state`, { to: "on", revision: 1, confirmed: true });
    const port = Number(/dmzbot server on http:\/\/127\.0\.0\.1:(\d+)/.exec(server.output())![1]) + 1;
    expect((await fetch(`http://127.0.0.1:${port}/hooks/${channel}`, { method: "POST", headers: { "x-dmzbot-secret": secret, "content-type": "application/json" }, body: JSON.stringify({ event: "OrderChanged", eventId: "e1", sentAt: "2026-12-23T12:00:00Z", order: { id: "cherry-1", status: "new", assigneeId: null, region: "north", updatedAt: "2026-12-23T12:01:00Z" } }) })).status).toBe(202);
    const { routine } = await ok("POST", "/api/routines", { name: "Stock", prompt: "Count the stock.", botId: bot, schedule: { type: "cron", expression: "30 7 * * 1-5", timeZone: "Europe/London" } });
    await ok("POST", `/api/routines/${routine.id}/run`, {});
    await until(() => demands().map(({ status }) => status)).toEqual(["active", "active"]);
    const before = demands().map(({ id }) => id).toSorted();
    await until(async () => (await runs()).map(({ status }) => status)).toEqual(["running", "running"]);

    await server.restart();
    owner = server.ownerCookie();
    writeFileSync(gate, "finish");
    await until(async () => (await runs()).map(({ status }) => status)).toEqual(["completed", "completed"]);
    await until(() => demands().map(({ status }) => status)).toEqual(["done", "done"]);
    expect(demands().map(({ id }) => id).toSorted()).toEqual(before);
    const threads = (await runs()).map(({ threadId }) => threadId);
    await until(() => read<{ thread: string; outcome: string | null }>("work-lines.db", "SELECT thread, outcome FROM sessions").filter(({ thread }) => threads.includes(thread)).map(({ outcome }) => outcome)).toEqual(["done", "done"]);
  } finally {
    writeFileSync(gate, "finish");
    await server.stop();
    rmSync(gate, { force: true });
    await removeTempDir(folder);
  }
}, hostTimeout(240_000));

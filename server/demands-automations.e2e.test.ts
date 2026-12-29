// What routines and channels owe, on a real server with the fake engine (2026-12-27-81, P9): with the single line off
// nothing is written of it and a run is recorded as ever; on, a question outlives its run and the end of a subject closes it.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";

import type { FlowDocument } from "../shared/event-channel.ts";
import type { Demand } from "../shared/demands.ts";
import { ROUTINE_SUPERSEDED } from "./routine-execution.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";
import { hostTimeout } from "./testing/host-timeout.ts";
import { launchRestartableServer } from "./testing/restartable-server.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

const flow = JSON.parse(readFileSync(new URL("./testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument;

it("are owed past the run that began them, and closed by what ends them", async () => {
  const server = await launchRestartableServer({ scripted: true });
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
  const ended = (thread: string) => read<{ thread: string; outcome: string | null }>("work-lines.db", "SELECT thread, outcome FROM sessions").find((one) => one.thread === thread)?.outcome;
  const runs = async () => (await api("/api/routines")).runs as any[];
  const until = <T>(look: () => T | Promise<T>) => expect.poll(look, { timeout: 40_000 });
  try {
    const kiwi = (await api("/api/bots", withOnly({ name: "Kiwi" }, "credentials"))).bot;
    const asks = [{ tool: "request_credential", arguments: { label: "Mailbox password", reason: "To read the mail.", delivery: "ref" } }];
    writeFileSync(server.planPath, JSON.stringify({ [kiwi.id]: { script: [
      // Each is said once.
      ...["off", "on"].map((key) => ({ key: `count-${key}`, match: ["COUNT-STOCK"], reply: "Counted." })), ...["first", "next"].map((key) => ({ key: `mail-${key}`, match: ["READ-MAIL"], steps: asks, reply: "Waiting." })), { key: "answer", match: ["USE-THE-OTHER"], reply: "Read." },
      { key: "order", match: ["order-one"], steps: asks, reply: "Waiting." }, { key: "again", match: ["order-two"], reply: "Seen." },
    ] } }));
    const routine = async (name: string, prompt: string) => (await api("/api/routines", { name, prompt, botId: kiwi.id, schedule: { type: "cron", expression: "30 7 * * 1-5", timeZone: "Europe/London" } })).routine;
    const run = async (id: string, status: string) => {
      const { run: made } = await api(`/api/routines/${id}/run`, {});
      await until(async () => (await runs()).find((one) => one.id === made.id)?.status).toBe(status);
      return (await runs()).find((one) => one.id === made.id);
    };
    const stock = await routine("Stock", "COUNT-STOCK"), before = await run(stock.id, "completed");
    expect(read("runtime.db", "SELECT name FROM sqlite_master WHERE name LIKE 'demand%'")).toEqual([]);
    expect(ended(before.threadId) ?? null, "nothing ends its session").toBeNull();

    await server.stop();
    const config = join(server.dataDir, "config.json"), saved = JSON.parse(readFileSync(config, "utf8"));
    writeFileSync(config, JSON.stringify({ ...saved, features: { ...saved.features, singleLine: true } }));
    await server.start();

    const after = await run(stock.id, "completed");
    // Written only when the queue looked while it worked.
    const fields = (one: object) => Object.keys(one).filter((key) => key !== "workedMs").toSorted();
    expect(fields(after), "the record of a run is what it was").toEqual(fields(before));
    await until(demands).toMatchObject([{ title: "Stock", label: "", quote: "", status: "done", requester: { kind: "routine", ref: stock.id }, person: expect.stringMatching(/^p_/) }]);
    await until(() => ended(after.threadId)).toBe("done");

    const mail = await routine("Mail", "READ-MAIL"), first = await run(mail.id, "waiting");
    await until(() => demands()[1]).toMatchObject({ title: "Mail", status: "waiting", owes: "person", reason: "question" });
    await server.stop();
    // Runs are listed by when they were due: after the first, however fast this got here.
    const file = join(server.dataDir, "routines.json"), disk = JSON.parse(readFileSync(file, "utf8")), dueAt = first.scheduledFor + 1;
    disk.routines.find((one: any) => one.id === mail.id).nextRunAt = dueAt;
    disk.runs.find((one: any) => one.id === first.id).waitingSince = dueAt - 24 * 60 * 60_000;
    writeFileSync(file, JSON.stringify(disk));
    await server.start();
    await until(async () => (await runs()).filter((one) => one.routineId === mail.id).map(({ status, error }) => [status, error ?? null])).toEqual([["waiting", null], ["cancelled", ROUTINE_SUPERSEDED]]);
    await until(() => demands().slice(1).map(({ status, owes }) => [status, owes])).toEqual([["waiting", "person"], ["waiting", "person"]]);
    expect(ended(first.threadId) ?? null).toBeNull();
    await api(`/api/bots/${kiwi.id}/messages`, { text: "USE-THE-OTHER one", threadId: first.threadId, sendId: crypto.randomUUID() });
    await until(() => demands().slice(1).map(({ status }) => status)).toEqual(["done", "waiting"]);
    await until(() => ended(first.threadId)).toBe("done");

    const nodes = flow.nodes.map((node) => { const { needs: _needs, ...rest } = node as typeof node & { needs?: unknown }; return rest.type === "wait" ? { ...rest, ms: 500 } : rest.type === "subject" ? { ...rest, label: "Order" } : rest; });
    const edits = [{ channel: { name: "Orders" } }, ...nodes.map((node) => ({ add: node })), ...flow.links.map((link) => ({ link })), { slot: "north-team", to: { bots: [kiwi.id] } }, { slot: "south-team", to: { bots: [kiwi.id] } }];
    const { id: channel } = (await api("/api/event-channels", { edits })).channel, { secret } = await api(`/api/event-channels/${channel}/secret`, { revision: 1, confirmed: true });
    await api(`/api/event-channels/${channel}/state`, { to: "on", revision: 1, confirmed: true });
    let minute = 0;
    const post = async (eventId: string, order: object) => {
      const body = { event: "OrderChanged", eventId, sentAt: "2026-12-23T12:00:00Z", order: { status: "new", assigneeId: null, region: "north", updatedAt: new Date(Date.UTC(2026, 11, 23, 12, ++minute)).toISOString(), ...order } };
      expect((await fetch(`${server.hooksUrl}/hooks/${channel}`, { method: "POST", headers: { "x-dmzbot-secret": secret, "content-type": "application/json" }, body: JSON.stringify(body) })).status).toBe(202);
    };
    const owed = () => demands().slice(3);
    await post("e1", { id: "order-one" });
    await until(owed).toMatchObject([{ title: "Orders", label: "Order", quote: "", status: "waiting", owes: "person", requester: { kind: "channel" } }]);
    await post("e1", { id: "order-one" });
    await post("e2", { id: "order-one", status: "closed" });
    await until(owed).toMatchObject([{ status: "done", evidence: "OrderChanged" }]);
    expect(JSON.stringify(owed()), "nothing an event brought").not.toContain("order-one");

    await post("e3", { id: "order-two" });
    await until(() => owed().map(({ status }) => status)).toEqual(["done", "done"]);
    expect(readFileSync(server.logPath, "utf8")).not.toMatch(/demands:|demand not/);
  } finally {
    await server.close();
  }
}, hostTimeout(240_000));

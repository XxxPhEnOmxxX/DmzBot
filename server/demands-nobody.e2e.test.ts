// Work that no person is behind (2026-12-27-81; ADR 0021), on a real server with the fake engine: when the server wakes a
// bot for it, only what an automation's mandate frees is run, at every level and whatever was always allowed; what a bot
// opens in an automation's turn keeps that automation; and who answers for the group hears once that it was refused.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";

import type { FlowDocument } from "../shared/event-channel.ts";
import type { Demand } from "../shared/demands.ts";
import { openDemands } from "./demands/store.ts";
import { openRuntimeStore } from "./runtime/store.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";
import { hostTimeout } from "./testing/host-timeout.ts";
import { launchRestartableServer } from "./testing/restartable-server.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

const flow = JSON.parse(readFileSync(new URL("./testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument;
const RUN = (command: string) => ({ tool_name: "Bash", input: { command } });

async function world() {
  const server = await launchRestartableServer({ scripted: true });
  const api = async (path: string, body?: unknown, method = body === undefined ? "GET" : "POST"): Promise<any> => {
    const response = await fixtureFetch(server.url + path, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, server.auth!);
    const parsed = await response.json() as any;
    expect(response.status, `${method} ${path}: ${JSON.stringify(parsed)}`).toBeLessThan(300);
    return parsed;
  };
  const demands = (): Demand[] => {
    const db = new DatabaseSync(join(server.dataDir, "runtime.db"), { readOnly: true });
    try { return (db.prepare("SELECT json FROM demands ORDER BY created_at, rowid").all() as Array<{ json: string }>).map(({ json }) => JSON.parse(json) as Demand); } finally { db.close(); }
  };
  const evidence = () => readFileSync(`${server.planPath}.evidence.jsonl`, "utf8").trim().split("\n").map((line) => JSON.parse(line) as { planKey?: string; approval?: { behavior: string; message?: string } });
  const approval = (key: string) => evidence().find((one) => one.planKey === key)?.approval;
  /** While the server is off. */
  const offline = (work: (store: ReturnType<typeof openDemands>) => void) => {
    const runtime = openRuntimeStore(join(server.dataDir, "runtime.db"));
    try { work(openDemands(runtime)); } finally { runtime.close(); }
  };
  /** Turns it on, and leaves the server running. */
  const singleLine = async () => {
    await server.stop();
    const config = join(server.dataDir, "config.json"), saved = JSON.parse(readFileSync(config, "utf8"));
    writeFileSync(config, JSON.stringify({ ...saved, features: { ...saved.features, singleLine: true } }));
    await server.start();
  };
  return { server, api, demands, approval, offline, singleLine };
}

it("runs no command alone in a turn it woke the bot for with nobody behind it, but what an automation's mandate frees", async () => {
  const { server, api, demands, approval, offline, singleLine } = await world();
  try {
    const COMMAND = "rm -rf ./old";
    // Who is behind the demand, the bot's level, what is saved or given beforehand, and what the server is to answer.
    const cases = [
      ["nobody-ask", "ask", "", "deny"], ["nobody-auto", "auto", "", "deny"], ["nobody-full", "full", "", "deny"],
      ["nobody-saved-ask", "ask", "saved", "deny"], ["nobody-saved-auto", "auto", "saved", "deny"],
      ["person-full", "full", "", "allow"],
      ["routine-free-ask", "ask", "free", "deny"], ["routine-free-full", "full", "free", "allow"], ["routine-refused-full", "full", "refused", "deny"], ["routine-refused-saved-ask", "ask", "refused", "deny"],
    ] as const;
    const { unit } = await api("/api/org/units", { name: "Yard" }), me = (await api("/api/identity/me")).person;
    await api(`/api/org/units/${unit.id}/people/${me.id}`, { role: "responsible" }, "PUT");
    const bots = {} as Record<string, any>, routineOf = {} as Record<string, string>;
    for (const [name, level, given] of cases) {
      const { bot } = await api("/api/bots", withOnly({ name: `Bot ${name}` }, "teamwork"));
      await api(`/api/bots/${bot.id}`, { approvalMode: level }, "PATCH");
      bots[name] = bot;
      await api(`/api/bots/${bot.id}/unit`, { unitId: unit.id }, "PUT");
      if (name.includes("saved")) { const { context } = await api(`/api/bots/${bot.id}/command-allowlist`); await api(`/api/bots/${bot.id}/command-allowlist`, { ...context, command: COMMAND }); expect((await api(`/api/bots/${bot.id}/command-allowlist`)).rules).toHaveLength(1); }
      if (name.startsWith("routine")) {
        const { routine } = await api("/api/routines", { name, botId: bot.id, prompt: "Clean up.", timeoutMinutes: 5, schedule: { type: "once", at: Date.now() + 86_400_000 } });
        await api(`/api/automations/${routine.id}/mandate`, { classes: [], native: given, outside: "refuse" }, "PUT");
        routineOf[name] = routine.id;
      }
    }
    writeFileSync(server.planPath, JSON.stringify(Object.fromEntries(cases.map(([name]) => [bots[name].id, { script: [{ key: "hi", match: ["HELLO"], reply: "Hi." }, { key: name, match: [`DUE-${name}.`], approve: RUN(COMMAND), reply: "Done." }] }]))));
    await singleLine();
    for (const [name] of cases) await api(`/api/bots/${bots[name].id}/messages`, { text: "HELLO", threadId: bots[name].threadId, sendId: crypto.randomUUID() });
    await expect.poll(() => demands().filter(({ status }) => status === "done").length, { timeout: 90_000 }).toBe(cases.length);
    await server.stop();
    offline((store) => {
      for (const [name] of cases) {
        const { id: _id, version: _version, createdAt: _created, updatedAt: _updated, closedAt: _closed, ...base } = demands().find(({ owner }) => owner === bots[name].id)!, at = Date.now() - 60_000;
        const behind = name.startsWith("person") ? {} : name.startsWith("routine")
          ? { person: null, requester: { kind: "routine", ref: routineOf[name]! }, origin: { kind: "routine", source: "routine", ref: routineOf[name]!, quote: "" } }
          : { person: null, requester: { kind: "bot", ref: bots[name].id }, origin: { kind: "outside", source: "peer", ref: "", quote: "" } };
        const made = store.insert({ ...base, ...behind, title: `DUE-${name}.`, status: "active", owes: "bot", reason: null, nextCheckAt: at, idleWakes: 0, evidence: "" } as never, { kind: "opened", at, by: { kind: "server" } });
        store.addRun(made.id, `opened-${made.id}`, bots[name].threadId);
      }
    });
    await server.start();
    await expect.poll(() => cases.filter(([name]) => approval(name)).length, { timeout: 90_000 }).toBe(cases.length);
    for (const [name, , , expected] of cases) expect.soft([name, approval(name)!.behavior]).toEqual([name, expected]);
    const inbox = JSON.stringify(await api("/api/inbox")), told = (name: string) => inbox.split(`Bot ${name} was woken for work with no person behind it`).length - 1;
    expect(cases.map(([name]) => [name, told(name)]), "who answers for the group").toEqual(cases.map(([name]) => [name, name.startsWith("nobody") ? 1 : 0]));
    expect(inbox, "nothing of what it was for").not.toContain("DUE-");
  } finally {
    await server.close();
  }
}, hostTimeout(300_000));

it("keeps, in what a bot opens in an automation's turn, that automation, and in work handed on from one: a channel's or a routine's", async () => {
  const { server, api, demands, approval, offline, singleLine } = await world();
  try {
    const COMMAND = "rm -rf ./old";
    const [free, held, lead, helper, idle, worker] = await Promise.all(["Free", "Held", "Lead", "Helper", "Idle", "Worker"].map(async (name) => {
      const { bot } = await api("/api/bots", withOnly({ name }, "teamwork"));
      await api(`/api/bots/${bot.id}`, { approvalMode: "full" }, "PATCH");
      return bot;
    }));
    // Whose it is, and what the server is to answer. A bot opens nothing where a channel's work was handed on: that work is one itself.
    const cases = [["channel", free, "allow"], ["channel-handed", helper, "allow"], ["channel-refused", held, "deny"], ["channel-refused-handed", idle, "deny"], ["routine-refused", worker, "deny"]] as const;
    await singleLine();
    const mandate = (id: string, native: "free" | "refused") => api(`/api/automations/${id}/mandate`, { classes: [], native, outside: "refuse" }, "PUT");
    const nodes = flow.nodes.map((node) => { const { needs: _needs, ...rest } = node as typeof node & { needs?: unknown }; return rest.type === "wait" ? { ...rest, ms: 500 } : rest; });
    const channel = async (bot: any, native: "free" | "refused") => {
      const { id } = (await api("/api/event-channels", { edits: [{ channel: { name: `Orders ${native}` } }, ...nodes.map((node) => ({ add: node })), ...flow.links.map((link) => ({ link })), { slot: "north-team", to: { bots: [bot.id] } }, { slot: "south-team", to: { bots: [bot.id] } }] })).channel;
      const { secret } = await api(`/api/event-channels/${id}/secret`, { revision: 1, confirmed: true });
      await mandate(id, native);
      await api(`/api/event-channels/${id}/state`, { to: "on", revision: 1, confirmed: true });
      return async () => {
        const body = { event: "OrderChanged", eventId: "e1", sentAt: "2026-12-23T12:00:00Z", order: { id: "order-one", status: "new", assigneeId: null, region: "north", updatedAt: "2026-12-23T12:00:00Z" } };
        expect((await fetch(`${server.hooksUrl}/hooks/${id}`, { method: "POST", headers: { "x-dmzbot-secret": secret, "content-type": "application/json" }, body: JSON.stringify(body) })).status).toBe(202);
      };
    };
    const opens = (name: string) => ({ tool: "demands", arguments: { action: "open", title: `DUE-${name}.`, check: "tomorrow" } });
    const passes = (name: string, to: any) => ({ arguments: { bot_ids: [to.id], message: `PASSED-${name}.`, thread: "new", reply: "none" } });
    const passed = (name: string) => ({ key: `passed-${name}`, match: [`PASSED-${name}.`], ...(titled(name).startsWith("DUE") ? { steps: [opens(name)] } : {}), reply: "Done." });
    const titled = (name: string) => (name.startsWith("channel-") && name.endsWith("-handed") ? `PASSED-${name}.` : `DUE-${name}.`);
    const woken = (name: string) => ({ key: name, match: ["DmzBot woke you", titled(name)], approve: RUN(COMMAND), reply: "Done." });
    writeFileSync(server.planPath, JSON.stringify({
      [free.id]: { script: [{ key: "free", match: ["order-one"], steps: [opens("channel"), passes("channel-handed", helper)], reply: "Seen." }, woken("channel")] },
      [held.id]: { script: [{ key: "held", match: ["order-one"], steps: [opens("channel-refused"), passes("channel-refused-handed", idle)], reply: "Seen." }, woken("channel-refused")] },
      [lead.id]: { script: [{ key: "lead", match: ["HAND-ON"], steps: [passes("routine-refused", worker)], reply: "Handed on." }] },
      ...Object.fromEntries(([["channel-handed", helper], ["channel-refused-handed", idle], ["routine-refused", worker]] as const).map(([name, bot]) => [bot.id, { script: [woken(name), passed(name)] }])),
    }));
    for (const post of [await channel(free, "free"), await channel(held, "refused")]) await post();
    const { routine } = await api("/api/routines", { name: "Round", botId: lead.id, prompt: "HAND-ON", timeoutMinutes: 5, schedule: { type: "once", at: Date.now() + 86_400_000 } });
    await mandate(routine.id, "refused");
    await api(`/api/routines/${routine.id}/run`, {});
    const opened = (name: string) => demands().find(({ title }) => title === titled(name));
    for (const [name, bot] of cases) await expect.poll(() => opened(name), { timeout: 60_000 }).toMatchObject({ requester: { kind: "bot" }, owner: bot.id });
    await expect.poll(async () => ((await api("/api/bots")).bots as any[]).some((one) => one.tasks.some((task: any) => task.busy)), { timeout: 60_000 }).toBe(false);
    await server.stop();
    offline((store) => { for (const [name] of cases) { const { id, version } = opened(name)!; store.update(id, version, { status: "active", owes: "bot", nextCheckAt: Date.now() - 1 }, { kind: "updated", at: Date.now(), by: { kind: "server" } }); } });
    await server.start();
    for (const [name] of cases) await expect.poll(() => approval(name)?.behavior, { timeout: 60_000 }).toBeDefined();
    expect(cases.map(([name]) => [name, approval(name)!.behavior])).toEqual(cases.map(([name, , expected]) => [name, expected]));
  } finally {
    await server.close();
  }
}, hostTimeout(300_000));

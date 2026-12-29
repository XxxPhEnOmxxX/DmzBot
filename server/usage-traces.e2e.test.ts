import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import type { TraceDetail, TraceList, TraceNode, TraceTool, TraceTurn } from "../shared/usage-trace.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";
import { seedFixturePerson } from "./testing/server-fixture.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

// The owner's session: an answer outside 2xx throws, as the API client it stands for does.
const request = async (path: string, options: RequestInit, auth: { cookie: string }, url: string): Promise<any> => {
  const response = await fixtureFetch(url + path, { ...options, headers: { "content-type": "application/json" } }, auth);
  const body = await response.json();
  if (!response.ok) throw new Error(`${path}: ${response.status} ${JSON.stringify(body)}`);
  return body;
};

const turnsOf = (node: TraceNode): TraceTurn[] => node.kind === "turn" ? [node, ...node.children.flatMap(turnsOf)] : [];
const toolsOf = (turn: TraceTurn): TraceTool[] => turn.children.flatMap((child) =>
  child.kind === "tool" ? [child] : child.kind === "group" ? child.children.filter((inner): inner is TraceTool => inner.kind === "tool") : []);

it("traces a person's message to the Chief through the teammate it delegated to and the tools that teammate used", async () => {
  const session = await launchVerificationServer({ ...process.env }, undefined, undefined, undefined, { scripted: true }, []);
  const cli = (...args: string[]) => runControlDmz(args, { env: session.auth!.env }) as Promise<any>;
  const api = (path: string, body?: unknown, method = "POST") => request(path, body === undefined ? {} : { method, body: JSON.stringify(body) }, session.auth!, session.info.url) as Promise<any>;
  // A department is not the verbs' to set in server mode.
  const made = async (name: string, section: string) => {
    const { bot } = await api("/api/bots", withOnly({ name, section }, "teamwork"));
    return { ...bot, activeTaskId: bot.threadId };
  };
  try {
    const chief = await made("Clive", "Leadership");
    const researcher = await made("Researcher", "Engineering");
    writeFileSync(join(session.info.dataDir, "room-plan.json"), JSON.stringify({
      [chief.id]: { steps: [{ arguments: { bot_ids: [researcher.id], message: "Compare the pricing pages" } }], reply: "Assigned", resumeReply: "Pricing compared" },
      [researcher.id]: { steps: [{ tool: "list_bots", arguments: {} }, { tool: "list_rooms", arguments: {} }], reply: "Two pages compared" },
    }));
    await cli("send", "--bot", chief.id, "--task", chief.activeTaskId, "--text", "Launch the new pricing page by Friday");
    expect((await cli("wait", "--bot", chief.id, "--task", chief.activeTaskId, "--timeout", "30")).status).toBe("settled");
    const today = new Date().toISOString().slice(0, 10);
    const settled = async () => {
      const list: TraceList = await api(`/api/usage/traces?from=${today}&to=${today}`, undefined, "GET");
      // A teammate's reply can cost its requester a one-word check (runtime/status-reply.ts), booked like any side job as a root
      // of its own: the person's message is the one root they started.
      const own = list.roots.filter((one) => one.source === "person");
      const root = own.length === 1 && !own[0]!.running ? own[0]! : null;
      if (!root) return null;
      const detail: TraceDetail = await api(`/api/usage/traces/${encodeURIComponent(root.id)}?at=${root.startedAt}`, undefined, "GET");
      const turns = turnsOf(detail.turns[0]!);
      // Tool spans are written in batches, so the trace counts as settled once the teammate's last tool is in too.
      const research = turns.find((turn) => turn.botId === researcher.id);
      return turns.length === 3 && research && toolsOf(research).length === 3 ? { list, root, detail } : null;
    };
    await expect.poll(settled, { timeout: 20_000, interval: 250 }).toBeTruthy();
    const { list, root, detail } = (await settled())!;
    expect(root).toMatchObject({
      title: "Launch the new pricing page by Friday", source: "person", timed: true, running: false, errors: 0,
      bots: [{ id: chief.id, name: "Clive" }, { id: researcher.id, name: "Researcher" }],
    });
    for (const other of list.roots.filter((one) => one.id !== root.id)) expect(other).toMatchObject({ source: "bot", tools: 0, bots: [{ id: chief.id, name: "Clive" }] });
    const sum = (key: "tools" | "steps" | "input" | "output") => list.roots.reduce((total, one) => total + one[key], 0);
    expect(list.totals).toMatchObject({ tools: sum("tools"), steps: sum("steps"), input: sum("input"), output: sum("output") });

    const [first] = detail.turns;
    expect(first).toMatchObject({ kind: "turn", botId: chief.id, threadId: chief.activeTaskId, timed: true, status: "ok" });
    const nested = first!.children.filter((child): child is TraceTurn => child.kind === "turn");
    expect(nested.map((turn) => turn.botId).sort()).toEqual([chief.id, researcher.id].sort());
    const research = nested.find((turn) => turn.botId === researcher.id)!;
    expect(research.threadId).not.toBe(researcher.activeTaskId);
    expect(toolsOf(research).map((tool) => tool.name)).toEqual(["list_room_targets", "list_bots", "list_rooms"]);
    for (const tool of toolsOf(research)) {
      expect(tool).toMatchObject({ timedBy: "dmz", status: "ok", icon: "bots" });
      expect(tool.endedAt! - tool.startedAt).toBeGreaterThanOrEqual(0);
      expect(tool.startedAt).toBeGreaterThanOrEqual(research.startedAt);
      expect(tool.endedAt!).toBeLessThanOrEqual(research.endedAt!);
    }
    expect(toolsOf(first!).map((tool) => tool.name)).toEqual(["list_room_targets", "coordinate_bots"]);
    const all = turnsOf(first!);
    expect(all).toHaveLength(3);
    const toolTotal = all.reduce((sum, turn) => sum + toolsOf(turn).length, 0);
    expect(root.tools).toBe(toolTotal);
    expect(root.input).toBe(all.reduce((sum, turn) => sum + turn.tokens.input, 0));
    expect(root.output).toBe(all.reduce((sum, turn) => sum + turn.tokens.output, 0));
    expect(root.durationMs).toBe(Math.max(...all.map((turn) => turn.endedAt!)) - first!.startedAt);
    const byResearcher = await api(`/api/usage/traces/${encodeURIComponent(`${research.threadId}~${research.turnId}`)}?at=${research.startedAt}`, undefined, "GET");
    expect(byResearcher.root.id).toBe(root.id);
    // The asker's two turns and the one handed over count as turns, and nothing the server asked a model for besides.
    const rows = readFileSync(join(session.info.dataDir, "usage", `${today.slice(0, 7)}.jsonl`), "utf8").trim().split("\n").map((line) => JSON.parse(line));
    expect(rows.filter((row) => row.turn).map((row) => row.botId).sort()).toEqual([chief.id, chief.id, researcher.id].sort());
  } finally {
    await session.close();
  }
}, 90_000);

it("tells an admin how many turns of other people's and deleted conversations the list leaves out, and nothing more", async () => {
  const session = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, []);
  try {
    const ana = seedFixturePerson(session.info.dataDir, session.info.url, { profile: "member", name: "Ana Souza", email: "ana@acme.test" });
    const { bot } = (await session.api("POST", "/api/bots", withOnly({ name: "Ada", section: "Ops", visibility: "everyone" }, "teamwork"))).body as any;
    const list = async () => (await session.api("GET", "/api/usage/traces")).body as TraceList;
    const booked = async () => ((await session.api("GET", "/api/usage")).body as any).total.turns as number;
    const say = async (api: typeof session.api, text: string) => {
      const before = await booked();
      const { threadId } = ((await api("POST", `/api/bots/${bot.id}/tasks`, { title: text })).body as any).task;
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { threadId, text })).status).toBe(202);
      await expect.poll(booked, { timeout: 20_000 }).toBe(before + 1);
      return threadId as string;
    };
    const own = await say(session.api, "Mine");
    const hers = await say(ana.api as typeof session.api, "Ana's secret plan");
    const before = await list();
    expect(before.roots.map((root) => root.title)).toEqual(["Mine"]);
    expect(before.hidden).toBe(1);
    expect(JSON.stringify(before)).not.toContain(hers);
    expect(JSON.stringify(before)).not.toContain("secret");
    expect((await session.api("DELETE", `/api/bots/${bot.id}/tasks/${own}`)).status).toBe(200);
    expect(await list()).toMatchObject({ roots: [], hidden: 2 });
    expect((await ana.api("GET", "/api/usage/traces")).status).toBe(403);
  } finally {
    await session.close();
  }
}, 90_000);

// A person's steer in a one-at-a-time room where the lead handed out jobs: it never folds into a member's job,
// and nothing stops; the lead takes the line, on an isolated fixture with the real coordination proxy. And in any room,
// another person's line waits its turn: it cannot be steered into the run the first one asked for.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { readHandoffs } from "./testing/handoff-rows.ts";
import { seedFixturePerson } from "./testing/server-fixture.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

/** Three bots everyone may chat with, a room the lead answers for, and a second person, who is not an admin. */
async function studio() {
  const session = await launchVerificationServer(process.env, undefined, undefined, undefined, { scripted: true });
  const api = async (path: string, body?: unknown, method = "POST") => {
    const answer = await session.api!(body === undefined && method === "POST" ? "GET" : method, path, body);
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
    return answer.body as any;
  };
  const cli = (...args: string[]) => runControlDmz(args, { env: session.auth!.env }) as Promise<any>;
  const bot = async (name: string) => (await api("/api/bots", withOnly({ name, visibility: "everyone" }, "teamwork"))).bot as { id: string };
  const lead = await bot("Lead"), first = await bot("First"), second = await bot("Second");
  const room = (await api("/api/groups", {
    name: "Studio", memberIds: [lead.id, first.id, second.id],
    setup: { bulletin: "", defaultResponder: { kind: "member", botId: lead.id } },
  })).group as { id: string; threadId: string };
  const member = seedFixturePerson(session.info.dataDir, session.info.url, { profile: "member" });
  const planPath = join(session.info.dataDir, "room-plan.json");
  const gate = join(session.info.dataDir, "turn.gate");
  const ready = join(session.info.dataDir, "turn.ready");
  const turns = () => readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").map((line) => JSON.parse(line));
  const messages = async () => (await api(`/api/threads/${room.threadId}/messages`, undefined, "GET")).messages as any[];
  /** The second person's line waits, and they can neither put it into the run nor stop the run. */
  const refusedToMember = async (text: string) => {
    const theirs = await member.api("POST", `/api/groups/${room.id}/messages`, { text, threadId: room.threadId });
    expect(theirs.body, JSON.stringify(theirs.body)).toMatchObject({ queued: true });
    const queueId = (theirs.body as { queueId: string }).queueId;
    expect(await member.api("POST", `/api/groups/${room.id}/queue/${queueId}/steer`, { threadId: room.threadId }))
      .toMatchObject({ status: 403, body: { code: "waits_its_turn" } });
    expect(await member.api("POST", `/api/groups/${room.id}/interrupt`, { threadId: room.threadId }))
      .toMatchObject({ status: 403, body: { code: "stop_not_yours" } });
    return queueId;
  };
  return { session, api, cli, lead, first, second, room, member, planPath, gate, ready, turns, messages, refusedToMember };
}

it("refuses another person's steer and stop of a room turn, which goes on untouched", async () => {
  const f = await studio();
  try {
    writeFileSync(f.planPath, JSON.stringify({ [f.lead.id]: { reply: "Plan drafted", gateFile: f.gate, readyFile: f.ready, echoSteered: true } }));
    await f.cli("send-channel", "--channel", f.room.id, "--text", "Draft the plan");
    await expect.poll(() => existsSync(f.ready), { timeout: 30_000 }).toBe(true);

    await f.refusedToMember("Draft it in French instead");

    writeFileSync(f.gate, "release");
    // Their line then runs as a turn of its own.
    await expect.poll(() => f.turns().length, { timeout: 30_000 }).toBe(2);
    expect((await f.cli("wait", "--channel", f.room.id, "--timeout", "60")).status).toBe("settled");
    const [own, later] = f.turns();
    expect(JSON.stringify(own.prompt)).not.toContain("Draft it in French instead");
    expect(JSON.stringify(later.prompt)).toContain("Draft it in French instead");
    const lines = await f.messages();
    expect(lines.filter((m) => m.role === "bot" && m.text === "Plan drafted")).toHaveLength(2);
    expect(JSON.stringify(lines)).not.toContain("+ steered");
    expect(lines.find((m) => m.text === "Draft it in French instead")?.steered).toBeUndefined();
  } finally {
    await f.session.close();
  }
}, 120_000);

it("with parallel room jobs off, an unnamed steer while a member works a handed job stays queued for the lead and stops nothing", async () => {
  const f = await studio();
  const { api, cli, room, lead, first, second, planPath, gate, ready } = f;
  try {
    // Side-by-side room jobs (the default) run a handed job in its own thread, so the person's line goes to
    // the lead at once; the one-at-a-time room is where a steer could fold into a member's job.
    expect((await api("/api/config", { features: { parallelRoomJobs: false } }, "PATCH")).features.parallelRoomJobs).toBe(false);
    writeFileSync(planPath, JSON.stringify({
      [lead.id]: { steps: [{ arguments: { bot_ids: [first.id, second.id], message: "Each of you, cut one part" } }], reply: "Assigned", resumeReply: "All parts reviewed" },
      [first.id]: { reply: "First part cut", gateFile: gate, readyFile: ready, echoSteered: true },
      [second.id]: { reply: "Second part cut" },
    }));
    await cli("send-channel", "--channel", room.id, "--text", "Split the work");
    await expect.poll(() => existsSync(ready), { timeout: 30_000 }).toBe(true);

    // The job is the asker's run: another person can neither add to it nor stop it (2026-12-16-07).
    const theirs = await f.refusedToMember("Make the second part bigger");
    expect((await f.member.api("DELETE", `/api/groups/${room.id}/queue/${theirs}`)).status).toBe(200);

    const queued = await api(`/api/groups/${room.id}/messages`, { text: "Change of plan: drop the second part" });
    expect(queued).toMatchObject({ ok: true, queued: true });
    const steer = await api(`/api/groups/${room.id}/queue/${queued.queueId}/steer`, { threadId: room.threadId });
    expect(steer).toMatchObject({ ok: true, queued: true, blockedBy: "addressee" });

    writeFileSync(gate, "release");
    expect((await cli("wait", "--channel", room.id, "--timeout", "60")).status).toBe("settled");
    const jobs = readHandoffs(f.session.info.dataDir).filter((n: any) => n.parentId && n.text === "Each of you, cut one part");
    expect(jobs.length).toBeGreaterThanOrEqual(2);
    expect(jobs.every((n: any) => n.status === "completed")).toBe(true);

    const messages = await f.messages();
    expect(JSON.stringify(messages)).not.toContain("+ steered");
    expect(messages.find((m: any) => m.text === "Change of plan: drop the second part")?.steered).toBeUndefined();
    const tookIt = f.turns().find((t: any) => JSON.stringify(t.prompt ?? "").includes("Change of plan: drop the second part"));
    expect(tookIt?.botId).toBe(lead.id);
  } finally {
    await f.session.close();
  }
}, 120_000);

// Four handoff rules of a bot's independent conversations, on the server mode. The wider walk through them stays in
// independent-threads-api.test.ts, which runs on the local server.
import { renameSync, rmSync, writeFileSync } from "node:fs";
import { type Socket } from "node:net";
import { join } from "node:path";
import { expect, it } from "vitest";

import { ask, claudeModels, internal, launched, launchGated, modelFile, ok, release, type Session } from "./testing/independent-fixture.ts";
import { readHandoffs } from "./testing/handoff-rows.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const tokenOf = async (session: Session, model: string): Promise<string> => (await launched(session, model)).mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN;
const botsOf = async (api: NonNullable<Session["api"]>) => (await ok(api, "GET", "/api/bots")).bots as any[];
const threadMessages = async (api: NonNullable<Session["api"]>, threadId: string) =>
  (await ok(api, "GET", `/api/threads/${threadId}/messages?limit=100`)).messages as any[];

/** Two bots of the owner on two models; the first is the Chief. */
async function pair(session: Session, chiefName: string, peerName: string) {
  const models = await claudeModels(session);
  expect(models.length).toBeGreaterThanOrEqual(2);
  const api = session.api!;
  const chief = (await ok(api, "POST", "/api/bots", withOnly({ name: chiefName, modelSelection: { instanceId: "claude", model: models[0] } }, "teamwork"))).bot;
  const peer = (await ok(api, "POST", "/api/bots", withOnly({ name: peerName, modelSelection: { instanceId: "claude", model: models[1] } }, "teamwork"))).bot;
  return { api, models, chief, peer };
}
const send = (api: NonNullable<Session["api"]>, botId: string, threadId: string, text: string) =>
  ok(api, "POST", `/api/bots/${botId}/messages`, { threadId, text });
/** A person's main chat takes no slot: made another conversation, it leaves the bot's first one as work that does. */
const mainChatApart = async (api: NonNullable<Session["api"]>, botId: string) => {
  const { task } = await ok(api, "POST", `/api/bots/${botId}/tasks`, { title: "Main chat" });
  await ok(api, "PATCH", `/api/bots/${botId}`, { mainThreadChoice: task.threadId });
};
const expireApprovals = async (session: Session, answers: any[], id: string) => {
  const marker = join(session.info.dataDir, "expire-approvals");
  writeFileSync(marker, "expire");
  await expect.poll(() => answers.find((answer) => answer.id === id)).toMatchObject({
    behavior: "deny", message: expect.stringContaining("nobody answered this permission request in time"),
  });
  rmSync(marker, { force: true });
};

it("holds coordinated work behind a peer's approval only while that card holds its last slot, says so, and delivers it once", async () => {
  const session = await launchGated();
  const sockets: Socket[] = [];
  try {
    const { api, models, chief, peer } = await pair(session, "Mailbox Chief", "Mailbox Peer");
    const peerMain: string = peer.threadId;
    await mainChatApart(api, peer.id);
    await ok(api, "PATCH", `/api/bots/${peer.id}/tasks/${peerMain}`, { approvalMode: "ask" });
    await send(api, peer.id, peerMain, "Hold this review until I approve the check.");
    const answers = await ask(session, sockets, models[1]!, "mailbox-approval");
    const stateOf = async (id: string) => (await botsOf(api)).find((bot) => bot.id === id);
    const shown: string = (await stateOf(peer.id)).threadId;
    await expect.poll(async () => (await stateOf(peer.id)).activity).toBe("waiting-on-you");
    // One thread per bot: the card's thread holds the peer's only slot.
    await ok(api, "PATCH", "/api/config", { threads: { maxConcurrentPerBot: 1 } });
    await send(api, chief.id, chief.threadId, "Ask the reviewer to check the release notes, then return the result here.");
    const token = await tokenOf(session, models[0]!);
    const roster = await internal(session, token, "GET", "/api/internal/agents");
    expect(roster.status).toBe(200);
    expect(roster.body.bots.find((bot: any) => bot.id === peer.id)).toMatchObject({
      status: "waiting-on-user", statusText: "waiting on the user", busy: true,
    });
    const queued = await internal(session, token, "POST", "/api/internal/coordinate-bots", {
      botIds: [peer.id], message: "MAILBOX_REVIEW: check the release notes.",
    });
    expect(queued.status).toBe(200);
    const requestId = queued.body.receipts[0].requestId;
    expect(queued.body.receipts).toEqual([{
      botId: peer.id,
      botName: "Mailbox Peer",
      outcome: "queued",
      detail: "sent to \"@Mailbox Chief · work\"; it runs after anything still running there",
      requestId: expect.any(String),
      threadId: expect.any(String),
    }]);
    const handoff = () => readHandoffs(session.info.dataDir).find((node) => node.id === requestId);
    const peerThread = handoff()!.threadId;
    expect(peerThread).not.toBe(peerMain);
    expect(queued.body.receipts[0].threadId).toBe(peerThread);
    release(session, models[0]!);
    const chiefMessages = () => threadMessages(api, chief.threadId);
    const queuedChips = async () => (await chiefMessages()).filter((message: any) => message.tool?.name?.startsWith("Queued for @Mailbox Peer"));
    await expect.poll(async () => (await queuedChips()).length).toBe(1);
    const [chip] = await queuedChips();
    expect(chip.threadRef).toMatchObject({ botId: peer.id, threadId: peerMain });
    expect(chip.tool.name).toBe(`Queued for @Mailbox Peer behind your approval in “${chip.threadRef.title}”`);
    expect(chip.tool.ok).toBe(true);
    await sleep(1_500);
    expect(handoff()?.status).toBe("queued");
    expect(await queuedChips()).toHaveLength(1);
    expect((await chiefMessages()).filter((message: any) => message.tool?.name === "Sent to Mailbox Peer")).toHaveLength(1);
    await expect.poll(async () => (await stateOf(chief.id)).busy).toBe(false);
    await send(api, chief.id, chief.threadId, "Is the review moving?");
    const told = async () => JSON.stringify((await launched(session, models[0]!)).prompt ?? "");
    await expect.poll(told).toContain("waiting for a free slot: that teammate is waiting on the person's approval in its thread");
    expect(await told()).toContain(chip.threadRef.title);
    await expect.poll(async () => (await stateOf(chief.id)).busy).toBe(false);
    await ok(api, "PATCH", "/api/config", { threads: { maxConcurrentPerBot: 3 } });
    await expect.poll(() => handoff()?.status, { timeout: 10_000 }).toBe("running");
    const peerNow = await stateOf(peer.id);
    expect(peerNow.tasks.find((task: any) => task.threadId === peerMain)?.activity).toBe("waiting-on-you");
    expect(answers).toEqual([]);
    const allowed = await ok(api, "POST", `/api/threads/${peerMain}/respond`, { requestId: "mailbox-approval", behavior: "allow" });
    expect(allowed.outcome).toBe("allowed-once");
    await expect.poll(() => answers.some((answer) => answer.id === "mailbox-approval")).toBe(true);
    release(session, models[1]!);
    await expect.poll(async () => {
      const current = await stateOf(chief.id);
      return !current.busy && (await chiefMessages()).some((message: any) =>
        message.from?.botId === peer.id && message.roomRequest?.id === requestId && message.roomRequest.phase === "result");
    }, { timeout: 20_000 }).toBe(true);
    expect((await stateOf(peer.id)).threadId).toBe(shown);
    expect((await threadMessages(api, peerMain)).some((message: any) => message.text?.includes("MAILBOX_REVIEW"))).toBe(false);
    const targetMessages = await threadMessages(api, peerThread);
    expect(targetMessages.filter((message: any) => message.roomRequest?.id === requestId && message.roomRequest.phase === "request")).toHaveLength(1);
    expect(targetMessages.some((message: any) => message.text?.includes("MAILBOX_REVIEW"))).toBe(true);
    await expect.poll(() => handoff()?.status, { timeout: 10_000 }).toBe("completed");
    expect(await queuedChips()).toHaveLength(1);
    await expect.poll(async () => (await stateOf(peer.id)).busy, { timeout: 15_000 }).toBe(false);
  } finally {
    for (const socket of sockets) socket.destroy();
    await session.close();
  }
}, 90_000);

it.each(["finish", "fail"] as const)("tells a delegating bot that the automation may not do its teammate's step, so it did not run (turn ends: %s)", async (ending) => {
  const session = await launchGated();
  const sockets: Socket[] = [];
  try {
    const { api, models, chief, peer } = await pair(session, "Delegating Chief", "Delegated Peer");
    // The Chief stays at the default Full access: a routine run's conversation hands the peer's new work thread no level, as
    // nobody chose one there, so the peer's own Ask holds.
    await ok(api, "PATCH", `/api/bots/${peer.id}`, { approvalMode: "ask" });
    const routine = (await ok(api, "POST", "/api/routines", {
      name: "Release checks", prompt: "Delegate the release checks to the reviewer.", botId: chief.id, enabled: false,
      schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 },
    })).routine;
    const run = (await ok(api, "POST", `/api/routines/${routine.id}/run`)).run;
    const runThread = async () => (await ok(api, "GET", "/api/routines")).runs.find((candidate: any) => candidate.id === run.id)?.threadId as string | undefined;
    await expect.poll(runThread).toBeTruthy();
    const token = await tokenOf(session, models[0]!);
    const delegated = await internal(session, token, "POST", "/api/internal/coordinate-bots", { botIds: [peer.id], message: "RELEASE_CHECKS: run the release checks." });
    expect(delegated.status).toBe(200);
    expect(delegated.body.receipts).toEqual([expect.objectContaining({ botId: peer.id, outcome: "queued", requestId: expect.any(String) })]);
    const requestId = delegated.body.receipts[0].requestId as string;
    const handoff = () => readHandoffs(session.info.dataDir).find((node) => node.id === requestId);
    expect(handoff()).toMatchObject({ botId: peer.id, mode: "work", reply: "resume" });
    release(session, models[0]!);
    // Nobody is at a routine's work and its mandate gives nothing: the server refuses the request at once, with no card.
    const answers = await ask(session, sockets, models[1]!, "refused-delegated", { command: "npm run release-check" });
    await expect.poll(() => answers[0]?.behavior, { timeout: 15_000 }).toBe("deny");
    for (const task of (await botsOf(api)).find((bot) => bot.id === peer.id).tasks as any[]) {
      expect((await threadMessages(api, task.threadId)).filter((message: any) => message.card)).toEqual([]);
    }
    // whole, so the engine never reads the gate half-written
    const gate = modelFile(session, models[1]!, "gate");
    writeFileSync(`${gate}.tmp`, ending);
    renameSync(`${gate}.tmp`, gate);
    const note = "[DmzBot: this automation may not do “Bash: npm run release-check” by itself, so it did not run.";
    const reported = async () => (await threadMessages(api, (await runThread())!))
      .find((message: any) => message.roomRequest?.id === requestId && message.roomRequest.phase === "result")?.tool;
    await expect.poll(reported, { timeout: 20_000 }).toBeTruthy();
    if (ending === "finish") {
      // The turn ended well, and the work still comes back as failed: a part of it did not run (2026-12-28-08).
      const why = "Not all of it was done: Bash was refused, because this work is not authorised for it. What it answered: ";
      expect(await reported()).toMatchObject({ ok: false });
      expect((await reported())!.name.startsWith(`Delegated Peer — failed: ${why}`)).toBe(true);
      await expect.poll(() => handoff()?.status, { timeout: 20_000 }).toBe("failed");
      expect(handoff()!.result.startsWith(`${why}${note}`)).toBe(true);
    } else {
      expect(await reported()).toMatchObject({ ok: false });
      expect((await reported())!.name).toBe("Delegated Peer — failed: Fixture turn failed. Before it stopped it made 1 tool call: Bash ×1.");
      await expect.poll(() => handoff()?.status, { timeout: 20_000 }).toBe("failed");
    }
    const woken = async () => JSON.stringify((await launched(session, models[0]!)).prompt);
    await expect.poll(woken, { timeout: 20_000 }).toContain("[From @Delegated Peer (bot) · report on assignment");
    expect(await woken()).toContain("this automation may not do “Bash: npm run release-check” by itself, so it did not run. Do not report it as done.");
  } finally {
    for (const socket of sockets) socket.destroy();
    await session.close();
  }
}, 90_000);

it("tells a room's coordinator that a member's approval went unanswered, so the step did not run", async () => {
  const session = await launchGated();
  const sockets: Socket[] = [];
  try {
    const { api, models, chief, peer } = await pair(session, "Room Chief", "Room Peer");
    await ok(api, "PATCH", `/api/bots/${peer.id}`, { approvalMode: "ask" });
    const room = (await ok(api, "POST", "/api/groups", {
      name: "Release room", memberIds: [chief.id, peer.id],
      setup: { bulletin: "", defaultResponder: { kind: "member", botId: chief.id } },
    })).group;
    await ok(api, "POST", `/api/groups/${room.id}/messages`, { threadId: room.threadId, text: "Have the reviewer run the release checks." });
    const token = await tokenOf(session, models[0]!);
    const sent = await internal(session, token, "POST", "/api/internal/coordinate-bots", { botIds: [peer.id], message: "RELEASE_CHECKS: run the release checks." });
    expect(sent.status).toBe(200);
    const requestId = sent.body.receipts[0].requestId;
    const handoff = () => readHandoffs(session.info.dataDir).find((node) => node.id === requestId);
    expect(handoff()).toMatchObject({ groupId: room.id });
    release(session, models[0]!);
    const unanswered = await ask(session, sockets, models[1]!, "unanswered-room", { command: "npm run release-check" });
    await expect.poll(async () => (await threadMessages(api, room.threadId))
      .some((message: any) => message.card?.requestId === "unanswered-room"), { timeout: 15_000 }).toBe(true);
    await expireApprovals(session, unanswered, "unanswered-room");
    release(session, models[1]!);
    await expect.poll(() => handoff()?.status, { timeout: 20_000 }).toBe("waiting");
    expect(handoff()!.question).toContain("“Bash: npm run release-check”");
  } finally {
    for (const socket of sockets) socket.destroy();
    await session.close();
  }
}, 90_000);

it("ends a one-way notice whose recipient thread was deleted before it started, without restarting the sender", async () => {
  const session = await launchGated();
  try {
    const { api, models, chief: sender, peer: recipient } = await pair(session, "Independent sender", "Independent recipient");
    const stateOf = async (id: string) => (await botsOf(api)).find((bot) => bot.id === id);
    // One slot, held by the recipient's own turn, so the notice queues.
    await ok(api, "PATCH", "/api/config", { threads: { maxConcurrentPerBot: 1 } });
    await mainChatApart(api, recipient.id);
    await send(api, recipient.id, recipient.threadId, "Hold the recipient's slot.");
    await expect.poll(async () => (await stateOf(recipient.id)).busy, { timeout: 15_000 }).toBe(true);
    await send(api, sender.id, sender.threadId, "Prepare independent work.");
    const first = await launched(session, models[0]!);
    const sent = await internal(session, first.mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN, "POST", "/api/internal/coordinate-bots", {
      botIds: [recipient.id], message: "Own this work.", thread: "new", reply: "none",
    });
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    const receipt = sent.body.receipts[0];
    expect(receipt).toMatchObject({ botId: recipient.id, outcome: "queued", threadId: expect.any(String), requestId: expect.any(String) });
    const threadId = receipt.threadId as string;
    const notice = () => readHandoffs(session.info.dataDir).find((node) => node.id === receipt.requestId);
    expect(notice()).toMatchObject({ mode: "notify", reply: "none", status: "queued", threadId });
    await ok(api, "DELETE", `/api/bots/${recipient.id}/tasks/${threadId}`);
    await expect.poll(() => notice()?.status, { timeout: 15_000 }).toMatch(/^(failed|cancelled)$/);
    expect(notice()!.executions).toBe(0);
    release(session, models[0]!, "finish sender");
    await expect.poll(async () => (await stateOf(sender.id)).busy, { timeout: 15_000 }).toBe(false);
    const after = await threadMessages(api, sender.threadId);
    expect(after.filter((message: any) => message.tool?.ok === false)).toEqual([]);
    expect(after.filter((message: any) => message.roomRequest?.phase === "result")).toEqual([]);
    expect((await api("GET", `/api/threads/${threadId}/messages`)).status).toBe(404);
    expect((await stateOf(recipient.id)).tasks.some((task: any) => task.threadId === threadId)).toBe(false);
    expect((await launched(session, models[0]!)).pid).toBe(first.pid);
    release(session, models[1]!, "finish recipient");
    await expect.poll(async () => (await stateOf(recipient.id)).busy, { timeout: 15_000 }).toBe(false);
  } finally {
    await session.close();
  }
}, 90_000);

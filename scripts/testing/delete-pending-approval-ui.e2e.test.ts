// Deleting a conversation that holds an open approval card, with a second client on /api/events (the web counterpart of
// the desktop's pending-card delete proof, 2026-12-14-26): the conversation goes, the second client is told, and the
// saved conversation, the bot and the next send are untouched. The card comes from the fake Codex in its approval mode.
import { expect, it } from "vitest";
import { launchVerificationServer, type VerificationServer } from "../control-dmz.ts";
import { openSse, type SseRecorder } from "../../server/testing/sse.ts";
import { fixtureApi } from "./preview-fixture.ts";

const enabled = process.env.DMZ_UI_E2E === "1";
if (!enabled) console.log("skipping delete-with-pending-approval UI: set DMZ_UI_E2E=1 for isolated browser qualification");

const BOT = "Pending card fixture";

(enabled ? it : it.skip)("deletes a conversation with an open approval card and keeps the saved one", async () => {
  let fixture: VerificationServer | undefined;
  const streams: SseRecorder[] = [];
  try {
    fixture = await launchVerificationServer({ ...process.env, FAKE_CODEX_MODE: "approval" }, undefined, undefined, undefined, undefined, ["codex"], undefined, undefined, undefined, { serverMode: true });
    const api = fixtureApi(fixture);
    await api("PATCH", "/api/config", { language: "en" });
    const instances = (await api("GET", "/api/instances")).instances as Array<{ instanceId: string; models: { default: string } }>;
    const codex = instances.find((one) => one.instanceId === "codex")!;
    const { bot } = await api("POST", "/api/bots", { name: BOT, modelSelection: { instanceId: "codex", model: codex.models.default } });
    await api("PATCH", `/api/bots/${bot.id}`, { approvalMode: "ask" });
    const read = async () => (await api("GET", "/api/bots")).bots.find((one: { id: string }) => one.id === bot.id);
    const pendingCard = (one: { messages?: Array<{ card?: { requestId?: string; answered?: unknown; dismissed?: unknown } }> }) =>
      one.messages?.find((message) => message.card?.requestId && !message.card.answered && !message.card.dismissed)?.card;

    // The saved conversation holds an exchange and its own open card; a second one is where the deleted card waits.
    const saved = (await api("POST", `/api/bots/${bot.id}/tasks`, { title: "Saved conversation" })).task as { threadId: string };
    const doomed = (await api("POST", `/api/bots/${bot.id}/tasks`, { title: "Waiting on a card" })).task as { threadId: string };
    const messagesOf = async (threadId: string) => (await api("GET", `/api/threads/${threadId}/messages`)) as { messages: Array<{ id: string; text?: string; card?: { requestId?: string; answered?: unknown; dismissed?: unknown } }> };
    for (const [threadId, text] of [[saved.threadId, "Keep this one"], [doomed.threadId, "Run the command that needs approval"]]) {
      await api("POST", `/api/bots/${bot.id}/tasks/${threadId}`, {});
      await api("POST", `/api/bots/${bot.id}/messages`, { text, threadId });
      await expect.poll(async () => pendingCard(await messagesOf(threadId)), { timeout: 60_000 }).toBeTruthy();
    }
    const keptBefore = (await messagesOf(saved.threadId)).messages.map((message) => message.id);
    expect(keptBefore.length).toBeGreaterThan(1);

    // A second client, as the owner, on the stream the app opens, and one on the stream that pages its lists, which is
    // the one sent "thread.deleted".
    const owner = { cookie: fixture.auth!.cookie };
    const plain = await openSse(`${fixture.info.url}/api/events`, {}, { as: owner });
    const paging = await openSse(`${fixture.info.url}/api/events?threads=page`, {}, { as: owner });
    streams.push(plain, paging);
    // A running conversation is deleted after it is stopped, which is what leaves its card without a turn to answer.
    await api("POST", `/api/bots/${bot.id}/interrupt`, { threadId: doomed.threadId });
    await expect.poll(async () => (await read()).tasks.find((task: { threadId: string }) => task.threadId === doomed.threadId)?.busy, { timeout: 30_000 }).not.toBe(true);
    await api("DELETE", `/api/bots/${bot.id}/tasks/${doomed.threadId}`);
    const told = await paging.until((frame) => frame.kind === "thread.deleted" && frame.threadIds?.includes(doomed.threadId), 30_000);
    expect(told.botId).toBe(bot.id);
    // The app's own stream is told by the bot's new list: the saved conversation is in it, the deleted one is not.
    const shown = await plain.until((frame) => frame.kind === "bot" && frame.bot?.id === bot.id && Array.isArray(frame.bot.tasks)
      && !frame.bot.tasks.some((task: { threadId: string }) => task.threadId === doomed.threadId), 30_000);
    expect(shown.bot.tasks.some((task: { threadId: string }) => task.threadId === saved.threadId)).toBe(true);

    const after = await read();
    expect(after.tasks.some((task: { threadId: string }) => task.threadId === doomed.threadId)).toBe(false);
    expect(after.tasks.some((task: { threadId: string }) => task.threadId === saved.threadId)).toBe(true);
    expect((await messagesOf(saved.threadId)).messages.map((message) => message.id)).toEqual(keptBefore);
    // The bot is still there and takes the next message, on a conversation the deletion did not touch.
    expect((await read()).id).toBe(bot.id);
    await api("POST", `/api/bots/${bot.id}/messages`, { text: "One more, after the deletion", threadId: bot.threadId });
    await expect.poll(async () => (await messagesOf(bot.threadId)).messages.some((message) => message.text === "One more, after the deletion"), { timeout: 30_000 }).toBe(true);
  } finally {
    for (const stream of streams) stream.close();
    await fixture?.close();
  }
}, 600_000);

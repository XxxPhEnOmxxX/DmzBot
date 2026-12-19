// Real server and the repository's fake Claude: what a stream gets when one thread of a bot changes.
import { storedThread } from "./testing/registry.ts";
import { expect, it, vi } from "vitest";

import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { openSse } from "./testing/sse.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";

// A person's stream is narrowed to what they may see and keeps whole frames even when it asks for `frames=thread`
// (server/index.ts, threadFramesFor), so in server mode nobody gets the thread frame alone.
it("sends the whole bot to a person's stream, asked for thread frames or not, and saves the turn's bookkeeping together", async () => {
  const fixture = await launchVerificationServer({ ...process.env }, undefined, undefined, undefined, undefined, [], undefined, undefined, undefined, { serverMode: true });
  const { url, dataDir } = fixture.info;
  const control = (args: string[]) => runControlDmz(args, { env: fixture.auth!.env }) as Promise<any>;
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fixtureFetch(`${url}${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, fixture.auth!);
    const result = await response.json() as any;
    expect(response.ok, JSON.stringify(result)).toBe(true);
    return result;
  };
  const snapshot = async (botId: string) => ((await api("GET", "/api/bots?messages=0")).bots as any[]).find((bot) => bot.id === botId);
  const { bot } = await control(["new-bot", "--name", "Maus"]);
  for (const title of ["Second", "Third"]) await api("POST", `/api/bots/${bot.id}/tasks`, { title });
  const known = await snapshot(bot.id);
  expect(known.tasks).toHaveLength(3);
  const threadId = known.tasks.find((task: any) => task.title === "Second").threadId as string;

  const threads = await openSse(`${url}/api/events?frames=thread`, {}, { as: fixture.auth! });
  let whole = await openSse(`${url}/api/events`, {}, { as: fixture.auth! });
  const botFrames = (stream: { frames: any[] }) => stream.frames.filter((frame) => frame.kind === "bot" && frame.bot.id === bot.id);
  const turn = async (text: string) => {
    expect((await control(["send", "--bot", bot.id, "--task", threadId, "--text", text])).success).toBe(true);
    expect((await control(["wait", "--bot", bot.id, "--task", threadId, "--timeout", "30"])).status).toBe("settled");
  };
  try {
    await turn("Reply with one line.");
    const changed = (stream: { frames: any[] }) => botFrames(stream).at(-1)?.bot.tasks.find((task: any) => task.threadId === threadId);
    await vi.waitFor(() => expect(changed(threads)).toMatchObject({ busy: false, unread: true }), { timeout: 10_000 });
    await vi.waitFor(() => expect(botFrames(whole).length).toBe(botFrames(threads).length), { timeout: 10_000 });
    for (const frame of [...botFrames(threads), ...botFrames(whole)]) {
      expect(frame.tasksPartial).toBeUndefined();
      expect(frame.bot.tasks).toHaveLength(3);
    }
    const now = await snapshot(bot.id);
    expect(botFrames(threads).at(-1).bot.tasks).toEqual(now.tasks);
    expect(botFrames(whole).at(-1).bot.tasks).toEqual(now.tasks);

    // The turn's bookkeeping reaches bots.json a moment later, in one piece.
    const saved = () => storedThread(dataDir, bot.id, threadId);
    await vi.waitFor(() => expect(saved()).toMatchObject({ usage: { turns: 1 }, unread: true }), { timeout: 5_000, interval: 50 });
    expect(Object.keys(saved().resumeCursors)).toHaveLength(1);

  } finally {
    threads.close();
    whole.close();
    await fixture.close();
  }
}, 120_000);

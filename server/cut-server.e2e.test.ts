// Proof of 2026-12-27-32, items 3 and 4: a real server killed outright, and a request that reaches it while it stops.
// The job runtime keeps a person's turn as its own work, so the next start takes it up again and says so.
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { hostTimeout } from "./testing/host-timeout.ts";
import { launchRestartableServer, type RestartableServer } from "./testing/restartable-server.ts";

const RESUMED = "Resuming after a restart";

describe.skipIf(process.platform === "win32")("a server that stops under a running turn", () => {
  let server: RestartableServer | undefined;
  afterEach(async () => {
    await server?.close();
    server = undefined;
    vi.unstubAllEnvs();
  });

  const launch = async () => {
    vi.stubEnv("FAKE_CLAUDE_MODE", "hang");
    // Keeps the engine, and so the stopping server, alive long enough to be asked again.
    vi.stubEnv("FAKE_CLAUDE_EXIT_DELAY_MS", "5000");
    server = await launchRestartableServer();
  };
  const ok = async (method: string, path: string, body?: unknown) => {
    const answer = await server!.api(method, path, body);
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
    return answer.body as any;
  };
  const newBot = async (name: string) => (await ok("POST", "/api/bots", { name })).bot as { id: string; threadId: string };
  const send = (bot: { id: string; threadId: string }, text: string) =>
    server!.api("POST", `/api/bots/${bot.id}/messages`, { text, threadId: bot.threadId, sendId: randomUUID() });
  /** What came after the person's words. */
  const after = async (bot: { threadId: string }, text: string) => {
    const rows = (await ok("GET", `/api/threads/${bot.threadId}/messages?limit=50`)).messages as Array<{ text?: string; tool?: { name?: string } }>;
    const at = rows.findIndex((row) => row.text === text);
    expect(at, `"${text}" is kept in the conversation`).toBeGreaterThanOrEqual(0);
    return rows.slice(at + 1).map((row) => row.tool?.name ?? row.text ?? "");
  };
  const busy = async (botId: string) => ((await ok("GET", "/api/bots")).bots as Array<{ id: string; tasks?: Array<{ busy?: boolean }> }>)
    .find((bot) => bot.id === botId)?.tasks?.some((task) => task.busy) === true;
  const running = async () => {
    const bot = await newBot("Ada");
    expect((await send(bot, "Start a long job.")).status).toBeLessThan(300);
    await expect.poll(() => busy(bot.id), { timeout: hostTimeout(20_000) }).toBe(true);
    return bot;
  };
  const gone = (pid: number) => { try { process.kill(pid, 0); return false; } catch { return true; } };

  it("takes the turn up again and says so, after the process was killed outright", async () => {
    await launch();
    const bot = await running();
    const { pid } = await ok("GET", "/api/health") as { pid: number };
    process.kill(pid, "SIGKILL");
    await expect.poll(() => gone(pid)).toBe(true);
    await server!.stop();
    await server!.start();

    await expect.poll(() => after(bot, "Start a long job."), { timeout: hostTimeout(20_000) }).toContain(RESUMED);
  }, hostTimeout(90_000));

  it("loses nothing it accepted while it was stopping: the next start runs it", async () => {
    await launch();
    await running();
    const idle = await newBot("Bia");
    const { pid } = await ok("GET", "/api/health") as { pid: number };
    process.kill(pid, "SIGTERM");
    // The webhook receiver closes in the first step of the shutdown: from here on the server is stopping.
    await expect.poll(() => fetch(server!.hooksUrl).then(() => false, () => true), { interval: 20 }).toBe(true);
    const late = await send(idle, "One more thing.");
    expect(gone(pid), "the server was still up when it answered").toBe(false);
    await expect.poll(() => gone(pid), { timeout: hostTimeout(20_000) }).toBe(true);
    await server!.stop();
    await server!.start();

    expect(late.status).toBe(202);
    await expect.poll(() => after(idle, "One more thing."), { timeout: hostTimeout(20_000) }).toContain(RESUMED);
  }, hostTimeout(90_000));

  // The databases a starting turn reads close with the last of the server, whichever of them a new kind of work needs.
  it.each([["as it comes", false], ["with the single line on", true]])("accepts every message until it is gone, to a bot or in a room, %s", async (_name, singleLine) => {
    await launch();
    if (singleLine) {
      await server!.stop();
      const file = join(server!.dataDir, "config.json"), config = JSON.parse(readFileSync(file, "utf8"));
      writeFileSync(file, JSON.stringify({ ...config, features: { ...config.features, singleLine } }));
      await server!.start();
      expect((await ok("GET", "/api/config")).features.singleLine, "the server took the setting").toBe(true);
    }
    await running();
    const idle: { id: string; threadId: string; room?: true }[] = [];
    for (let n = 0; n < 30; n += 1) {
      const bot = await newBot(`Bia ${n}`);
      if (n % 3 !== 1) { idle.push(bot); continue; }
      const { group } = await ok("POST", "/api/groups", { name: `Room ${n}`, memberIds: [bot.id], setup: { bulletin: "", defaultResponder: { kind: "member", botId: bot.id } } });
      idle.push({ id: group.id, threadId: group.threadId, room: true });
    }
    const { pid } = await ok("GET", "/api/health") as { pid: number };
    process.kill(pid, "SIGTERM");
    // One every 40 ms from the signal on: all of the while the engine takes to go.
    const answers = await Promise.all(idle.map(async (bot, n) => {
      await new Promise((resolve) => setTimeout(resolve, n * 40));
      const sent = bot.room ? server!.api("POST", `/api/groups/${bot.id}/messages`, { text: "One more thing.", threadId: bot.threadId }) : send(bot, "One more thing.");
      // On a slow machine the last ones reach a process that is leaving: a dropped connection is the server gone, never a refusal.
      return sent.then((answer) => answer.status, async () => {
        await expect.poll(() => gone(pid), { timeout: hostTimeout(3_000) }).toBe(true);
        return "gone" as const;
      });
    }));
    expect(answers.filter((answer) => answer !== 202 && answer !== "gone")).toEqual([]);
    expect(answers.slice(0, 10)).toEqual(Array.from({ length: 10 }, () => 202));
    await expect.poll(() => gone(pid), { timeout: hostTimeout(20_000) }).toBe(true);
    expect(readFileSync(server!.logPath, "utf8")).not.toMatch(/statement has been finalized|database is not open/);
    await server!.stop();
    await server!.start();
    // Every one it accepted, and not only some. Thirty turns take about 20 s to be taken up again on a free machine.
    const waiting = async () => {
      const left: number[] = [];
      for (const [n, bot] of idle.entries()) if (answers[n] === 202 && !(await after(bot, "One more thing.")).includes(RESUMED)) left.push(n);
      return left;
    };
    await expect.poll(waiting, { timeout: hostTimeout(60_000), interval: 1_000 }).toEqual([]);
  }, hostTimeout(180_000));
});

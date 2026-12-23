import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

import { launchVerificationServer } from "../scripts/control-dmz.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";

it("deleting a conversation or a bot takes the launch kept of it, and a bot its tool counts, and leaves the other bot's", async () => {
  const fixture = await launchVerificationServer(process.env);
  try {
    const { dataDir, url } = fixture.info;
    const api = async (method: string, path: string, body?: unknown) => {
      const response = await fixtureFetch(url + path, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, fixture.auth!);
      expect(response.ok, `${method} ${path}: ${response.status}`).toBe(true);
      return response.json() as Promise<any>;
    };
    const read = (name: string) => (existsSync(join(dataDir, name)) ? JSON.parse(readFileSync(join(dataDir, name), "utf8")) : {});
    const launchesOf = (botId: string) => Object.entries<{ threadId: string }>(read("engine-launches.json")).filter(([key]) => key.startsWith(`${botId}|`)).map(([, launch]) => launch.threadId);
    const chat = async (botId: string): Promise<string> => {
      const { task } = await api("POST", `/api/bots/${botId}/tasks`, { title: "Work" });
      await api("POST", `/api/bots/${botId}/messages`, { text: "hello", threadId: task.threadId });
      await expect.poll(() => launchesOf(botId), { timeout: 40_000, interval: 250 }).toEqual([task.threadId]);
      await expect.poll(async () => (await api("GET", `/api/threads/${task.threadId}/messages`)).messages.some((message: any) => message.role === "bot" && message.kind === "text" && message.text), { timeout: 40_000, interval: 250 }).toBe(true);
      return task.threadId;
    };
    const going = (await api("POST", "/api/bots", { name: "Going" })).bot.id as string;
    const staying = (await api("POST", "/api/bots", { name: "Staying" })).bot.id as string;
    // Read at the first call counted or bot deleted, and neither has happened yet.
    const uses = { servers: { github: { count: 1, last: Date.now() } }, tools: { "github:list_issues": { count: 1, last: Date.now() } } };
    writeFileSync(join(dataDir, "tool-usage.json"), JSON.stringify({ bots: { [going]: uses, [staying]: uses } }));

    const kept = await chat(staying);
    const first = await chat(going);
    await api("DELETE", `/api/bots/${going}/tasks/${first}`);
    await expect.poll(() => launchesOf(going), { timeout: 10_000 }).toEqual([]);

    await chat(going);
    await api("DELETE", `/api/bots/${going}`);
    await expect.poll(() => launchesOf(going), { timeout: 10_000 }).toEqual([]);
    await expect.poll(() => Object.keys(read("tool-usage.json").bots), { timeout: 10_000 }).toEqual([staying]);
    expect(launchesOf(staying)).toEqual([kept]);
  } finally {
    await fixture.close();
  }
}, 180_000);

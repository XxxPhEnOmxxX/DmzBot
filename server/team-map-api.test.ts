// The only provider is the launcher's fake CLI; the teammate waits on a gate.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { readHandoffs } from "./testing/handoff-rows.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";

it("shows coordinate_bots work on the team map while it runs, with ids only", async () => {
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, { scripted: true }, [], undefined, undefined, undefined, { serverMode: true });
  const api = async (path: string) => (await fixtureFetch(`${fixture.info.url}${path}`, {}, fixture.auth!)).json() as Promise<any>;
  const control = (args: string[]) => runControlDmz([...args], { env: fixture.auth!.env }) as Promise<any>;
  try {
    const sender = (await control(["new-bot", "--name", "Map sender"])).bot;
    const teammate = (await control(["new-bot", "--name", "Map teammate"])).bot;
    const gate = join(fixture.info.dataDir, "map-teammate.gate");
    writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({
      [sender.id]: {
        steps: [{ arguments: { bot_ids: [teammate.id], request_key: "map-check", message: "PRIVATE_REQUEST_TEXT" } }],
        reply: "Sent.", resumeReply: "The teammate finished.",
      },
      [teammate.id]: { gateFile: gate, reply: "PRIVATE_RESULT_TEXT" },
    }));
    await control(["send", "--bot", sender.id, "--task", sender.activeTaskId, "--text", "Ask the teammate to check the map."]);
    const nodes = () => readHandoffs(fixture.info.dataDir);
    await expect.poll(() => { try { return nodes().find(node => node.botId === teammate.id)?.status; } catch { return undefined; } }, { timeout: 15_000 }).toBe("running");
    const workThread = nodes().find(node => node.botId === teammate.id)!.threadId;

    const live = await api("/api/team-map");
    expect(live.running).toEqual([{ sourceBotId: sender.id, targetBotId: teammate.id, threadId: workThread }]);
    expect(JSON.stringify(live)).not.toContain("PRIVATE_REQUEST_TEXT");

    writeFileSync(gate, "finish the teammate");
    expect((await control(["wait", "--bot", sender.id, "--task", sender.activeTaskId, "--timeout", "15"])).status).toBe("settled");
    await expect.poll(async () => (await api("/api/team-map")).running, { timeout: 15_000 }).toEqual([]);
    expect(JSON.stringify(await api("/api/team-map"))).not.toContain("PRIVATE_RESULT_TEXT");
  } finally {
    await fixture.close();
  }
}, 45_000);

// The server-mode side of team-setup.e2e, which stays in local mode: a person has one Chief in each team.
it("keeps one Chief per person in each team", async () => {
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, { scripted: true }, [], undefined, undefined, undefined, { serverMode: true });
  try {
    const api = async (method: string, path: string, body?: unknown) => {
      const response = await fixtureFetch(`${fixture.info.url}${path}`, { method, headers: { "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, fixture.auth!);
      expect(response.status, `${method} ${path}`).toBeLessThan(300);
      return response.json() as Promise<any>;
    };
    const first = (await api("POST", "/api/bots", { name: "Research lead", section: "Research" })).bot;
    const second = (await api("POST", "/api/bots", { name: "Engineering lead", section: "Engineering" })).bot;
    const chiefs = async () => (await api("GET", "/api/bots?messages=0")).bots
      .filter((bot: any) => [first.id, second.id].includes(bot.id) && bot.chiefOfStaff).map((bot: any) => bot.id);
    await api("PATCH", `/api/bots/${first.id}`, { chiefOfStaff: true });
    expect(await chiefs()).toEqual([first.id]);
    await api("PATCH", `/api/bots/${second.id}`, { chiefOfStaff: true });
    expect((await chiefs()).sort()).toEqual([first.id, second.id].sort());
  } finally {
    await fixture.close();
  }
}, 60_000);

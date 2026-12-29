// Real server; only the provider's planning is scripted.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { readRegistry } from "./testing/registry.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

it("starts a thread a Chief opens with a teammate at the Chief's level, and a Chief on Ask raises nobody", async () => {
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, { scripted: true }, []);
  const { url, dataDir } = fixture.info;
  const planPath = join(dataDir, "room-plan.json");
  const plans: Record<string, { turns: any[] }> = {};
  const providerTurns = (): any[] => existsSync(`${planPath}.evidence.jsonl`)
    ? readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line)) : [];
  const api = async (method: string, path: string, body?: unknown, status = 200) => {
    const response = await fixtureFetch(`${url}${path}`, { method, headers: { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(10_000) }, fixture.auth!);
    const result = await response.json() as any;
    expect(response.status, `${method} ${path}: ${JSON.stringify(result)}`).toBe(status);
    return result;
  };
  const cli = (...args: string[]) => runControlDmz(args, { env: fixture.auth!.env }) as Promise<any>;
  const messages = async (threadId: string) => (await api("GET", `/api/threads/${threadId}/messages?limit=100`)).messages as any[];
  const persistedTask = (botId: string, threadId: string) => readRegistry(dataDir).bots
    .find((bot: any) => bot.id === botId).tasks.find((task: any) => task.threadId === threadId);
  /** The Chief brings `teammate` in from `threadId` (coordinate_bots opens a
   * thread with them); resolves with the teammate's provider turn. */
  const bringIn = async (chief: any, threadId: string, teammate: any, requestKey: string) => {
    plans[teammate.id] = { turns: [{ reply: `${teammate.name} checked the fixture report.` }] };
    (plans[chief.id] ??= { turns: [] }).turns.push(
      { steps: [{ tool: "coordinate_bots", arguments: { bot_ids: [teammate.id], request_key: requestKey, message: "Check the fixture report and say what you found." } }],
        reply: `Asked ${teammate.name} to check the report.` },
      { reply: `${teammate.name} checked the report.` },
    );
    writeFileSync(planPath, JSON.stringify(plans));
    await cli("send", "--bot", chief.id, "--task", threadId, "--text", `Have ${teammate.name} check the fixture report.`);
    await expect.poll(() => providerTurns().find(turn => turn.botId === teammate.id), { timeout: 25_000 }).toBeTruthy();
    expect((await cli("wait", "--bot", chief.id, "--task", threadId, "--timeout", "25")).status).toBe("settled");
    return providerTurns().find(turn => turn.botId === teammate.id)!;
  };
  // A bot's department is an admin's to set, which the fixture's script token is not: the owner's session makes it.
  const newBot = async (name: string) => {
    const { bot } = await api("POST", "/api/bots", withOnly({ name, section: "Operations" }, "teamwork"), 201);
    return { ...bot, activeTaskId: bot.threadId as string };
  };
  try {
    // A Chief's level is the person's DmzBot's to hand on (ADR 0033).
    const dmzbot = (await api("GET", "/api/bots")).bots.find((bot: any) => bot.defaultBot);
    expect(dmzbot, "the server starts its owner's DmzBot").toBeTruthy();
    const { bot: renamed } = await api("PATCH", `/api/bots/${dmzbot.id}`, { name: "Clive", section: "Operations" });
    const chief = { ...renamed, activeTaskId: renamed.threadId as string };
    const ada = await newBot("Ada");
    const bea = await newBot("Bea");
    // Both teammates were set to Ask, below the Full access default.
    for (const teammate of [ada, bea]) await api("PATCH", `/api/bots/${teammate.id}`, { approvalMode: "ask" });

    // The person put this Chief conversation on Approve for me.
    await api("PATCH", `/api/bots/${chief.id}/tasks/${chief.activeTaskId}`, { approvalMode: "auto" });
    const adaTurn = await bringIn(chief, chief.activeTaskId, ada, "check-auto");
    expect(adaTurn.permissionMode).toBe("auto");
    expect(persistedTask(ada.id, adaTurn.threadId)).toMatchObject({ approvalMode: "auto", autoApprove: false });
    expect((await messages(adaTurn.threadId)).some(message => message.kind === "activity"
      && message.tool?.name === "Approve for me — handed on by Clive, which works on Approve for me")).toBe(true);
    expect((await api("GET", "/api/bots")).bots.find((bot: any) => bot.id === ada.id).approvalMode ?? "ask").toBe("ask");

    const askThread = (await api("POST", `/api/bots/${chief.id}/tasks`, { title: "Plain Ask work", approvalMode: "ask" }, 201)).task;
    const beaTurn = await bringIn(chief, askThread.threadId, bea, "check-ask");
    expect(beaTurn.permissionMode).toBe("default");
    expect(persistedTask(bea.id, beaTurn.threadId)?.approvalMode ?? "ask").toBe("ask");
    expect((await messages(beaTurn.threadId)).some(message => message.kind === "activity" && /handed on by/.test(message.tool?.name ?? ""))).toBe(false);
  } finally {
    await fixture.close();
  }
}, 120_000);

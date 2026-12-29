// A Chief puts a skill on all of the person's bots in one skill_manage call, through the real server and its injected
// tools; only the provider's planning is scripted. A bot made afterwards has it too, and one delete takes it off all.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { waitForExit } from "./testing/cleanup.ts";

it("puts a skill on every bot of the person's with one tool call, and takes it off them all with one more", async () => {
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, { scripted: true }, []);
  const { dataDir } = fixture.info;
  const planPath = join(dataDir, "room-plan.json");
  const plans: Record<string, { turns: unknown[] }> = {};
  const providerTurns = (): Array<{ botId: string; evidence: Array<{ step?: unknown; response: any }> }> => existsSync(`${planPath}.evidence.jsonl`)
    ? readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];
  const api = async (method: string, path: string, body?: unknown) => {
    const answer = await fixture.api!(method, path, body);
    expect(answer.status < 300, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBe(true);
    return answer.body as any;
  };
  const cli = (...args: string[]) => runControlDmz(args, { env: fixture.auth!.env }) as Promise<any>;
  const shared = async (bot: { id: string }) => ((await api("GET", `/api/bots/${bot.id}/skills`)).skills as any[]).filter((skill) => skill.name === "client-onboarding");
  const run = async (bot: { id: string; activeTaskId: string }, text: string, steps: unknown[]) => {
    const before = providerTurns().length;
    (plans[bot.id] ??= { turns: [] }).turns.push({ steps, reply: `Done: ${text}` });
    writeFileSync(planPath, JSON.stringify(plans));
    await cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", text);
    await expect.poll(() => providerTurns().length, { timeout: 25_000 }).toBe(before + 1);
    expect((await cli("wait", "--bot", bot.id, "--task", bot.activeTaskId, "--timeout", "25")).status).toBe("settled");
    return providerTurns().slice(before)[0]!.evidence.filter((entry) => entry.step).map((entry) => entry.response.result.content[0].text as string);
  };
  try {
    // The script token cannot set a department (an admin's to set); the owner's session does, after the bot is made.
    const inSection = async (name: string, section: string) => {
      const made = (await cli("new-bot", "--connect", "skill-authoring", "--name", name)).bot;
      await api("PATCH", `/api/bots/${made.id}`, { section });
      return made;
    };
    const chief = await inSection("Clive", "Operations");
    const writer = await inSection("Wren", "Writing");
    await api("PATCH", "/api/config", { features: { skillAuthoring: true } });
    const skillMd = "---\nname: client-onboarding\ndescription: Sets up a new client the way this person does.\n---\n\n# Client onboarding\n\nMake the folder, then the intake sheet.\n";

    const [created] = await run(chief, "Put my client-onboarding skill on all my bots.", [
      { tool: "skill_manage", arguments: { action: "create", all_bots: true, skill_md: skillMd, source: "conversation" }, expectError: false },
    ]);
    expect(created).toContain("is on all your bots");
    const later = (await cli("new-bot", "--connect", "skill-authoring", "--name", "Lark")).bot;
    for (const bot of [chief, writer, later]) expect(await shared(bot)).toEqual([expect.objectContaining({ enabled: true, allBots: true })]);
    const receipt = ((await api("GET", `/api/threads/${chief.activeTaskId}/messages?limit=50`)).messages as any[]).find((message) => message.card?.skillRequest);
    expect(receipt.card).toMatchObject({ autoApplied: true, skillRequest: { allBots: true, action: "create", name: "client-onboarding" } });

    const listed = await run(writer, "Which skills do you have?", [{ tool: "skills_list", arguments: {}, expectError: false }]);
    expect(listed[0]).toContain("client-onboarding (enabled, on all your bots: update/delete changes all)");

    const [deleted] = await run(writer, "Remove client-onboarding from all my bots.", [
      { tool: "skill_manage", arguments: { action: "delete", skill_name: "client-onboarding" }, expectError: false },
    ]);
    expect(deleted).toContain("removed from all your bots");
    for (const bot of [chief, writer, later]) expect(await shared(bot)).toEqual([]);
  } finally {
    await waitForExit(fixture.child, { signal: "SIGTERM" });
  }
}, 120_000);

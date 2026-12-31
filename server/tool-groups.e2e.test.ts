// End to end on a disposable server and the real agents proxy: a bot's person turns Pages off, and that bot's next
// conversation is listed none of it while its teammate keeps it; turning Data off takes its server out of the turn. An
// open conversation keeps its list (conversation-capabilities.e2e.test.ts), so each turn here is a conversation's first.
// One loopback stub stands in for Boat (a cloud computer can be had) and for the image provider. No network.
import { createServer } from "node:http";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { CAPABILITIES, type CapabilityId } from "../shared/capabilities.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";
import { EVERYTHING } from "./testing/bot-with-everything.ts";

// The owner's session: an answer outside 2xx throws, as the API client it stands for does.
const request = async (path: string, options: RequestInit, auth: { cookie: string }, url: string): Promise<any> => {
  const response = await fixtureFetch(url + path, { ...options, headers: { "content-type": "application/json" } }, auth);
  const body = await response.json();
  if (!response.ok) throw new Error(`${path}: ${response.status} ${JSON.stringify(body)}`);
  return body;
};

const PAGES = ["show_html", "publish_page", "unpublish_page", "page_links", "share"];

it("lists a bot none of the groups its person turned off, from its next conversation, and leaves other bots alone", async () => {
  const stub = createServer((_req, res) => { res.writeHead(404, { "content-type": "application/json" }); res.end("{}"); });
  await new Promise<void>((resolve) => stub.listen(0, "127.0.0.1", resolve));
  const stubUrl = `http://127.0.0.1:${(stub.address() as { port: number }).port}`;
  const session = await launchVerificationServer({ ...process.env, DMZ_FAKE_IMAGE_API_URL: `${stubUrl}/v1` }, undefined, undefined, undefined, { scripted: true }, [], stubUrl);
  const cli = (...args: string[]) => runControlDmz(args, { env: session.auth!.env }) as Promise<any>;
  const api = (path: string, body?: unknown, method = "POST") =>
    request(path, body === undefined ? {} : { method, body: JSON.stringify(body) }, session.auth!, session.info.url) as Promise<any>;
  const planPath = join(session.info.dataDir, "room-plan.json");
  const evidenceFor = (botId: string) => {
    const lines = existsSync(`${planPath}.evidence.jsonl`) ? readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").filter(Boolean) : [];
    return lines.map((line) => JSON.parse(line)).filter((entry: any) => entry.botId === botId).at(-1);
  };
  /** A new conversation's first turn, with no tool steps: the tools its agents server listed, and what its engine was started with. */
  const turn = async (bot: any) => {
    writeFileSync(planPath, JSON.stringify({ [bot.id]: { steps: [], reply: "Done." } }));
    const { task } = await api(`/api/bots/${bot.id}/tasks`, { title: "Hello" });
    await cli("send", "--bot", bot.id, "--task", task.threadId, "--text", "Hello.");
    expect((await cli("wait", "--bot", bot.id, "--task", task.threadId, "--timeout", "30")).status).toBe("settled");
    const launch = JSON.parse(readFileSync(session.fixtureDumpPath, "utf8"));
    return { tools: evidenceFor(bot.id).evidence[0].result.tools.map((tool: any) => tool.name) as string[], launch };
  };
  try {
    const groups = (await api("/api/config", undefined, "GET")).toolGroups as string[];
    expect(groups).toEqual(expect.arrayContaining(["pages", "images"]));
    expect(groups).not.toContain("meetings");
    expect(groups).not.toContain("email");
    // Both have it all: what is missing is then only what was turned off.
    const quiet = (await cli("new-bot", "--connect", EVERYTHING.join(","), "--name", "Quiet")).bot, busy = (await cli("new-bot", "--connect", EVERYTHING.join(","), "--name", "Busy")).bot;
    // A computer takes bots.trust, which the fixture's command line does not hold: the person connects it.
    for (const bot of [quiet, busy]) {
      const operations = [{ op: "connect_bot", bot: bot.id, items: ["computer"] }];
      await api("/api/studio/apply", { operations, mark: (await api("/api/studio/preview", { operations })).mark });
    }
    for (const bot of [quiet, busy]) await api(`/api/bots/${bot.id}`, { computer: "off" }, "PATCH");

    const before = await turn(quiet);
    expect(before.tools).toEqual(expect.arrayContaining([...PAGES, "generate_image"]));
    expect(before.tools).toContain("reset_cloud_computer");
    expect(before.tools).not.toContain("join_meeting");
    expect(before.launch.systemPrompt).toContain("Meeting notes aren't available on this server.");
    expect(before.launch.systemPrompt).not.toContain("Turned off for you");

    const saved = await api(`/api/bots/${quiet.id}`, { toolsOff: ["pages"] }, "PATCH");
    expect(saved.bot.toolsOff).toEqual(["pages"]);
    const after = await turn(quiet);
    for (const tool of PAGES) expect(after.tools).not.toContain(tool);
    expect(after.tools).toEqual(before.tools.filter((tool) => !PAGES.includes(tool)));
    expect(after.launch.systemPrompt).toContain("Turned off for you: Pages and apps.");

    const other = await turn(busy);
    expect(other.tools).toEqual(before.tools);
    expect(other.launch.systemPrompt).not.toContain("Turned off for you");

    if (groups.includes("data")) {
      expect(Object.keys(after.launch.mcpConfig.mcpServers)).toContain("data");
      await api(`/api/bots/${quiet.id}`, { toolsOff: ["data"] }, "PATCH");
      const dataOff = await turn(quiet);
      expect(Object.keys(dataOff.launch.mcpConfig.mcpServers)).not.toContain("data");
      expect(dataOff.tools).toEqual(expect.arrayContaining(PAGES));
    }

    await api(`/api/bots/${quiet.id}`, { toolsOff: ["automations"] }, "PATCH");
    const noRoutines = await turn(quiet);
    const automations = CAPABILITIES.automations.tools;
    expect(before.tools).toEqual(expect.arrayContaining(["trigger", "wait_until"]));
    expect(noRoutines.tools).toEqual(before.tools.filter((tool) => !automations.includes(tool)));
    expect(noRoutines.launch.systemPrompt).toContain("Turned off for you: Routines and waits.");

    // The three profiles of the spec, as their lists: the first request teaches nothing that is off.
    for (const [bot, toolsOff] of [
      [quiet, ["automations", "skill-authoring", "setup", "credentials", "images", "voice", "pages", "data"]],
      [quiet, ["automations", "skill-authoring", "setup", "credentials", "images", "voice"]],
      [busy, ["skill-authoring", "credentials", "images", "voice", "pages", "data"]],
    ] as Array<[any, CapabilityId[]]>) {
      await api(`/api/bots/${bot.id}`, { toolsOff }, "PATCH");
      const { tools, launch } = await turn(bot);
      for (const tool of toolsOff.flatMap((id) => CAPABILITIES[id].tools)) {
        expect(tools).not.toContain(tool);
        if (tool.includes("_")) expect(launch.systemPrompt, tool).not.toMatch(new RegExp(`\\b${tool}\\b`));
      }
      expect(launch.systemPrompt.includes("- data-dashboards:")).toBe(!toolsOff.includes("pages"));
      expect(launch.systemPrompt).not.toContain("- video-studio:");
      expect(launch.systemPrompt).toContain("- dmzbot-docs:");
      expect(launch.systemPrompt).toContain("coordinate_bots");
    }

    await api(`/api/bots/${quiet.id}`, { toolsOff: [] }, "PATCH");
    expect((await turn(quiet)).tools).toEqual(before.tools);
  } finally {
    stub.close();
    await session.close();
  }
}, 180_000);

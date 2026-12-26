import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { launchVerificationServer, type VerificationServer } from "../../scripts/control-dmz.ts";

const ENTRY = join(import.meta.dirname, "..", "dmzbot.ts");

interface Ran { code: number | null; stdout: string; stderr: string }

let session: VerificationServer;

function cli(args: string[]): Promise<Ran> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--experimental-strip-types", ENTRY, ...args], {
      env: { ...process.env, DMZ_PORT: "", ...session.auth!.env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    const timer = setTimeout(() => { child.kill("SIGKILL"); reject(new Error(`dmzbot ${args.join(" ")} did not finish: ${stderr}`)); }, 90_000);
    child.on("error", reject);
    child.on("close", (code) => { clearTimeout(timer); resolve({ code, stdout, stderr }); });
  });
}
const json = (ran: Ran) => JSON.parse(ran.stdout);
const botsNow = async () => json(await cli(["bots", "--json"])).bots as any[];

beforeAll(async () => {
  // The script's own token (DMZBOT_TOKEN from the fixture) against a server-mode instance; a port range of its own.
  session = await launchVerificationServer({ ...process.env, DMZ_TEST_PORTS: "19975-19999" }, undefined, undefined, undefined, { scripted: true }, []);
}, 60_000);

afterAll(async () => {
  await session?.close();
});

it("retries a new-task send in the original conversation", async () => {
  const { bot } = json(await cli(["new-bot", "--name", "Retry probe", "--json"]));
  const args = ["send", "--bot", bot.id, "Check the report", "--task", "new", "--send-id", "cli-retry-new-task-01", "--json"];
  const [first, retry] = (await Promise.all([cli(args), cli(args)])).map(json);
  expect(first).toMatchObject({ success: true, messageId: expect.any(String) });
  expect(retry).toMatchObject({ taskId: first.taskId, messageId: first.messageId });
  const messages = json(await cli(["messages", "--bot", bot.id, "--task", first.taskId, "--json"])).messages;
  expect(messages.filter((m: { role: string; text?: string }) => m.role === "user" && m.text === "Check the report"))
    .toEqual([expect.objectContaining({ id: first.messageId })]);
  expect((await botsNow()).find(b => b.id === bot.id).tasks).toHaveLength(bot.tasks.length + 1);

  const { channel } = json(await cli(["new-channel", "--name", "Retry room", "--members", bot.id, "--json"]));
  const roomArgs = ["send", "--channel", channel.id, "Room report", "--task", "new", "--send-id", "cli-retry-new-task-01", "--json"];
  const room = json(await cli(roomArgs));
  expect(room).toMatchObject({ success: true, messageId: expect.any(String) });
  expect(room.taskId).not.toBe(first.taskId);
  expect(json(await cli(roomArgs))).toMatchObject({ taskId: room.taskId, messageId: room.messageId });
});

it("waits for the turn a send started, then reads the reply", async () => {
  const model = json(await cli(["models", "--json"])).instances.find((instance: any) => instance.instanceId === "claude").models.default;
  const { bot } = json(await cli(["new-bot", "--name", "Wait probe", "--model", `claude/${model}`, "--json"]));
  // The scripted fake engine answers from this plan, by bot id.
  writeFileSync(join(session.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: { turns: [{ reply: "Hello from the support bot." }] } }));
  const sent = json(await cli(["send", "--bot", bot.id, "Say hello", "--task", "new", "--send-id", "cli-wait-turn-01", "--json"]));
  expect(sent).toMatchObject({ success: true, taskId: expect.any(String) });
  const waited = await cli(["wait", "--bot", bot.id, "--task", sent.taskId, "--for", "turn", "--timeout", "60s"]);
  expect(waited.code, waited.stderr).toBe(0);
  const messages = json(await cli(["messages", "--bot", bot.id, "--task", sent.taskId, "--json"])).messages as Array<{ role: string; text?: string }>;
  expect(messages.some((m) => m.role === "user" && m.text === "Say hello")).toBe(true);
  expect(messages.some((m) => m.role === "bot" && (m.text ?? "").includes("Hello from the support bot."))).toBe(true);
});

it("refuses a bot in a team from a token with code 2 and creates nothing", async () => {
  expect((await session.api!("POST", "/api/org/units", { name: "Work" })).status).toBe(200);
  const before = (await botsNow()).length;
  const bot = await cli(["new-bot", "--name", "Team probe", "--team", "Work"]);
  expect(bot.code, bot.stderr).toBe(2);
  expect(bot.stderr).toMatch(/cannot put a bot in a group/);
  expect(bot.stderr).toMatch(/team apply/);
  expect(await botsNow()).toHaveLength(before);
});

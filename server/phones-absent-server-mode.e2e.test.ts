// Server mode never has a phone: a bot's turn sent by a signed-in person is a send at the computer, never from a phone,
// and its tools and prompt carry nothing of the phone. Written before the phone leaves the server, to pass before and after.
import { randomUUID } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";

import { launchVerificationServer, runControlDmz, type VerificationServer } from "../scripts/control-dmz.ts";
import { PHONE_PROMPT, PHONE_WITHHELD_PROMPT } from "./phones/instructions.ts";
import { hostTimeout } from "./testing/host-timeout.ts";

let fixture: VerificationServer | undefined;
afterEach(async () => { await fixture?.close(); fixture = undefined; });

it("sends a person's message with its sendId and gives the turn no phone prompt, at the computer", async () => {
  fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_VERSION: "2.1.284", FAKE_CLAUDE_MODE: "hang" }, undefined, undefined, undefined, undefined, [], undefined, undefined, undefined, { serverMode: true });
  const api = async (method: string, path: string, body?: unknown) => fixture!.api!(method, path, body);
  const bot = (await runControlDmz(["new-bot", "--name", "Plain"], { env: fixture.auth!.env }) as any).bot;
  const dump = join(fixture.info.dataDir, "fake-claude-dump.json");
  rmSync(dump, { force: true });
  const sendId = randomUUID().replaceAll("-", "");
  const sent = await api("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: "Plain question for the server", sendId });
  expect(sent.status, JSON.stringify(sent.body)).toBe(202);
  // The accepted line is the person's own, under the sendId they sent: a send at the computer, not from a phone.
  expect(sent.body.message).toMatchObject({ role: "user", text: "Plain question for the server", sendId });
  expect(JSON.stringify(sent.body)).not.toMatch(/phone/i);
  const dumped = () => { try { return JSON.parse(readFileSync(dump, "utf8")); } catch { return null; } };
  await expect.poll(() => JSON.stringify(dumped()?.prompt ?? "").includes("Plain question for the server"), { timeout: hostTimeout(30_000) }).toBe(true);
  const launch = dumped();
  // The turn's system prompt has no phone section at all: not the phone's tools, not the note that its apps are withheld.
  const system = JSON.stringify(launch.systemPrompt);
  for (const phoneText of [PHONE_PROMPT, PHONE_WITHHELD_PROMPT]) expect(system).not.toContain(JSON.stringify(phoneText.slice(0, 60)).slice(1, -1));
  expect(system).not.toContain("PHONE tools");
  expect(system).not.toContain("has paired a phone");
  expect(system).not.toContain("Paired:");
  // DmzBot's own tools are still mounted, as before.
  expect(Object.keys(launch.mcpConfig.mcpServers)).toEqual(expect.arrayContaining(["agents", "browser", "data"]));
  await api("POST", `/api/bots/${bot.id}/interrupt`, { threadId: bot.threadId });
}, hostTimeout(120_000));

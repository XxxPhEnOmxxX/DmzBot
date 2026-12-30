// A skill past the very start of a message runs only from words a person typed. Everything else reaches the engine through
// the same turn, so this drives the real server and reads what the engine was handed.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { launchVerificationServer } from "../scripts/control-dmz.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { hostTimeout } from "./testing/host-timeout.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

const CALLED = /The user ran/;

it("calls a skill mid-message from what a person typed, never from a webhook, another bot, an app or a bot's own shell", async () => {
  const gates = mkdtempSync(join(tmpdir(), "dmz-skill-commands-"));
  const gate = join(gates, "finish");
  const fixture = await launchVerificationServer({ FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate }, undefined, undefined, undefined, undefined, []);
  const base = fixture.info.url;
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fixture.api!(method, path, body);
    const result = response.body as any;
    expect(response.status, `${method} ${path}: ${JSON.stringify(result).slice(0, 400)}`).toBeLessThan(300);
    return result;
  };
  // A bot's own routes take its turn's capability, never a person's session.
  const internal = async (path: string, body: unknown, token: string) => {
    const response = await fetch(base + path, {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body),
    });
    const result = await response.json() as any;
    expect(response.status, `POST ${path}: ${JSON.stringify(result).slice(0, 400)}`).toBeLessThan(300);
    return result;
  };
  const dump = (): any => { try { return JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")); } catch { return {}; } };
  const prompt = (): string => {
    const content = dump().prompt?.message?.content;
    return Array.isArray(content) ? content.map((block: { text?: string }) => block.text ?? "").join("\n") : String(content ?? "");
  };
  const reached = (marker: string) => expect.poll(prompt, { timeout: hostTimeout(30_000) }).toContain(marker);
  const quiet = () => expect.poll(async () => (await api("GET", "/api/bots?messages=0")).bots.some((bot: { busy?: boolean }) => bot.busy), { timeout: hostTimeout(30_000) }).toBe(false);
  let sends = 0;
  const sendId = () => `skill-e2e-send-${String(++sends).padStart(10, "0")}`;
  try {
    for (const name of ["standup", "review"]) {
      const home = join(fixture.info.dataDir, "task-workspaces", ".claude", "skills", name);
      mkdirSync(home, { recursive: true });
      writeFileSync(join(home, "SKILL.md"), `---\nname: ${name}\ndescription: Writes the ${name}.\n---\n\nSummarize {input}.\n`);
    }
    const asker = (await api("POST", "/api/bots", withOnly({ name: "Asker" }, "files", "pages", "teamwork"))).bot;
    const scout = (await api("POST", "/api/bots", withOnly({ name: "Scout" }, "files", "pages"))).bot;
    const say = (text: string, extra: Record<string, unknown> = {}) =>
      api("POST", `/api/bots/${scout.id}/messages`, { threadId: scout.threadId, sendId: sendId(), text, ...extra });

    // Another bot's words, while its own turn holds a live capability.
    await api("POST", `/api/bots/${asker.id}/messages`, { threadId: asker.threadId, sendId: sendId(), text: "asker-start" });
    await reached("asker-start");
    const comms: string = dump().mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN;
    const page = await internal("/api/internal/options-card", { tool: "show_html", html: "<p>Pick a slot</p>", title: "Booking" }, comms);
    await internal("/api/internal/coordinate-bots", { botIds: [scout.id], reply: "none", message: "/standup peer-marker please /standup now\n/standup again" }, comms);
    await reached("peer-marker");
    expect(prompt()).toContain(" /standup now");
    expect(prompt()).toMatch(/^\/standup again/m);
    expect(prompt()).not.toMatch(CALLED);
    writeFileSync(gate, "finish");
    await quiet();

    // An app's words, sent from a person's session: the person pressed something, they did not write this.
    await api("POST", `/api/bots/${asker.id}/messages`, { threadId: asker.threadId, sendId: sendId(), appMessage: { messageId: page.messageId, text: "app-marker please /standup now" } });
    await reached("app-marker");
    expect(prompt()).toContain(" /standup now");
    expect(prompt()).not.toMatch(CALLED);
    await quiet();

    // A webhook's payload, and the automation's own prompt.
    const hook = await api("POST", "/api/webhooks", { name: "Inbox", prompt: "Handle the event with /standup the event.\n/standup too", botId: scout.id });
    const delivered = await fetch(hook.credential.url, { method: "POST", headers: { "content-type": "text/plain" }, body: "webhook-marker please /standup now" });
    expect(delivered.status).toBe(202);
    await reached("webhook-marker");
    expect(prompt()).toContain(" /standup now");
    expect(prompt()).toMatch(/^\/standup too/m);
    expect(prompt()).not.toMatch(CALLED);
    await quiet();

    // Loopback with no session, the way a bot's own shell would reach this route: in server mode it is nobody, and
    // nothing it says reaches the engine.
    const shell = await fixture.api!("POST", `/api/bots/${scout.id}/messages`, { threadId: scout.threadId, sendId: sendId(), text: "shell-marker please /standup now" }, { as: null });
    expect(shell.status, JSON.stringify(shell.body)).toBe(401);
    expect(prompt()).not.toContain("shell-marker");

    // The person, from their session.
    await say("midline-marker please /standup the billing work");
    await reached("midline-marker");
    expect(prompt()).toMatch(/The user ran your standup skill with \/standup\. Read "[^"]*SKILL\.md"/);
    await quiet();
    await say("several-marker: /standup then /review");
    await reached("several-marker");
    expect(prompt()).toContain("ran 2 of your skills with /standup, /review");
    await quiet();
    await say("/standup start-marker");
    await reached("start-marker");
    expect(prompt()).toMatch(/The user ran your standup skill with \/standup/);
    await quiet();
    for (const [marker, text] of [
      ["fence-marker", "fence-marker\n```\n/standup\n```"],
      ["inline-marker", "inline-marker `a /standup b`"],
      ["dot-marker", "dot-marker /standup.txt is the file"],
    ] as const) {
      await say(text);
      await reached(marker);
      expect(prompt(), text).not.toMatch(CALLED);
      await quiet();
    }

    // Still the person's words after they waited their turn in the queue.
    rmSync(gate);
    await say("first-marker");
    await reached("first-marker");
    expect((await say("queued-marker please /standup the rest", { followUp: "queue" })).queued).toBe(true);
    writeFileSync(gate, "finish");
    await reached("queued-marker");
    expect(prompt()).toMatch(CALLED);
    await quiet();
  } finally {
    await fixture.close();
    await removeTempDir(gates);
  }
}, hostTimeout(180_000));

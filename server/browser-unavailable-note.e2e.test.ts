// A bot with the browser connected and no computer is never told "not connected" when the browser is only left out of
// the turn: in a room and in the prompt preview too, whether the app has it off or the bot's AI cannot use one.
import { rmSync } from "node:fs";
import { createServer } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { api, fakeClaudeDump, readJsonFileWhenReady, useIndexServer } from "./testing/index-fixture.ts";
import { withOnly } from "./testing/bot-with-everything.ts";
import { isTitleCall } from "./testing/title-call.ts";
import type { ConnectionId } from "../shared/connections.ts";

const UNAVAILABLE = "The built-in browser is connected to you but is not available this turn";
const NOWHERE = "No computer and no built-in browser are connected to you";

/** What the engine with no browser was sent, one entry for each turn. */
const sent: string[] = [];
const upstream = createServer(async (req, res) => {
  if (req.url === "/v1/models") {
    res.setHeader("content-type", "application/json");
    return res.end(JSON.stringify({ data: [{ id: "fixture-model" }] }));
  }
  if (req.method !== "POST") return res.writeHead(404).end();
  let body = "";
  for await (const chunk of req) body += chunk;
  const request = JSON.parse(body) as { messages: { role: string; content?: string }[] };
  if (isTitleCall(request)) return res.writeHead(500).end();
  // The chat drivers keep the changing half of the prompt out of the system message, so all of it is kept.
  sent.push(request.messages.map((message) => message.content ?? "").join("\n"));
  res.writeHead(200, { "content-type": "text/event-stream" });
  res.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "Done." }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`);
});

useIndexServer();
beforeAll(async () => {
  await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", resolve));
});
afterAll(async () => {
  await api("PATCH", "/api/config", { features: { browser: false } }).catch(() => undefined);
  upstream.closeAllConnections();
  await new Promise<void>((resolve) => upstream.close(() => resolve()));
});

const appBrowser = async (on: boolean) => expect((await api("PATCH", "/api/config", { features: { browser: on } })).status).toBe(200);

async function newBot(name: string, instanceId: string, model: string, ...connections: ConnectionId[]) {
  const bot = (await api("POST", "/api/bots", withOnly({ name }, ...connections))).body.bot as { id: string };
  const chosen = await api("PATCH", `/api/bots/${bot.id}`, { modelSelection: { instanceId, model } });
  expect(chosen.status, JSON.stringify(chosen.body)).toBe(200);
  return bot;
}

const idle = (botId: string) => expect.poll(async () => (await api("GET", "/api/bots?messages=0")).body.bots
  .find((one: { id: string }) => one.id === botId)?.busy, { timeout: 15_000 }).toBeFalsy();

async function say(bot: { id: string }, name: string) {
  const made = await api("POST", "/api/groups", { name, memberIds: [bot.id], setup: { bulletin: "", defaultResponder: { kind: "member", botId: bot.id } } });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  const group = made.body.group as { id: string; threadId: string };
  expect((await api("POST", `/api/groups/${group.id}/messages`, { text: "Open the site and tell me its title.", threadId: group.threadId })).status).toBe(202);
  return group.threadId;
}

// The fake Claude keeps its turn open, so what it was launched with is read and the bot is stopped.
async function roomPromptOfClaude(bot: { id: string }, name: string) {
  rmSync(fakeClaudeDump, { force: true });
  const threadId = await say(bot, name);
  const dump = await readJsonFileWhenReady<{ systemPrompt: unknown }>(fakeClaudeDump, 15_000);
  await api("POST", `/api/bots/${bot.id}/interrupt`, { threadId });
  await idle(bot.id);
  return JSON.stringify(dump.systemPrompt);
}

async function surfaceInPreview(botId: string) {
  const sections = (await api("GET", `/api/bots/${botId}/system-prompt`)).body.sections as { id: string; text: string }[];
  return sections.find((section) => section.id === "plan")?.text;
}

describe("a bot whose connected browser is left out of the turn", () => {
  it("hears so in a room and in the preview when the app has the browser off", async () => {
    await appBrowser(false);
    const connected = await newBot("Browsing", "claude", "claude-sonnet-5", "browser");
    const bare = await newBot("Bare", "claude", "claude-sonnet-5");

    const room = await roomPromptOfClaude(connected, "With a browser");
    expect(room).toContain(UNAVAILABLE);
    expect(room).not.toContain(NOWHERE);
    expect(await surfaceInPreview(connected.id)).toContain(UNAVAILABLE);

    expect(await roomPromptOfClaude(bare, "With nothing")).toContain(NOWHERE);
    expect(await surfaceInPreview(bare.id)).toContain(NOWHERE);
  }, 120_000);

  it("hears so, not that Works on is Off, when its AI cannot use a browser", async () => {
    await appBrowser(true);
    const address = upstream.address() as { port: number };
    const saved = await api("PATCH", "/api/config", { openaiCompat: { key: "synthetic-fixture-key", url: `http://127.0.0.1:${address.port}/v1`, model: "fixture-model" } });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect((await api("PATCH", "/api/instances/openaiCompat", { tools: false })).status).toBe(200);
    const bot = await newBot("Text only", "openaiCompat", "fixture-model", "browser");

    await say(bot, "Text room");
    await expect.poll(() => sent.length, { timeout: 15_000 }).toBeGreaterThan(0);
    await idle(bot.id);
    expect(sent[0]).toContain(UNAVAILABLE);
    expect(sent[0]).not.toContain(NOWHERE);
    expect(sent[0]).not.toContain("setting is Off");
    expect(await surfaceInPreview(bot.id)).toContain(UNAVAILABLE);
  }, 120_000);
});

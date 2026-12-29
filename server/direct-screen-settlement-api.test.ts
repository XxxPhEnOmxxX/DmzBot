// Real harness, real provider/control routes, throwaway home, in server mode. The bots' browser is the Chrome engine
// (the only one a server runs: decisions.md#agent-browser-e-14-19), a fake Chrome process whose preview picture is held at
// the gates (server/testing/gated-chrome-process.ts). No browser, VM, device, or user data is opened.
import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { launchVerificationServer, verificationServerArgs, verificationServerEnvironment, type VerificationServer } from "../scripts/control-dmz.ts";
import { removeTempDir, waitForExit } from "./testing/cleanup.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";
import { openSse, type SseRecorder } from "./testing/sse.ts";
import { withoutTurnClock } from "./testing/turn-clock-text.ts";
import { SERVER_READY_MS } from "./testing/server-ready.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

/** The picture the fake Chrome answers a JPEG capture with (server/browser/testing/fake-chrome.ts). */
const JPEG = "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP////////////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==";

describe.skipIf(process.platform === "win32")("direct final-screen settlement", () => {
  let session: VerificationServer;
  let restarted: ChildProcess | undefined;
  let fixture: string;
  let botId: string;
  let threadId: string;
  let evidence: unknown[];
  let events: SseRecorder;
  const api = async (method: string, path: string, body?: unknown, token?: string) => {
    // The person acts in their own session; the turn's browser tool goes as the agent sends it, by its bearer alone.
    const result = token
      ? await fixtureFetch(`${session.info.url}${path}`, { method, headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, null).then(async (response) => ({ status: response.status, body: await response.json() as any }))
      : await session.api!(method, path, body);
    if (method !== "GET") evidence.push({ method, path, status: result.status });
    return result;
  };
  const bot = async () => (await api("GET", "/api/bots")).body.bots.find((item: any) => item.id === botId);
  const gate = (name: string) => writeFileSync(join(fixture, name), "ready");
  const beginCapture = async () => {
    expect((await api("POST", `/api/bots/${botId}/messages`, { text: "FIRST_SCREEN", threadId })).status).toBe(202);
    await expect.poll(() => existsSync(join(fixture, "provider.json")), { timeout: 10_000 }).toBe(true);
    const dump = JSON.parse(readFileSync(join(fixture, "provider.json"), "utf8"));
    const token = dump.mcpConfig.mcpServers.browser.env.DMZ_MCP_TOKEN_BROWSER;
    expect((await api("POST", "/api/internal/browser/mcp", {
      method: "tools/call", params: { name: "agent_browser_screenshot", arguments: {} },
    }, token)).status).toBe(200);
    gate("tools.gate");
    await expect.poll(() => existsSync(join(fixture, "capture.entered")), { timeout: 10_000 }).toBe(true);
    gate("finish.gate");
    await expect.poll(async () => (await api("GET", `/api/threads/${threadId}/messages`)).body.messages
      .some((message: any) => typeof message.text === "string" && withoutTurnClock(message.text) === "reply to: FIRST_SCREEN"), { timeout: 5_000 }).toBe(true);
  };

  beforeEach(async () => {
    fixture = mkdtempSync(join(tmpdir(), "dmz-screen-settle-"));
    evidence = [];
    // The harness takes every preview picture from the Chrome engine's page; the fake Chrome holds a JPEG capture at
    // `capture.gate` (writing capture.entered when it arrives and capture.finished once answered).
    const chrome = join(fixture, "chrome");
    writeFileSync(chrome, `#!/bin/sh\nDMZ_GATED_CHROME_DIR='${fixture}' exec '${process.execPath}' --experimental-strip-types '${fileURLToPath(new URL("./testing/gated-chrome-process.ts", import.meta.url))}' "$@"\n`, { mode: 0o755 });
    session = await launchVerificationServer(process.env);
    // The fixture's own server cannot be told the Chrome to run, so it is stopped and started again on its folder with one named.
    await waitForExit(session.child, { signal: "SIGTERM" });
    const env = { ...verificationServerEnvironment(process.env, session.info.dataDir, Number(new URL(session.info.url).port)), DMZ_CHROME_PATH: chrome };
    const log = openSync(session.info.logPath, "a", 0o600);
    restarted = spawn(process.execPath, verificationServerArgs(env), { cwd: join(import.meta.dirname, ".."), env, stdio: ["ignore", log, log] });
    closeSync(log);
    for (const deadline = Date.now() + SERVER_READY_MS; ;) {
      if (restarted.exitCode !== null) throw new Error(`restarted server exited; see ${session.info.logPath}`);
      try { if ((await session.api!("GET", "/api/health", undefined, { signal: AbortSignal.timeout(1000) })).status === 200) break; } catch {}
      if (Date.now() > deadline) throw new Error(`restarted server did not start; see ${session.info.logPath}`);
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    evidence.push({ fixture: session.info });
    const wrapper = join(fixture, "screen-claude.mjs");
    writeFileSync(wrapper, [
      "#!/usr/bin/env node",
      'import { existsSync, readFileSync } from "node:fs";',
      `const dir = ${JSON.stringify(fixture)};`,
      'const tool = existsSync(dir + "/tool.name") ? readFileSync(dir + "/tool.name", "utf8") : "browser__agent_browser_screenshot";',
      'process.env.FAKE_CLAUDE_MODE = "slow";',
      'process.env.FAKE_CLAUDE_DUMP = dir + "/provider.json";',
      'process.env.FAKE_CLAUDE_SLOW_FINISH_GATE = dir + "/finish.gate";',
      'if (process.argv.includes("--input-format")) {',
      '  const write = process.stdout.write.bind(process.stdout); let held = false; const buffered = [];',
      '  process.stdout.write = (chunk, ...args) => {',
      '    chunk = String(chunk).replaceAll("\\\"name\\\":\\\"Bash\\\"", "\\\"name\\\":\\\"" + tool + "\\\"");',
      '    if (held || chunk.includes("\\\"type\\\":\\\"assistant\\\"")) { held = true; buffered.push(chunk); return true; }',
      '    return write(chunk, ...args);',
      '  };',
      '  const timer = setInterval(() => { if (!existsSync(dir + "/tools.gate")) return; clearInterval(timer); process.stdout.write = write; for (const chunk of buffered) write(chunk); }, 10);',
      '}',
      `await import(${JSON.stringify(pathToFileURL(join(process.cwd(), "server/testing/fake-claude-cli.ts")).href)});`,
    ].join("\n"), { mode: 0o700 });
    expect((await api("PATCH", "/api/instances/claude", { cli: wrapper })).status).toBe(200);
    expect((await api("PATCH", "/api/config", { features: { browser: true } })).status).toBe(200);
    const created = await api("POST", "/api/bots", withOnly({ name: "Screen settlement", browser: true, computer: "browser",
      modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } }, "browser"));
    expect(created.status).toBe(201);
    botId = created.body.bot.id;
    threadId = created.body.bot.threadId;
    events = await openSse(`${session.info.url}/api/events`, {}, { as: session.auth! });
  }, 60_000);

  afterEach(async () => {
    events?.close();
    if (fixture) gate("capture.gate");
    if (session) {
      writeFileSync(`${session.info.logPath}.json`, JSON.stringify(evidence, null, 2));
      console.info(JSON.stringify({ ...session.info, evidencePath: `${session.info.logPath}.json` }));
      await waitForExit(restarted, { signal: "SIGTERM" });
      await session.close();
    }
    if (fixture) await removeTempDir(fixture);
  });

  it("holds admission through the final picture, then runs an immediate queued follow-up", async () => {
    await beginCapture();
    expect((await bot()).tasks.find((task: any) => task.threadId === threadId).busy).toBe(true);
    const sent = await api("POST", `/api/bots/${botId}/messages`, { text: "FOLLOWUP_AFTER_SCREEN", threadId });
    expect(sent.status).toBe(202);
    expect(sent.body.queued).toBe(true);
    gate("capture.gate");
    await expect.poll(async () => (await bot()).busy, { timeout: 15_000 }).toBe(false);
    const messages = (await bot()).messages;
    // The follow-up runs in the conversation's warm engine, so its prompt may lead with the instructions that changed.
    expect(messages.some((message: any) => message.role === "bot" && typeof message.text === "string" &&
      withoutTurnClock(message.text).startsWith("reply to: ") && message.text.endsWith("FOLLOWUP_AFTER_SCREEN"))).toBe(true);
    expect(messages.some((message: any) => message.tool?.name?.includes("another thread is working"))).toBe(false);
    const screenIndex = messages.findIndex((message: any) => message.kind === "screen");
    expect(screenIndex).toBeGreaterThanOrEqual(0);
    expect(screenIndex).toBeLessThan(
      messages.findIndex((message: any) => message.text === "FOLLOWUP_AFTER_SCREEN"));
  }, 30_000);

  it("keeps the live preview but posts no closing picture when the bot only opened a page", async () => {
    writeFileSync(join(fixture, "tool.name"), "browser__agent_browser_open");
    gate("capture.gate");
    expect((await api("POST", `/api/bots/${botId}/messages`, { text: "LOOKUP_ONLY", threadId })).status).toBe(202);
    await expect.poll(() => existsSync(join(fixture, "provider.json")), { timeout: 10_000 }).toBe(true);
    const dump = JSON.parse(readFileSync(join(fixture, "provider.json"), "utf8"));
    expect((await api("POST", "/api/internal/browser/mcp", {
      method: "tools/call", params: { name: "agent_browser_open", arguments: { url: "https://example.com" } },
    }, dump.mcpConfig.mcpServers.browser.env.DMZ_MCP_TOKEN_BROWSER)).status).toBe(200);
    gate("tools.gate");
    await events.until((candidate) => candidate.kind === "screen" && candidate.threadId === threadId, 15_000);
    gate("finish.gate");
    await expect.poll(async () => (await bot()).busy, { timeout: 15_000 }).toBe(false);
    const messages = (await api("GET", `/api/threads/${threadId}/messages`)).body.messages;
    expect(messages.some((message: any) => message.tool?.name?.includes("agent_browser_open"))).toBe(true);
    expect(messages.some((message: any) => message.kind === "screen")).toBe(false);
  }, 30_000);

  it("sends the settled screenshot to live clients without its pixels; the image route serves them", async () => {
    await beginCapture();
    gate("capture.gate");
    const frame = await events.until((candidate) => candidate.kind === "message" &&
      candidate.threadId === threadId && candidate.message?.kind === "screen", 15_000);
    expect(frame.message).toMatchObject({ hasImage: true, mime: "image/jpeg" });
    expect(frame.message.png).toBeUndefined();
    expect(JSON.stringify(frame)).not.toContain("/9j/4AAQ");
    const image = await fixtureFetch(`${session.info.url}/api/threads/${threadId}/messages/${frame.message.id}/image`, {}, session.auth!);
    expect(image.status).toBe(200);
    expect(image.headers.get("content-type")).toBe("image/jpeg");
    expect(image.headers.get("cache-control")).toBe("private, no-store");
    // Compared as bytes: the fake Chrome's constant is not canonical base64 (no re-encoding gives it back).
    expect(Buffer.from(await image.arrayBuffer()).equals(Buffer.from(JPEG, "base64"))).toBe(true);
  }, 30_000);

  it("bounds capture settlement and discards a late frame after the thread is deleted", async () => {
    const sibling = await api("POST", `/api/bots/${botId}/tasks`, { title: "Keep bot" });
    expect(sibling.status).toBe(201);
    await beginCapture();
    expect((await api("DELETE", `/api/bots/${botId}/tasks/${threadId}`)).status).toBe(409);
    await expect.poll(async () => (await bot()).tasks.find((task: any) => task.threadId === threadId).busy,
      { timeout: 13_000 }).toBe(false);
    expect((await api("DELETE", `/api/bots/${botId}/tasks/${threadId}`)).status).toBe(200);
    gate("capture.gate");
    await expect.poll(() => existsSync(join(fixture, "capture.finished")), { timeout: 3_000 }).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 200));
    const db = new DatabaseSync(join(session.info.dataDir, "messages.db"), { readOnly: true });
    try {
      expect((db.prepare("SELECT COUNT(*) AS count FROM messages WHERE thread_id = ?").get(threadId) as { count: number }).count).toBe(0);
    } finally { db.close(); }
    expect((await api("GET", `/api/threads/${threadId}/messages`)).status).toBe(404);
    expect(events.frames.some((frame) => frame.kind === "screen" && frame.threadId === threadId)).toBe(false);
  }, 30_000);
});

// The box is mandatory (2026-12-14-27, ADR 0024 section 4): a server run from source where no sandbox can start still
// starts, refuses the bot whose AI is a program of its own, and keeps answering through a provider reached by API.
import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, mkdtempSync, openSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

import { launchVerificationServer, runControlDmz, verificationServerEnvironment } from "../scripts/control-dmz.ts";
import { removeTempDir, waitForExit } from "./testing/cleanup.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";

it.skipIf(process.platform === "win32")("starts without a sandbox, refuses a bot's own program with the reason, and answers by API", async () => {
  const bodies: Array<Record<string, any>> = [];
  const provider = createServer(async (request, response) => {
    if (request.url === "/v1/models") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ data: [{ id: "fixture/model" }] }));
      return;
    }
    if (request.method !== "POST") {
      response.writeHead(404).end();
      return;
    }
    let body = "";
    for await (const part of request) body += part.toString();
    bodies.push(JSON.parse(body));
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end('data: {"choices":[{"index":0,"delta":{"content":"By API."},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
  });
  await new Promise<void>((resolve) => provider.listen(0, "127.0.0.1", resolve));
  const address = provider.address() as { port: number };
  // A PATH with node alone: the server finds no bubblewrap, whatever this machine has installed.
  const onlyNode = mkdtempSync(join(tmpdir(), "dmz-no-bwrap-"));
  symlinkSync(process.execPath, join(onlyNode, "node"));
  const fixture = await launchVerificationServer(process.env);
  const { dataDir, url, logPath } = fixture.info;
  let restarted: ChildProcess | undefined;
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fixtureFetch(url + path, {
      method, headers: { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(30_000),
    }, fixture.auth!);
    const result = await response.json() as any;
    expect(response.ok, `${method} ${path}: ${JSON.stringify(result)}`).toBe(true);
    return result;
  };
  const control = (...args: string[]) => runControlDmz([...args], { env: fixture.auth!.env }) as Promise<any>;
  const answer = async (botId: string, threadId: string) => {
    expect((await control("send", "--bot", botId, "--task", threadId, "--text", "Say hello.")).success).toBe(true);
    await control("wait", "--bot", botId, "--task", threadId, "--timeout", "30");
    return JSON.stringify((await api("GET", `/api/threads/${threadId}/messages?limit=50`)).messages);
  };
  try {
    await waitForExit(fixture.child, { signal: "SIGTERM" });
    const configPath = join(dataDir, "config.json");
    const config = JSON.parse(readFileSync(configPath, "utf8"));
    config.instances.compatFixture = { driver: "openai-compat", displayName: "Compatible fixture", config: { url: `http://127.0.0.1:${address.port}/v1`, key: "fixture-key", tools: false } };
    writeFileSync(configPath, JSON.stringify(config));
    const env: NodeJS.ProcessEnv = { ...verificationServerEnvironment({}, dataDir, Number(new URL(url).port)), PATH: onlyNode };
    delete env.DMZ_BOT_BOX;
    const log = openSync(logPath, "a", 0o600);
    restarted = spawn(process.execPath, ["--experimental-strip-types", fileURLToPath(new URL("./index.ts", import.meta.url))], {
      cwd: fileURLToPath(new URL("..", import.meta.url)), env, stdio: ["ignore", log, log],
    });
    closeSync(log);
    await expect.poll(async () => {
      try { return (await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(1_000) })).ok; } catch { return false; }
    }, { timeout: 40_000 }).toBe(true);
    expect(readFileSync(logPath, "utf8")).toContain("bot box: it could not start (no-bwrap)");
    expect((await api("GET", "/api/config")).botSandbox).toEqual({ state: "refusing", reason: "no-bwrap", required: false, checks: null });

    const own = (await control("new-bot", "--name", "Own program")).bot;
    const refused = await answer(own.id, own.activeTaskId ?? own.threadId);
    expect(refused).toContain("requires the bots' sandbox, and it could not start: bubblewrap is not installed on this server");

    await api("POST", "/api/instances/compatFixture/refresh-models", {});
    const byApi = (await control("new-bot", "--name", "By API")).bot;
    const threadId = byApi.activeTaskId ?? byApi.threadId;
    await api("PATCH", `/api/bots/${byApi.id}/tasks/${threadId}`, { modelSelection: { instanceId: "compatFixture", model: "fixture/model" }, updateBotDefault: true });
    expect(await answer(byApi.id, threadId)).toContain("By API.");
    expect(bodies.some((body) => body.model === "fixture/model")).toBe(true);
  } finally {
    if (restarted) await waitForExit(restarted, { signal: "SIGTERM" });
    await fixture.close();
    provider.closeAllConnections();
    await new Promise<void>((resolve) => provider.close(() => resolve()));
    await removeTempDir(onlyNode);
  }
}, 120_000);

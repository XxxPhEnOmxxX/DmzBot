// Work an outside event started never leaves for a teammate on another server, however it was handed on; a routine's does.
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it } from "vitest";
import { launchVerificationServer } from "../scripts/control-dmz.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";
import { readHandoffs } from "./testing/handoff-rows.ts";

it("keeps webhook work on this server, directly and after a hand-off, while a routine still reaches the other server", async () => {
  const sent: string[] = [];
  const remote = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      sent.push(body);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ thread: `t-${sent.length}`, reply: "done" }));
    });
  });
  await new Promise<void>((ready) => remote.listen(0, "127.0.0.1", ready));
  const fixture = await launchVerificationServer(process.env);
  const { url, dataDir } = fixture.info;
  const call = async (method: string, path: string, body?: unknown, token?: string) => {
    const response = await fixtureFetch(url + path, {
      method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }, fixture.auth!);
    const value = await response.json() as any;
    expect(response.status, `${method} ${path}: ${JSON.stringify(value)}`).toBeLessThan(500);
    return value;
  };
  const token = async (threadId: string) => {
    let value = "";
    await expect.poll(() => {
      try { value = JSON.parse(readFileSync(join(dataDir, `${threadId}.json`), "utf8")).mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN; } catch { return false; }
      return Boolean(value);
    }, { timeout: 20_000 }).toBe(true);
    return value;
  };
  const finish = (threadId: string) => writeFileSync(join(dataDir, `${threadId}.gate`), "finish");
  const hand = async (threadId: string, botIds: string[], message: string) => call("POST", "/api/internal/coordinate-bots", { botIds, message }, await token(threadId));
  const runThread = async (runId: string) => {
    let threadId = "";
    await expect.poll(async () => (threadId = (await call("GET", "/api/routines")).runs.find((run: any) => run.id === runId)?.threadId ?? ""), { timeout: 20_000 }).not.toBe("");
    return threadId;
  };
  try {
    const bot = async (name: string) => (await call("POST", "/api/bots", { name, visibility: "everyone", modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } })).bot;
    const first = await bot("Intake"), second = await bot("Helper");
    const wrapper = join(dataDir, "outside-cli.mjs");
    writeFileSync(wrapper, [
      "#!/usr/bin/env node",
      'import { readFileSync } from "node:fs";',
      'import { join } from "node:path";',
      'const at = process.argv.indexOf("--mcp-config");',
      'const thread = at < 0 ? "probe" : JSON.parse(readFileSync(process.argv[at + 1], "utf8")).mcpServers?.agents?.env?.DMZ_THREAD_ID ?? "probe";',
      'process.env.FAKE_CLAUDE_MODE = thread === "probe" ? "happy" : "slow";',
      `process.env.FAKE_CLAUDE_SLOW_FINISH_GATE = join(${JSON.stringify(dataDir)}, thread + ".gate");`,
      `process.env.FAKE_CLAUDE_DUMP = join(${JSON.stringify(dataDir)}, thread + ".json");`,
      `await import(${JSON.stringify(pathToFileURL(join(process.cwd(), "server/testing/fake-claude-cli.ts")).href)});`,
    ].join("\n"), { mode: 0o700 });
    await call("PATCH", "/api/instances/claude", { cli: wrapper });
    await call("POST", "/api/remote-teammates", { name: "Faraway", address: `http://127.0.0.1:${(remote.address() as AddressInfo).port}`, botId: "b1", key: "bak_fixturekeyfixturekey" });

    const { webhook, credential } = await call("POST", "/api/webhooks", { name: "Leads", prompt: "Read the lead.", botId: first.id });
    await call("PATCH", `/api/webhooks/${webhook.id}`, { enabled: true, verificationPending: false });
    const fired = await fetch(credential.url, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "lead-1" }, body: JSON.stringify({ lead: "Ada" }) });
    const event = await runThread(((await fired.json()) as { runId: string }).runId);

    const direct = await hand(event, ["Faraway"], "Direct from the event.");
    expect(direct.receipts?.[0]?.detail ?? direct.error).toContain("outside event");

    const passed = await hand(event, [second.id], "Pass this to Faraway.");
    expect(passed.receipts).toHaveLength(1);
    let child = "";
    await expect.poll(() => (child = readHandoffs(dataDir).find((node) => node.botId === second.id && node.status === "running")?.threadId ?? ""), { timeout: 20_000 }).not.toBe("");
    const onward = await hand(child, ["Faraway"], "Onward from the event.");
    expect(onward.receipts?.[0]?.detail ?? onward.error).toContain("outside event");
    finish(child);
    finish(event);

    const { routine } = await call("POST", "/api/routines", { name: "Daily", prompt: "Ask Faraway.", botId: first.id, enabled: false, schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 } });
    const scheduled = await runThread((await call("POST", `/api/routines/${routine.id}/run`)).run.id);
    const ran = await hand(scheduled, ["Faraway"], "From the routine.");
    expect(ran.receipts?.[0]?.outcome).toBe("queued");
    await expect.poll(() => sent.length, { timeout: 20_000 }).toBe(1);
    expect(sent[0]).toContain("From the routine.");
    finish(scheduled);
  } finally {
    await fixture.close();
    remote.close();
  }
}, 120_000);

import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { PassThrough } from "node:stream";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";

import { BrowserEvidence } from "../browser-evidence.ts";
import type { StepContext } from "../browser-steps.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { forbiddenCommand } from "./cdp/testing/real-chrome.ts";
import { methodRefusal } from "./cdp/policy.ts";
import { BrowserService } from "./service.ts";
import { ServerSteps } from "./steps.ts";
import { FakeBackend, FakeChrome, type FakeDocument } from "./testing/fake-chrome.ts";

const folders: string[] = [];
const services: BrowserService[] = [];
afterEach(async () => { await Promise.all(services.splice(0).map((service) => service.closeAll())); });
afterAll(async () => { for (const folder of folders) await removeTempDir(folder); });

const FORM: FakeDocument = {
  title: "Sign in",
  text: "Sign in",
  elements: [
    { role: "textbox", name: "Email", selector: "#email", editable: true, value: "", box: [10, 60, 200, 30] },
    { role: "textbox", name: "Password", selector: "#pw", editable: true, value: "", secret: true, box: [10, 100, 200, 30] },
    { role: "button", name: "Go", selector: "#go", box: [10, 140, 80, 30] },
  ],
};

function setup(options: { botId?: string } = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-server-steps-"));
  folders.push(dataDir);
  const evidence = new BrowserEvidence({ root: join(dataDir, "evidence"), freeFloor: 0 });
  const backend = new FakeBackend(() => new FakeChrome({ documents: () => FORM }));
  const steps = new ServerSteps({ evidence });
  const service = new BrowserService({ dataDir, backend: () => backend, maxRunning: 4, idleMs: () => 600_000, takeoverMs: 200, steps });
  services.push(service);
  const target = { session: "bot-a", key: "bot:a" };
  const ctx = (threadId: string, record = true): StepContext => ({ botId: options.botId ?? "bot-a", botName: "Visitor", threadId, generation: "gen-00000001", turnId: () => "turn-1", record });
  const call = (name: string, args: Record<string, unknown>, on?: StepContext) =>
    service.agentRpc(target, "tools/call", { name, arguments: args }, undefined, on?.botId, on) as Promise<{ content: Array<{ type: string; text?: string }>; isError?: boolean }>;
  const text = (result: { content: Array<{ type: string; text?: string }> }) => result.content.map((part) => part.text ?? `[${part.type}]`).join("\n");
  return { dataDir, evidence, backend, service, target, ctx, call, text, steps };
}

describe("a recording bot's steps in the server's Chrome", () => {
  it("records a click with the engine's format and says so in the result", async () => {
    const { call, ctx, evidence, text } = setup();
    const alice = ctx("thread-alice");
    expect(text(await call("agent_browser_open", { url: "https://example.com/form" }, alice))).toMatch(/Recorded as step \d+\.$/u);
    const clicked = text(await call("agent_browser_click", { ref: "e3" }, alice));
    expect(clicked).toMatch(/Recorded as step \d+\.$/u);
    const listed = evidence.list("thread-alice").steps;
    expect(listed.map((step) => step.kind)).toEqual(["open", "click"]);
    expect(listed[1]).toMatchObject({
      v: 1, botId: "bot-a", botName: "Visitor", threadId: "thread-alice", generation: "gen-00000001", turnId: "turn-1", tool: "agent_browser_click",
      action: 'Clicked the "Go" button', ok: true, target: { selector: "e3", role: "button", name: "Go" }, page: { url: "https://example.com/form", title: "Sign in" },
    });
    expect(listed[1]!.marker).toMatchObject({ w: expect.any(Number), h: expect.any(Number) });
    expect(listed[1]!.image).toMatch(/^step-\d{6}\.jpg$/u);
    expect(evidence.imageFile("thread-alice", "gen-00000001", listed[1]!.image as string)).not.toBeNull();
  });

  it("says a failed action's step too, as ok false", async () => {
    const { call, ctx, evidence, text } = setup();
    const alice = ctx("thread-alice");
    await call("agent_browser_open", { url: "https://example.com/form" }, alice);
    const failed = await call("agent_browser_click", { selector: "#nowhere" }, alice);
    expect(failed.isError).toBe(true);
    expect(text(failed)).toMatch(/Recorded as step \d+\.$/u);
    expect(evidence.list("thread-alice").steps.at(-1)).toMatchObject({ kind: "click", ok: false });
  });

  it("records only the tools the engine records today, and the tab and navigation forms by their old names", async () => {
    const { call, ctx, evidence } = setup();
    const alice = ctx("thread-alice");
    await call("agent_browser_open", { url: "https://example.com/form" }, alice);
    for (const [name, args] of [["agent_browser_snapshot", {}], ["agent_browser_read", {}], ["agent_browser_screenshot", {}], ["agent_browser_status", {}], ["agent_browser_tabs", { action: "list" }], ["agent_browser_hover", { ref: "e3" }], ["agent_browser_wait", { ms: 1 }]] as const) {
      await call(name, { ...args }, alice);
    }
    await call("agent_browser_navigate", { action: "reload" }, alice);
    await call("agent_browser_tabs", { action: "new", url: "https://example.com/form" }, alice);
    await call("agent_browser_check", { ref: "e3", checked: false }, alice).catch(() => undefined);
    expect(evidence.list("thread-alice").steps.map((step) => step.kind)).toEqual(["open", "reload", "tab_new", "uncheck"]);
  });

  it("keeps one person's steps and pictures out of another's conversation on the same browser", async () => {
    const { call, ctx, evidence } = setup();
    const alice = ctx("thread-alice");
    const bob = ctx("thread-bob");
    await call("agent_browser_open", { url: "https://example.com/form" }, alice);
    await call("agent_browser_click", { ref: "e3" }, alice);
    await call("agent_browser_click", { ref: "e3" }, bob);
    const aliceSteps = evidence.list("thread-alice").steps;
    const bobSteps = evidence.list("thread-bob").steps;
    expect(aliceSteps.map((step) => step.kind)).toEqual(["open", "click"]);
    expect(bobSteps.map((step) => step.kind)).toEqual(["click"]);
    expect(bobSteps.every((step) => step.threadId === "thread-bob")).toBe(true);
    expect(evidence.list("thread-carol").steps).toEqual([]);
    const aliceImage = aliceSteps[1]!.image as string;
    expect(evidence.imageFile("thread-alice", "gen-00000001", aliceImage)).not.toBeNull();
    expect(evidence.imageFile("thread-bob", "gen-00000001", aliceImage)).toBeNull();
    expect(evidence.imageFile("thread-carol", "gen-00000001", aliceImage)).toBeNull();
    expect(readdirSync(join(evidence.root, "thread-bob", "gen-00000001")).filter((name) => aliceSteps.some((step) => step.image === name))).toEqual([]);
  });

  it("deletes with the conversation and exports the same tar the other engine's steps use", async () => {
    const { call, ctx, evidence } = setup();
    const alice = ctx("thread-alice");
    await call("agent_browser_open", { url: "https://example.com/form" }, alice);
    const out = new PassThrough();
    const chunks: Buffer[] = [];
    out.on("data", (chunk: Buffer) => chunks.push(chunk));
    await evidence.exportTar("thread-alice", out);
    expect(Buffer.concat(chunks).toString("latin1")).toContain("gen-00000001/step-");
    evidence.removeThread("thread-alice");
    expect(evidence.list("thread-alice").steps).toEqual([]);
  });
});

describe("what recording sends to Chrome", () => {
  it("sends only commands the anti-detection policy allows: no Runtime.enable, no Console, isolated-world evaluations", async () => {
    const { call, ctx, backend } = setup();
    const alice = ctx("thread-alice");
    await call("agent_browser_open", { url: "https://example.com/form" }, alice);
    await call("agent_browser_fill", { ref: "e1", text: "ada@example.com" }, alice);
    await call("agent_browser_press", { key: "Tab" }, alice);
    await call("agent_browser_click", { ref: "e3" }, alice);
    await call("agent_browser_scroll", { dy: 200 }, alice);
    await call("agent_browser_tabs", { action: "new" }, alice);
    await call("agent_browser_close", {}, alice);
    const sent = backend.chromes.flatMap((chrome) => chrome.sent);
    expect(sent.some((entry) => entry.method === "Page.captureScreenshot")).toBe(true);
    expect(sent.some((entry) => entry.method === "Runtime.evaluate" && typeof entry.params.contextId === "number")).toBe(true);
    expect(sent.filter((entry) => forbiddenCommand({ ...entry, pageWorld: false }))).toEqual([]);
    for (const entry of sent) {
      expect(methodRefusal(entry.sessionId === null ? "browser" : "page", entry.method, entry.params, {})).toBeNull();
    }
    expect(sent.filter((entry) => /^(Runtime\.enable|Runtime\.addBinding|Console\.)/u.test(entry.method))).toEqual([]);
  });

  it("with recording off, reads and captures nothing more than a call with no step context", async () => {
    const run = async (record: boolean | null) => {
      const { call, ctx, backend, evidence } = setup();
      const on = record === null ? undefined : ctx("thread-alice", record);
      await call("agent_browser_open", { url: "https://example.com/form" }, on);
      await call("agent_browser_fill", { ref: "e1", text: "ada" }, on);
      await call("agent_browser_click", { ref: "e3" }, on);
      const methods = backend.chromes.flatMap((chrome) => chrome.sent).map((entry) => entry.method);
      return { methods, steps: evidence.list("thread-alice").steps };
    };
    const without = await run(null);
    const off = await run(false);
    expect(off.methods).toEqual(without.methods);
    expect(off.steps).toEqual([]);
    expect((await run(true)).methods.length).toBeGreaterThan(without.methods.length);
  });
});

describe("secrets in a step", () => {
  it("masks what is typed into a password field in the step's text and keeps it out of the files", async () => {
    const { call, ctx, evidence, dataDir } = setup();
    const alice = ctx("thread-alice");
    await call("agent_browser_open", { url: "https://example.com/form" }, alice);
    await call("agent_browser_fill", { ref: "e2", text: "hunter2-correct-horse" }, alice);
    const step = evidence.list("thread-alice").steps.at(-1)!;
    expect(step.action).toBe('Filled the "Password" textbox with ••••');
    expect(step.verify).toMatchObject({ landed: true });
    const jsonl = readFileSync(join(dataDir, "evidence", "thread-alice", "gen-00000001", "steps.jsonl"), "utf8");
    expect(jsonl).not.toContain("hunter2");
  });

  it("records a saved sign-in without its values and takes no picture, nor one for a minute after a one-time code", async () => {
    const { service, target, ctx, call, evidence, dataDir } = setup();
    const alice = ctx("thread-alice");
    await call("agent_browser_open", { url: "https://example.com/form" }, alice);
    const outcome = await service.withSecretInput(target, async () => ({ ok: true, text: "Signed in to example.com.", host: "example.com", filled: ["username", "password", "code"] }), alice);
    expect(outcome.text).toMatch(/Recorded as step \d+\.$/u);
    const signIn = evidence.list("thread-alice").steps.at(-1)!;
    expect(signIn).toMatchObject({ tool: "fill_login", ok: true, image: null, imageSkipped: "no-screenshot" });
    expect(String(signIn.action)).toBe("Signed in with the saved login for example.com (username and password and one-time code)");
    await call("agent_browser_click", { ref: "e3" }, alice);
    expect(evidence.list("thread-alice").steps.at(-1)).toMatchObject({ kind: "click", image: null, imageSkipped: "code-recently-typed" });
    expect(readFileSync(join(dataDir, "evidence", "thread-alice", "gen-00000001", "steps.jsonl"), "utf8")).not.toMatch(/hunter|password":/u);
  });
});

describe("what recording costs per action", () => {
  it("adds a handful of commands to a call and no waiting: logged for the ledger", async () => {
    const commands = async (record: boolean) => {
      const { call, ctx, backend } = setup();
      const on = ctx("thread-alice", record);
      await call("agent_browser_open", { url: "https://example.com/form" }, on);
      const mark = backend.chrome.sent.length;
      const began = performance.now();
      await call("agent_browser_click", { ref: "e3" }, on);
      const ms = performance.now() - began;
      return { count: backend.chrome.sent.length - mark, ms };
    };
    const off = await commands(false);
    const on = await commands(true);
    console.log(`server steps cost per click: ${JSON.stringify({ commandsOff: off.count, commandsOn: on.count, extraCommands: on.count - off.count, msOff: Math.round(off.ms), msOn: Math.round(on.ms) })}`);
    expect(on.count - off.count).toBeLessThanOrEqual(10);
    expect(on.ms - off.ms).toBeLessThan(400);
  });
});

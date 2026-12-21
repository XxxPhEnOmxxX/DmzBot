// A span's name in the usage record is the tool's, never call text: no path, subagent objective, plan step or typed text.
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RuntimeEvent } from "../../shared/runtime-events.ts";
import { actionLine } from "../../shared/skill-burger/computer.ts";
import { workflowSchema } from "../../shared/skill-burger/format.ts";
import { createAcpDriver } from "../drivers/acp/core.ts";
import { museToolStart } from "../drivers/muse-code.ts";
import { createSkillBurgerRuns, RUN_PATH, type BurgerTurn, type StepEvent } from "../skill-burger/runs.ts";
import { saveWorkflowSkill } from "../skill-burger/store.ts";
import { dispatchRoutes } from "../routes/table.ts";
import { json, readBody } from "../harness/http.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { removeTempDir } from "../testing/cleanup.ts";
import { recordEvents } from "../testing/events.ts";
import { createTraceRecorder } from "./recorder.ts";
import { flushSpans, readSpans, spanDay, type ToolSpan } from "./spans.ts";

const FAKE_ACP = join(dirname(fileURLToPath(import.meta.url)), "..", "testing", "fake-acp-cli.ts");
const PATH = "/home/pessoa/segredo-sintetico/notas.md";

const AcmeDriver = createAcpDriver({
  driverKind: "acmeAgent", displayName: "Acme", defaultCli: "fake-acme", nativeSource: "test.acp", loginNote: "never reached",
  models: { default: "m-one", options: [{ id: "m-one", label: "One" }] },
  spawnArgs: () => [], pickAuthMethod: () => null, authFailure: "continue", isAuthenticated: () => true,
});

const dirs: string[] = [];
const scratch = () => {
  const dir = mkdtempSync(join(tmpdir(), "dmz-span-names-"));
  dirs.push(dir);
  return dir;
};
afterEach(async () => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) await removeTempDir(dir);
});

/** The names the usage record keeps for a turn's tool spans. */
async function spanNames(events: RuntimeEvent[], threadId: string, turnId: string): Promise<string[]> {
  const dataDir = scratch();
  const recorder = createTraceRecorder({ dataDir });
  for (const event of events) recorder.observe(event);
  recorder.observe({ eventId: "end", provider: events[0]!.provider, threadId, turnId, createdAt: new Date().toISOString(), type: "turn.completed", ok: true } as RuntimeEvent);
  await flushSpans(dataDir);
  const spans = await readSpans(dataDir, [spanDay(Date.now())], new Set([`${threadId}:${turnId}`]));
  return (spans.get(`${threadId}:${turnId}`) ?? []).filter((span): span is ToolSpan => span.kind === "tool").map((span) => span.name);
}

const published = (bodies: object[], provider = "claudeAgent") => bodies.map((body, index) => (
  { eventId: `e${index}`, provider, threadId: "t", turnId: "u", createdAt: new Date().toISOString(), itemType: "tool", ...body } as RuntimeEvent
));

describe("a span's name in the usage record", () => {
  it("is the tool's on an ACP agent, whose titles carry paths and plan steps", async () => {
    const script = join(scratch(), "script.json");
    writeFileSync(script, JSON.stringify({ "run it": [
      { tool: `Read ${PATH}`, call: { kind: "read", rawInput: { path: PATH } } },
      { tool: PATH, call: { rawInput: {} } },
      { tool: "mcp__agents__skill_read", call: { kind: "other", rawInput: { name: "dashboards" } } },
      { tool: "send_message", call: { kind: "other", rawInput: {} } },
      { tool: "linear.create_issue", call: { kind: "other", rawInput: { providerIdentifier: "linear", toolName: "create_issue", args: {} } } },
      { say: "done" },
    ] }));
    vi.stubEnv("FAKE_STREAM_SCRIPT", script);
    vi.stubEnv("FAKE_STREAM_CADENCE", "40:1");
    chmodSync(FAKE_ACP, 0o755);
    const instance = await AcmeDriver.create({
      instanceId: "acme-test", displayName: "Acme", environment: {}, enabled: true, config: { cli: FAKE_ACP, fullAuto: false },
    });
    const events = recordEvents(instance.adapter);
    try {
      const { turnId } = await instance.adapter.sendTurn({ threadId: "t-acp", text: "run it" });
      await events.until((event) => event.type === "turn.completed");

      // The chat still reads the engine's title.
      expect(events.events.find((event) => event.type === "item.started" && event.itemType === "tool")).toMatchObject({ title: `Read ${PATH}` });
      expect(await spanNames(events.events.filter((event) => event.type !== "turn.completed"), "t-acp", turnId))
        .toEqual(["read", "tool", "mcp__agents__skill_read", "send_message", "linear.create_issue"]);
    } finally {
      events.stop();
      await instance.dispose();
    }
  });

  it("is the tool's for a Muse subagent, which the chat titles with its objective", async () => {
    const start = museToolStart({ itemId: "i", kind: "subagent", status: "inProgress", objective: `Review ${PATH}` });
    expect(start.title).toBe(`Review ${PATH}`);
    expect(await spanNames(published([{ type: "item.started", itemId: "i", ...start }], "museAgent"), "t", "u")).toEqual(["subagent"]);
  });

  it("is the step's kind or the action's tool on a Skill Burger run, whose rows quote the typed text", async () => {
    const root = scratch();
    const typed = "senha-sintetica-123";
    const action = { tool: "type_text" as const, text: typed, app: { name: "TextEdit" } };
    const workflow = workflowSchema.parse({
      version: 1, summary: "Type it", args: {},
      steps: [{ id: "s1", kind: "computer", on: "yourComputer", label: `Type “${typed}”`, actions: [action] }],
    });
    saveWorkflowSkill({ workflow, origin: "bot", botIds: ["bot"], root });
    const runs = createSkillBurgerRuns({
      dataDir: root, root,
      executors: () => ({
        app: async () => ({ ok: true, output: "" }), shell: async () => ({ ok: true, output: "" }),
        browser: async () => ({ ok: true, output: "" }), file: async () => ({ ok: true, output: "" }),
        computer: async (input) => {
          input.action.started(0, actionLine(action, "yourComputer"));
          input.action.ended(0, true, "done");
          return { ok: true, output: { actions: 1 } };
        },
      }),
    });
    const events: StepEvent[] = [];
    const turn: BurgerTurn = { botId: "bot", threadId: "t", cwd: root, mayEditBurgers: true, internal: async () => ({ ok: false, body: {} }), publish: (event) => events.push(event) };
    const server = createServer(async (req, res) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (!await dispatchRoutes([runs.internalRoutes(turn)], { req, res, url, path: url.pathname, method: req.method ?? "GET", auth: {} as RequestAuth, json, readBody })) json(res, 404, {});
    });
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
    try {
      const answer = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${RUN_PATH}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "type-it" }) });
      expect(await answer.json()).toMatchObject({ ok: true, status: "ok" });
    } finally {
      server.close();
    }
    // The chat still reads the step's label and the action's line.
    expect(events.filter((event) => event.type === "item.started").map((event) => event.title))
      .toEqual([`Type “${typed}”`, actionLine(action, "yourComputer")]);
    expect(await spanNames(published(events), "t", "u")).toEqual(["computer", "type_text"]);
  });
});

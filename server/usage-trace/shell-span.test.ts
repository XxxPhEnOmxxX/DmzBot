import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RuntimeEvent } from "../../shared/runtime-events.ts";
import { createAcpDriver } from "../drivers/acp/core.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { useCodexTurns } from "../testing/codex-driver-turns.ts";
import { recordEvents } from "../testing/events.ts";
import { createTraceRecorder } from "./recorder.ts";
import { flushSpans, readSpans, spanDay, type ToolSpan } from "./spans.ts";

const COMMAND = "echo segredo";
const FAKE_ACP = join(dirname(fileURLToPath(import.meta.url)), "..", "testing", "fake-acp-cli.ts");

const AcmeDriver = createAcpDriver({
  driverKind: "acmeAgent", displayName: "Acme", defaultCli: "fake-acme", nativeSource: "test.acp", loginNote: "never reached",
  models: { default: "m-one", options: [{ id: "m-one", label: "One" }] },
  spawnArgs: () => [], pickAuthMethod: () => null, authFailure: "continue", isAuthenticated: () => true,
});

const dirs: string[] = [];
const scratch = () => {
  const dir = mkdtempSync(join(tmpdir(), "dmz-shell-span-"));
  dirs.push(dir);
  return dir;
};
afterEach(async () => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) await removeTempDir(dir);
});

/** The tool spans the usage record keeps for a turn made of these events. */
async function shellSpan(events: RuntimeEvent[], threadId: string, turnId: string, itemId: string): Promise<ToolSpan | undefined> {
  const dataDir = scratch();
  const recorder = createTraceRecorder({ dataDir });
  for (const event of events) recorder.observe(event);
  await flushSpans(dataDir);
  const spans = await readSpans(dataDir, [spanDay(Date.now())], new Set([`${threadId}:${turnId}`]));
  return spans.get(`${threadId}:${turnId}`)?.find((span): span is ToolSpan => span.kind === "tool" && span.id.endsWith(`:${itemId}`));
}

describe("a shell call's span in the usage record", () => {
  const fx = useCodexTurns();

  it("is named after the tool on Codex, while the chat still gets the command", async () => {
    vi.stubEnv("FAKE_CODEX_COMMAND", COMMAND);
    await fx.create();
    const { turnId } = await fx.instance.adapter.sendTurn({ threadId: "t-codex", text: "go" });
    await fx.recorder.until((event) => event.type === "turn.completed");

    expect(fx.recorder.events.find((event) => event.type === "item.started" && event.itemType === "tool"))
      .toMatchObject({ title: COMMAND, summary: COMMAND });
    expect((await shellSpan(fx.recorder.events, "t-codex", turnId, "i1"))?.name).toBe("shell");
  });

  it("is named after the tool on an ACP agent, while the chat still gets the command", async () => {
    const script = join(scratch(), "script.json");
    writeFileSync(script, JSON.stringify({ "run it": [{ tool: COMMAND }, { say: "done" }] }));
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

      expect(events.events.find((event) => event.type === "item.started" && event.itemType === "tool"))
        .toMatchObject({ title: COMMAND, summary: COMMAND });
      expect((await shellSpan(events.events, "t-acp", turnId, "script-tool-1"))?.name).toBe("shell");
    } finally {
      events.stop();
      await instance.dispose();
    }
  });
});

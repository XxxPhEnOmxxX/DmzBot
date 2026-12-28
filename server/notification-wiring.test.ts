// A generic `done` frame for the same failure would make two desktop notifications, so the marker PATCH below is an ordering barrier.
import { spawn, type ChildProcess } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { removeTempDir, waitForExit } from "./testing/cleanup.ts";
import { serverModeEnvironment } from "./testing/fixture-fetch.ts";
import { seedOwner, type FixtureOwner } from "./testing/server-fixture.ts";
import { openSse } from "./testing/sse.ts";
import { freePortBlock } from "./testing/ports.ts";
import { SERVER_READY_MS } from "./testing/server-ready.ts";

const SERVER_DIR = dirname(fileURLToPath(import.meta.url));
const FAKE_CLI = join(SERVER_DIR, "testing", "fake-acp-cli.ts");
const PORT = await freePortBlock([0, 1], 18800, 10_000);
const WEBHOOK_PORT = await freePortBlock([0], 28900, 3_800);
const BASE = `http://127.0.0.1:${PORT}`;
const posixOnly = describe.skipIf(process.platform === "win32");

let child: ChildProcess;
let home: string;
let stderr = "";

interface BotPatchBody {
  name?: string;
  notifications?: boolean;
  modelSelection?: { instanceId: string; model: string };
}

interface RoutineBody {
  name: string;
  prompt: string;
  botId: string;
  runOn: "computer";
  schedule: { type: "once"; at: number };
}

let owner: FixtureOwner;
const api = async (
  method: string,
  path: string,
  body?: BotPatchBody | RoutineBody | { name: string },
): Promise<{ status: number; body: any }> => owner.api(method, path, body);

posixOnly("routine failure notification wiring", () => {
  beforeAll(async () => {
    chmodSync(FAKE_CLI, 0o755);
    home = mkdtempSync(join(tmpdir(), "dmz-notifications-e2e-"));
    mkdirSync(join(home, ".dmzbot"), { recursive: true });
    writeFileSync(
      join(home, ".dmzbot", "config.json"),
      JSON.stringify({
        instances: {
          grok: {
            driver: "customAcp",
            // a partial answer before failing: with a non-empty reply only the routine-failed/done dedup suppresses the generic done
            environment: { FAKE_ACP_MODELS: "fake-model", FAKE_ACP_MODE: "fail-after-text" },
            config: { cli: FAKE_CLI, fullAuto: false },
          },
        },
      }),
    );

    const env: NodeJS.ProcessEnv = {
      ...(process.env.NODE_COMPILE_CACHE ? { NODE_COMPILE_CACHE: process.env.NODE_COMPILE_CACHE } : {}),
      HOME: home,
      USERPROFILE: home,
      DMZ_PORT: String(PORT),
      DMZ_WEBHOOK_PORT: String(WEBHOOK_PORT),
      ...serverModeEnvironment(process.env),
      };
    if (process.env.PATH) env.PATH = process.env.PATH;
    if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;

    child = spawn(process.execPath, [join(SERVER_DIR, "index.ts")], {
      cwd: join(SERVER_DIR, ".."),
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stderr!.on("data", (chunk) => (stderr += chunk));

    const deadline = Date.now() + SERVER_READY_MS;
    for (;;) {
      try {
        if ((await fetch(`${BASE}/api/health`)).ok) break;
      } catch {
      }
      if (Date.now() > deadline) throw new Error(`server never came up. stderr:\n${stderr}`);
      if (child.exitCode !== null) throw new Error(`server exited ${child.exitCode}. stderr:\n${stderr}`);
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    owner = seedOwner(join(home, ".dmzbot"), BASE);
  }, 120_000);

  afterAll(async () => {
    await waitForExit(child, { signal: "SIGTERM" });
    await removeTempDir(home);
  });

  it(
    "emits one routine-failed notification linking the chat that says the run failed, and no generic done notification",
    async () => {
      // The starter bot is nobody's in server mode, and so are its conversations: the owner asks for a bot of their own.
      const bot = (await api("POST", "/api/bots", { name: "Own scout" })).body.bot;
      expect(
        (
          await api("PATCH", `/api/bots/${bot.id}`, {
            name: "Routine Scout",
            notifications: true,
            modelSelection: { instanceId: "grok", model: "fake-model" },
          })
        ).status,
      ).toBe(200);

      const created = await api("POST", "/api/routines", {
        name: "Broken nightly report",
        prompt: "Prepare the report",
        botId: bot.id,
        runOn: "computer",
        schedule: { type: "once", at: Date.now() + 60_000 },
      });
      expect(created.status).toBe(201);

      const stream = await openSse(`${BASE}/api/events`, {}, { as: owner.auth });
      try {
        await stream.until((frame) => frame.kind === "hello");
        const launched = await api("POST", `/api/routines/${created.body.routine.id}/run`);
        expect(launched.status).toBe(201);

        const frame = await stream.until(
          (candidate) =>
            candidate.kind === "notify" &&
            candidate.notification?.kind === "routine-failed" &&
            candidate.notification?.botId === bot.id,
          30_000,
        );
        expect(frame.notification).toMatchObject({
          kind: "routine-failed",
          botId: bot.id,
          title: "Routine Scout's routine failed",
        });
        expect(frame.notification.threadId).toBe(bot.threadId);
        expect(frame.notification.body).toContain("Broken nightly report");

        const receipts = await api("GET", "/api/routines");
        const receipt = receipts.body.runs.find((run: { id: string }) => run.id === launched.body.run.id);
        expect(receipt).toMatchObject({
          status: "failed",
          botId: bot.id,
          resultsThreadId: frame.notification.threadId,
        });
        expect(receipt.threadId).not.toBe(frame.notification.threadId);
        const report = await api("GET", `/api/threads/${frame.notification.threadId}/messages?limit=20`);
        expect(report.status).toBe(200);
        expect(report.body.messages.find((message: any) => message.automation?.runId === receipt.id)).toMatchObject({
          kind: "text", text: expect.stringMatching(/^This run didn't finish: /), automation: { failed: true, executionThreadId: receipt.threadId },
        });
        const currentBot = (await api("GET", "/api/bots")).body.bots.find((candidate: any) => candidate.id === bot.id);
        expect(currentBot.tasks.find((task: any) => task.threadId === receipt.resultsThreadId).routineRunId).toBeUndefined();
        expect(currentBot.tasks.find((task: any) => task.threadId === receipt.threadId))
          .toMatchObject({ routineRunId: receipt.id, unread: false });

        expect((await api("PATCH", `/api/bots/${bot.id}`, { name: "Failure observed" })).status).toBe(200);
        await stream.until(
          (candidate) => candidate.kind === "bot" && candidate.bot?.id === bot.id && candidate.bot?.name === "Failure observed",
        );

        expect(
          stream.frames
            .filter(
              (candidate) =>
                candidate.kind === "notify" && candidate.notification?.botId === bot.id,
            )
            .map((candidate) => candidate.notification.kind),
        ).toEqual(["routine-failed"]);
      } finally {
        stream.close();
        await api("DELETE", `/api/routines/${created.body.routine.id}`);
      }
    },
    60_000,
  );
});

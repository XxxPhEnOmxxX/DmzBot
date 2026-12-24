// An engine that gets its key in the ACP `authenticate` request holds a key that is not the broker's: in server mode its
// process is refused (ADR 0012, item 4.1; 2026-12-24-31). The real drivers on a fake SDK and a fake CLI, fake values.
// box.wrap runs the real server-mode box to decide, then lets the fake engine run unboxed, so nothing needs bubblewrap.
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BOX_BROKER_PORT, BoxRunner, botBox } from "../../bot-box/box.ts";
import { ensureDirs } from "../../config.ts";
import { isCredentialEnvName } from "../../credential-declaration.ts";
import type { ProviderInstance } from "../../contracts.ts";
import { removeTempDir } from "../../testing/cleanup.ts";
import { recordEvents } from "../../testing/events.ts";
import { GrokBuildDriver } from "../grok-build/driver.ts";
import { DevinAgentDriver, resolveDevinModels } from "./devin.ts";

/** What the person reads. */
const REFUSAL = "does not work on this isolated server until the server protects its key";

const TESTING = join(dirname(fileURLToPath(import.meta.url)), "../../testing");

let scratch: string;
let instance: ProviderInstance | undefined;

beforeEach(() => {
  // The test process's own credentials must neither reach an engine nor be the reason a spawn is refused.
  for (const name of Object.keys(process.env)) if (isCredentialEnvName(name)) vi.stubEnv(name, undefined);
  ensureDirs();
  scratch = mkdtempSync(join(tmpdir(), "dmz-protocol-credential-"));
  const dataDir = join(scratch, "data");
  mkdirSync(join(dataDir, "box"), { recursive: true });
  const runner = new BoxRunner({
    bwrap: "/usr/bin/bwrap", bridge: { socat: null, bridgeScript: "/app/box-bridge.js", node: process.execPath },
    setup: { dataDir, home: scratch, codeRoots: [], engineRoots: [], bridges: [] },
    denyEnv: new Set(), serverMode: true,
    broker: { port: BOX_BROKER_PORT, mintForProcess: () => ({ token: `dmz_t0_${randomBytes(24).toString("hex")}` }), revoke: () => {} },
  });
  vi.spyOn(botBox, "wrap").mockImplementation((request) => { runner.wrap(request).release(); return null; });
});

afterEach(async () => {
  await instance?.dispose();
  instance = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await removeTempDir(scratch);
});

describe("a key delivered by the ACP authenticate, in server mode", () => {
  it("Grok Build's process is not started, and no key reaches it", async () => {
    vi.stubEnv("DMZ_GROK_BUILD_TEST_SDK", join(TESTING, "fake-cursor-sdk.ts"));
    vi.stubGlobal("fetch", async (url: string) => new Response(JSON.stringify(String(url).endsWith("/v1/me")
      ? { apiKeyName: "DmzBot", createdAt: "2026-12-01", userEmail: "paid@example.com" }
      : { items: [{ id: "composer-2.5", displayName: "Composer 2.5" }] }), { status: 200 }));
    const log = join(scratch, "sdk.jsonl");
    instance = await GrokBuildDriver.create({
      instanceId: "grok-build-protocol", displayName: undefined, enabled: true,
      environment: { HOME: scratch, DMZBOT_PROBE_LOCAL_INJECT: "0", FAKE_GROK_BUILD_LOG: log, CURSOR_API_KEY: "fake-key-7f3a" },
      config: GrokBuildDriver.decodeConfig({}),
    });
    const recorder = recordEvents(instance.adapter);
    try {
      const sent = await instance.adapter.sendTurn({ threadId: "thread-1", text: "hi", cwd: scratch, approvalMode: "full", model: "composer-2.5" })
        .then(async ({ turnId }) => recorder.until((event) => event.turnId === turnId && event.type === "turn.completed", 20_000))
        .catch((error: unknown) => error);
      const used = existsSync(log) && readFileSync(log, "utf8").includes("\"keyEnd\":\"7f3a\"");
      expect({ keyReachedTheEngine: used, refused: JSON.stringify(sent instanceof Error ? sent.message : sent).includes(REFUSAL) || JSON.stringify(recorder.events).includes(REFUSAL) })
        .toEqual({ keyReachedTheEngine: false, refused: true });
    } finally {
      recorder.stop();
    }
  });

  /** A fake Devin CLI: what it is sent in `authenticate` is left in `sent`. */
  function devin() {
    const cli = join(scratch, "devin"), dump = join(scratch, "dump");
    writeFileSync(cli, `#!/bin/sh\nexport FAKE_ACP_DUMP='${dump}'\nexport FAKE_ACP_AUTH_METHOD=devin-browser\nexec '${process.execPath}' '${join(TESTING, "fake-acp-cli.ts")}' "$@"\n`);
    chmodSync(cli, 0o755);
    const sent = `${dump}.authenticate.json`;
    return { cli, keyReachedTheEngine: () => existsSync(sent) && readFileSync(sent, "utf8").includes("fake-key") };
  }

  const createDevin = async (cli: string) => {
    vi.stubEnv("WINDSURF_API_KEY", "fake-key");
    instance = await DevinAgentDriver.create({
      instanceId: "devin-protocol", displayName: undefined, enabled: true,
      environment: { HOME: scratch, DMZBOT_PROBE_LOCAL_INJECT: "0" },
      config: DevinAgentDriver.decodeConfig({ cli }),
    });
    return instance;
  };

  const failureOf = (error: unknown) => (error instanceof Error ? error.message : JSON.stringify(error));

  it("Devin's turn is refused before the key from the server's environment reaches the CLI", async () => {
    const fake = devin(), devinInstance = await createDevin(fake.cli);
    const recorder = recordEvents(devinInstance.adapter);
    try {
      const done = await devinInstance.adapter.sendTurn({ threadId: "thread-1", text: "hi", cwd: scratch, approvalMode: "full" })
        .then(async ({ turnId }) => recorder.until((event) => event.turnId === turnId && event.type === "turn.completed", 20_000))
        .catch((error: unknown) => error);
      expect({ keyReachedTheEngine: fake.keyReachedTheEngine(), refused: failureOf(done).includes(REFUSAL) || JSON.stringify(recorder.events).includes(REFUSAL) })
        .toEqual({ keyReachedTheEngine: false, refused: true });
    } finally {
      recorder.stop();
    }
  });

  it("Devin's background call is refused the same way", async () => {
    const fake = devin(), devinInstance = await createDevin(fake.cli);
    const answer = await devinInstance.generateMemoryText!("hi").catch((error: unknown) => error);
    expect({ keyReachedTheEngine: fake.keyReachedTheEngine(), refused: failureOf(answer).includes(REFUSAL) })
      .toEqual({ keyReachedTheEngine: false, refused: true });
  });

  it("Devin's model list is refused before the key from the server's environment reaches the CLI", async () => {
    vi.stubEnv("WINDSURF_API_KEY", "fake-key");
    const fake = devin();
    const listed = await resolveDevinModels({ PATH: process.env.PATH, HOME: scratch, WINDSURF_API_KEY: "fake-key" }, { cli: fake.cli }).catch((error: unknown) => error);
    expect({ keyReachedTheEngine: fake.keyReachedTheEngine(), refused: failureOf(listed).includes(REFUSAL) })
      .toEqual({ keyReachedTheEngine: false, refused: true });
  });
});

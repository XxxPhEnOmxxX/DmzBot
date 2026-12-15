// The start refusal against the real box and broker, where they can run: Linux with an unprivileged bubblewrap (the
// GitHub Actions runner). Elsewhere the suite says so and skips; the unit test (server-mode-box.test.ts) injects them.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { mustPassFailures } from "../../shared/bot-sandbox.ts";
import { BOX_BRIDGE_SCRIPT, writeSeccompFile } from "./box.ts";
import { openCredentialBroker } from "./broker.ts";
import { detectBox } from "./detect.ts";
import { runBoxSelfCheck } from "./self-check.ts";
import { serverModeBoxEnv, serverModeBoxRefusal } from "./server-mode-box.ts";

const env: NodeJS.ProcessEnv = { ...process.env, DMZ_MODE: "server" };
delete env.DMZ_BOT_BOX;
const detection = detectBox({ env: serverModeBoxEnv(env) });
const available = detection.box === "bwrap" && detection.tools !== null;
const root = mkdtempSync(join(tmpdir(), "dmz-server-box-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe.skipIf(!available)(`server mode on the real box (${available ? "bubblewrap works here" : `skipped: ${detection.reason}`})`, () => {
  const selfTest = async () => {
    const result = await runBoxSelfCheck({
      bwrap: detection.tools!.bwrap, bridge: { socat: detection.tools!.socat, bridgeScript: BOX_BRIDGE_SCRIPT, node: process.execPath },
      root, denyEnv: new Set(["COMPOSIO_API_KEY"]), publicTarget: null, timeoutMs: 90_000,
      seccompFile: writeSeccompFile(root), nestedUserns: true,
    });
    return !result.error && mustPassFailures(result.failed).length === 0;
  };
  const openBroker = () => openCredentialBroker({ socketPath: join(root, "server-broker.sock") });

  it("starts with no DMZ_BOT_BOX: server mode takes the box as required, and the box, its self-check and the broker pass", async () => {
    expect(await serverModeBoxRefusal({ platform: process.platform, env, argv: [], detect: () => detectBox({ env: serverModeBoxEnv(env) }), selfTest, openBroker })).toBeNull();
  }, 120_000);

  it("refuses DMZ_BOT_BOX=0 on the same machine", async () => {
    const off = { ...env, DMZ_BOT_BOX: "0" };
    expect(await serverModeBoxRefusal({ platform: process.platform, env: off, argv: [], detect: () => detectBox({ env: serverModeBoxEnv(off) }), selfTest, openBroker }))
      .toMatchObject({ code: "not-required" });
  });
});

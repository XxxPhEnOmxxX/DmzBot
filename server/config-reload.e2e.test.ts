import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { launchVerificationServer, type VerificationServer } from "../scripts/control-dmz.ts";

describe("Reload Settings on SIGHUP", () => {
  let fixture: VerificationServer;
  const SECRET = "sk-e2e-never-shown-77";
  const file = () => join(fixture.info.dataDir, "config.json");
  const saved = () => { try { return JSON.parse(readFileSync(file(), "utf8")) as Record<string, unknown>; } catch { return {}; } };

  beforeAll(async () => {
    fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, { serverMode: true });
  });
  afterAll(async () => {
    await fixture?.close();
  });

  it.skipIf(process.platform === "win32")("reloads safe config.json edits on SIGHUP without restarting the server process", async () => {
    writeFileSync(file(), JSON.stringify({ ...saved(), everyBotRules: "Answer via SIGHUP." }, null, 2));
    process.kill(fixture.info.pid, "SIGHUP");
    let config: Record<string, unknown> = {};
    for (const deadline = Date.now() + 5_000; Date.now() < deadline; await new Promise((r) => setTimeout(r, 50))) {
      config = (await fixture.api!("GET", "/api/config")).body;
      if (config.everyBotRules === "Answer via SIGHUP.") break;
    }
    expect(config.everyBotRules).toBe("Answer via SIGHUP.");
    expect(fixture.child.exitCode).toBeNull();

    const good = readFileSync(file(), "utf8");
    writeFileSync(file(), good.replace('"everyBotRules"', `"anthropic": { "key": "${SECRET}" }\n  "everyBotRules"`));
    process.kill(fixture.info.pid, "SIGHUP");
    let logText = "";
    for (const deadline = Date.now() + 5_000; Date.now() < deadline; await new Promise((r) => setTimeout(r, 50))) {
      logText = readFileSync(fixture.info.logPath, "utf8");
      if (logText.includes("config: reload ignored")) break;
    }
    expect(logText).toContain("config: reload ignored (json:");
    expect(logText).not.toContain(SECRET);
    expect((await fixture.api!("GET", "/api/config")).body.everyBotRules).toBe("Answer via SIGHUP.");
    expect(fixture.child.exitCode).toBeNull();
    writeFileSync(file(), good);
  });
});

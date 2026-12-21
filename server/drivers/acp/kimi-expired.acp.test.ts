// A Kimi turn through the ACP runtime with a fake agent, once its stored sign-in was refused: the turn ends signed out
// with the expired line, not as an empty reply.
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ensureDirs } from "../../config.ts";
import type { ProviderInstance } from "../../contracts.ts";
import { engineHomes } from "../../engine-homes/engine-homes.ts";
import { audienceHome, homedSpawn } from "../../engine-homes/layout.ts";
import { recordEvents } from "../../testing/events.ts";
import { KimiAgentDriver } from "./kimi.ts";

const FAKE_CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "testing", "fake-acp-cli.ts");
let scratch = "", instance: ProviderInstance | null = null;

beforeEach(() => {
  ensureDirs();
  chmodSync(FAKE_CLI, 0o755);
  scratch = mkdtempSync(join(tmpdir(), "dmz-kimi-acp-"));
  process.env.FAKE_ACP_MODE = "empty-reply";
});
afterEach(async () => {
  delete process.env.FAKE_ACP_MODE;
  await instance?.dispose?.();
  instance = null;
  rmSync(scratch, { recursive: true, force: true });
});

const turn = async (token: { access_token: string; refresh_token: string } | null) => {
  if (token) {
    mkdirSync(join(scratch, "credentials"), { recursive: true });
    writeFileSync(join(scratch, "credentials", "kimi-code.json"), JSON.stringify(token));
  }
  instance = await KimiAgentDriver.create({ instanceId: "kimi-test", displayName: "Kimi", environment: { KIMI_CODE_HOME: scratch }, enabled: true, config: { cli: FAKE_CLI, fullAuto: false } });
  const recorder = recordEvents(instance.adapter);
  await instance.adapter.sendTurn({ threadId: "t-kimi", text: "go" });
  const done = await recorder.until((e) => e.type === "turn.completed");
  return { done, error: recorder.events.find((e) => e.type === "runtime.error") };
};

describe.skipIf(process.platform === "win32")("a Kimi turn that ends with nothing said", () => {
  it("is the expired sign-in, signed out, once kimi-code marked its sign-in refused", async () => {
    const { done, error } = await turn({ access_token: "", refresh_token: "" });
    expect(done).toMatchObject({ ok: false, stopReason: "auth_required" });
    expect(error).toMatchObject({ message: "Kimi's sign-in has expired. Sign in again in Settings → AI.", text: { key: "chat.notice.kimiSignInExpired" }, setup: true });
  });

  it("is the expired sign-in when kimi-code refuses the session with auth_required", async () => {
    process.env.FAKE_ACP_MODE = "auth-required";
    const { done, error } = await turn({ access_token: "at-1", refresh_token: "rt-1" });
    expect(done).toMatchObject({ ok: false, stopReason: "auth_required" });
    expect(error).toMatchObject({ message: "Kimi's sign-in has expired. Sign in again in Settings → AI.", setup: true });
  });

  it.each([["while its sign-in holds", { access_token: "at-1", refresh_token: "rt-1" }], ["when it was never signed in", null]] as const)(
    "is still an empty reply %s", async (_case, token) => {
      const { done, error } = await turn(token);
      expect(done).toMatchObject({ ok: false, stopReason: "empty_turn" });
      expect(error).toMatchObject({ text: { key: "chat.notice.acpEmpty", params: { provider: "Kimi" } } });
    });

  // The audience's credentials folder is a link to the server's (sign-ins.ts), so the server's own path shows the refusal.
  it.each([["in the server's HOME", ".kimi-code"], ["in a named folder outside it", "../kimi-named"]])(
    "is the expired sign-in on a Team Cloud when kimi-code marks it refused in its engine home, its folder %s", async (_case, folder) => {
      const serverHome = join(scratch, "home"), dataDir = join(scratch, "data"), kimiHome = join(serverHome, folder);
      mkdirSync(join(kimiHome, "credentials"), { recursive: true });
      mkdirSync(serverHome, { recursive: true });
      writeFileSync(join(kimiHome, "credentials", "kimi-code.json"), JSON.stringify({ access_token: "at-1", refresh_token: "rt-1" }));
      const environment = { HOME: serverHome, KIMI_CODE_HOME: kimiHome };
      engineHomes.start({ dataDir, serverHome, audienceOf: () => "team", threads: () => [], log: () => {} });
      try {
        instance = await KimiAgentDriver.create({ instanceId: "kimi-test", displayName: "Kimi", environment, enabled: true, config: { cli: FAKE_CLI, fullAuto: false } });
        const recorder = recordEvents(instance.adapter);
        const ask = async () => {
          const { turnId } = await engineHomes.within("t-kimi", () => instance!.adapter.sendTurn({ threadId: "t-kimi", text: "go" }));
          return recorder.until((e) => e.type === "turn.completed" && e.turnId === turnId);
        };
        expect(await ask()).toMatchObject({ ok: false, stopReason: "empty_turn" });
        const credentials = join(homedSpawn(environment, { dataDir, serverHome, home: audienceHome(dataDir, "team") }).env.KIMI_CODE_HOME!, "credentials");
        expect(credentials.startsWith(audienceHome(dataDir, "team"))).toBe(true);
        expect(lstatSync(credentials).isSymbolicLink()).toBe(true);
        // As kimi-code 2.5.2 writes it: a new file renamed over the old one.
        writeFileSync(join(credentials, "kimi-code.json.tmp"), JSON.stringify({ access_token: "", refresh_token: "" }));
        renameSync(join(credentials, "kimi-code.json.tmp"), join(credentials, "kimi-code.json"));
        expect(await ask()).toMatchObject({ ok: false, stopReason: "auth_required" });
      } finally {
        engineHomes.stop();
      }
    });
});

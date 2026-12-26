import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { botBox } from "../bot-box/box.ts";
import { createProviderRefusalsHost, type ProviderRefusalsHostDeps } from "./provider-refusals-host.ts";

let home = "";
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); if (home) rmSync(home, { recursive: true, force: true }); });

describe.skipIf(process.platform === "win32")("a Claude kept from running by a sign-in file on the server", () => {
  const host = () => createProviderRefusalsHost({
    dataDir: join(home, ".dmzbot"), instances: () => ({ claude: { driver: "claudeAgent", config: {} }, grok: { driver: "grokAgent", config: {} }, opencode: { driver: "opencodeGo", config: {} } }),
    engineName: () => "Claude", registry: { refuses: () => {} },
  } as unknown as ProviderRefusalsHostDeps);

  it("says which file and what to do, in the turn's refusal and in the log at start", () => {
    home = mkdtempSync(join(tmpdir(), "dmz-login-file-"));
    vi.stubEnv("HOME", home);
    mkdirSync(join(home, ".claude"), { recursive: true });
    writeFileSync(join(home, ".claude", ".credentials.json"), "{}");
    vi.spyOn(botBox, "enabled").mockReturnValue(true);
    const warned: string[] = [];
    vi.spyOn(console, "warn").mockImplementation((line: string) => { warned.push(line); });

    const refused = host().refusalOfChoice("claude")!;
    expect(refused.errorKey).toBe("serverError.providers.claudeLoginFile");
    expect(refused.error).toContain("~/.claude/.credentials.json");
    expect(refused.error).toMatch(/remove or rename that file, then save the Claude token in Settings → AI → Providers/i);
    host().logBlocked();
    expect(warned).toEqual([expect.stringMatching(/claude.*~\/\.claude\/\.credentials\.json.*remove or rename it, then save the Claude token/i)]);
  });

  it("asks no Claude token of another engine its own sign-in file keeps from running", () => {
    home = mkdtempSync(join(tmpdir(), "dmz-login-file-"));
    vi.stubEnv("HOME", home);
    mkdirSync(join(home, ".local", "share", "opencode"), { recursive: true });
    writeFileSync(join(home, ".local", "share", "opencode", "auth.json"), "{}");
    vi.spyOn(botBox, "enabled").mockReturnValue(true);

    const refused = host().refusalOfChoice("opencode")!;
    expect(refused.errorKey).toBe("serverError.providers.loginFile");
    expect(refused.error).not.toMatch(/token/i);
  });
});

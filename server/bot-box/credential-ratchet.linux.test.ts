// The refusal at process creation as the server's box runs it: BotBox opens its gates and broker on unix sockets, which
// Windows refuses at a file path, so this runs where the box does (the CI's Linux job; macOS too). The portable half of
// the ratchet is credential-ratchet.test.ts.
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { CREDENTIAL_VAULT_FOLDER } from "../credential-declaration.ts";
import { BotBox } from "./box.ts";
import { CredentialRefusedError } from "./brokered-spawn.ts";

const detect = () => ({ box: "bwrap" as const, reason: null, tools: { bwrap: "/usr/bin/bwrap", socat: null } });

describe.skipIf(process.platform === "win32")("BotBox refuses a process that would hold a credential, in server mode only", () => {
  const dirs: string[] = [];
  const boxes: BotBox[] = [];
  afterEach(async () => {
    for (const box of boxes.splice(0)) await box.stop();
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });
  const temp = () => { const dir = mkdtempSync(join(tmpdir(), "dmz-box-ratchet-")); dirs.push(dir); return dir; };
  const started = async (env: Record<string, string>) => {
    const box = new BotBox();
    boxes.push(box);
    await box.start({ dataDir: temp(), home: temp(), port: 8799, denyEnv: new Set(), env, log: () => {}, detect });
    return box;
  };
  const minted = randomBytes(24).toString("hex");

  it("server mode: a box that would show the provider credentials is refused", async () => {
    const box = new BotBox(), dataDir = temp();
    boxes.push(box);
    await box.start({ dataDir, home: temp(), port: 8799, denyEnv: new Set(), env: { DMZ_BOT_BOX: "required" }, log: () => {}, detect });
    mkdirSync(join(dataDir, CREDENTIAL_VAULT_FOLDER), { recursive: true });
    expect(() => box.wrap({ command: "engine", args: [], cwd: join(dataDir, "providers"), env: {} })).toThrow(CredentialRefusedError);
  });

  it("server mode: the phone's token, a raw key and a bearer the turn did not mint are refused, and the minted one passes", async () => {
    const box = await started({ DMZ_BOT_BOX: "required" });
    expect(() => box.wrap({ command: "engine", args: [], env: { DMZ_PHONE_TOKEN: minted } })).toThrow(CredentialRefusedError);
    expect(() => box.wrap({ command: "engine", args: [], env: { XAI_API_KEY: "xai-test" }, allowEnv: ["XAI_API_KEY"] })).toThrow(CredentialRefusedError);
    expect(box.wrap({ command: "engine", args: [], env: { DMZ_COMMS_TOKEN: randomBytes(24).toString("hex") } })).not.toBeNull();
    box.trustTurnBearers((value) => value === minted);
    expect(() => box.wrap({ command: "engine", args: [], env: { DMZ_COMMS_TOKEN: randomBytes(24).toString("hex") } })).toThrow(CredentialRefusedError);
    expect(box.wrap({ command: "engine", args: [], env: { DMZ_COMMS_TOKEN: minted } })?.env.DMZ_COMMS_TOKEN).toBe(minted);
    // The refusal counts no boxed spawn.
    expect(box.report().boxed).toBe(2);
  });

  it("the lookup given before the box starts holds once it does", async () => {
    const box = new BotBox();
    boxes.push(box);
    box.trustTurnBearers((value) => value === minted);
    await box.start({ dataDir: temp(), home: temp(), port: 8799, denyEnv: new Set(), env: {}, log: () => {}, detect });
    expect(() => box.wrap({ command: "engine", args: [], env: { DMZ_COMMS_TOKEN: randomBytes(24).toString("hex") } })).toThrow(CredentialRefusedError);
  });
});

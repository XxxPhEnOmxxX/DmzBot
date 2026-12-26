import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { BoxRunner } from "../bot-box/box.ts";
import { CredentialRefusedError } from "../bot-box/brokered-spawn.ts";
import { bearerForGrants, type SessionCredentials } from "../engine-prestart.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { mintedTurnBearers } from "./turn-bearers.ts";

const LIVE = "a".repeat(48);

describe("the bearers a sandboxed process may be launched with", () => {
  const held = () => {
    const session: SessionCredentials = new Map();
    const live = new Map([[LIVE, { botId: "bot-a" }]]);
    const ahead = bearerForGrants(session, "thread", "bot-a agents", "{}");
    return { session, live, ahead, minted: mintedTurnBearers(session, live) };
  };

  it("are the ones the server minted for that bot and still holds: a live turn's, and a conversation's own", () => {
    const { minted, ahead } = held();
    expect(minted(LIVE, "bot-a")).toBe(true);
    // An engine started ahead of its turn holds its conversation's bearer while no turn is live.
    expect(minted(ahead, "bot-a")).toBe(true);
    expect(minted("b".repeat(48), "bot-a"), "a value of the right shape the server never made").toBe(false);
  });

  it("do not pass for another bot, nor for a launch of no bot", () => {
    const { minted, ahead } = held();
    // "bot-a-2" and "bot" begin like the holder's id without being it.
    for (const bot of ["bot-b", "bot-a-2", "bot", "", null]) expect([minted(LIVE, bot), minted(ahead, bot)], String(bot)).toEqual([false, false]);
  });

  it("stop passing once the turn or the conversation is gone", () => {
    const { session, live, ahead, minted } = held();
    live.clear();
    session.delete("thread");
    expect([minted(LIVE, "bot-a"), minted(ahead, "bot-a")]).toEqual([false, false]);
  });
});

describe.skipIf(process.platform === "win32")("a sandboxed launch with a turn's bearer", () => {
  const home = mkdtempSync(join(tmpdir(), "dmz-turn-bearers-")), dataDir = join(home, ".dmzbot");
  const cwdOf = (bot: string) => join(dataDir, "task-workspaces", bot, "thread");
  for (const folder of [cwdOf("bot-a"), cwdOf("bot-b"), join(home, "project")]) mkdirSync(folder, { recursive: true });
  afterAll(() => removeTempDir(home));

  const launch = (cwd: string) => {
    const session: SessionCredentials = new Map();
    const token = bearerForGrants(session, "thread", "bot-a agents", "{}");
    const runner = new BoxRunner({ bwrap: "/usr/bin/bwrap", bridge: { socat: null, bridgeScript: "/app/box-bridge.js", node: "/usr/local/bin/node" },
      setup: { dataDir, home, codeRoots: [], engineRoots: [], bridges: [] }, denyEnv: new Set(), serverMode: true });
    runner.trustTurnBearers(mintedTurnBearers(session, new Map()));
    try { runner.wrap({ command: "engine", args: [], cwd, env: { PATH: "/usr/bin", HOME: home, DMZ_COMMS_TOKEN: token } }).release(); return "started"; }
    catch (error) { if (error instanceof CredentialRefusedError) return "refused"; throw error; }
  };

  it("starts for the bot that holds it, and is refused for another bot or for none", () => {
    expect(launch(cwdOf("bot-a"))).toBe("started");
    expect(launch(cwdOf("bot-b"))).toBe("refused");
    expect(launch(join(home, "project"))).toBe("refused");
  });
});

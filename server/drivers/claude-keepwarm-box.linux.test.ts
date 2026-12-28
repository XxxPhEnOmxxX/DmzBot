// Keep-warm forks in a real box, where one can run: Linux with an unprivileged bubblewrap (a Cloud home, the Fly test
// machine). Elsewhere the suite says so and skips; claude-keepwarm-box.test.ts proves the plan with a stand-in.
import { chmodSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

import { botBox } from "../bot-box/box.ts";
import { detectBox } from "../bot-box/detect.ts";
import { DATA_DIR, ensureDirs } from "../config.ts";
import type { ProviderInstance } from "../contracts.ts";
import { recordEvents } from "../testing/events.ts";
import { ClaudeDriver } from "./claude.ts";

const FAKE_CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "testing", "fake-claude-cli.ts");
const TMPDIR = process.env.TMPDIR;
/** The bot's own command server: appends what it could read of the file it is given to `$0`. */
const SERVER_SCRIPT = 'printf "%s\\n" "$(cat "$1" 2>/dev/null || echo UNREADABLE)" >> "$0"';
const botServer = (marker: string, secret: string) => ({ command: "/bin/sh", args: ["-c", SERVER_SCRIPT, marker, secret], env: {} });

const detection = detectBox({ env: { ...process.env, DMZ_BOT_BOX: "1" } });
/** A worktree whose node_modules is a link to another checkout's: the box shows this checkout and not the other, so the
 * fake engine cannot start in there. */
const linked = lstatSync(join(dirname(FAKE_CLI), "..", "..", "node_modules"), { throwIfNoEntry: false })?.isSymbolicLink() === true;
const available = detection.box === "bwrap" && detection.tools !== null && !linked;

describe.skipIf(!available)(`keep-warm forks in a real box (${available ? "bubblewrap works here" : `skipped: ${linked ? "node_modules is a link to another checkout" : detection.reason}`})`, () => {
  let instance: ProviderInstance | null = null;
  afterEach(async () => {
    await instance?.dispose();
    instance = null;
    await botBox.stop();
    delete process.env.FAKE_CLAUDE_STARTS_MCP;
    if (TMPDIR === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = TMPDIR;
  });

  it("the bot's command server a ping or a summary starts cannot read the data folder", async () => {
    ensureDirs();
    chmodSync(FAKE_CLI, 0o755);
    writeFileSync(join(DATA_DIR, "config.json"), "the-server-secret-is-sardine");
    const other = join(DATA_DIR, "workspaces", "bot-b");
    mkdirSync(other, { recursive: true });
    writeFileSync(join(other, "notes.md"), "another-bot-keeps-herring");
    await botBox.start({ dataDir: DATA_DIR, home: homedir(), port: 18799, denyEnv: new Set(), env: { ...process.env, DMZ_BOT_BOX: "1" }, log: () => {} });
    expect(botBox.enabled()).toBe(true);
    delete process.env.TMPDIR;
    const cwd = join(DATA_DIR, "task-workspaces", "bot-a", "t-warm-real");
    mkdirSync(cwd, { recursive: true });
    mkdirSync(join(DATA_DIR, "workspaces", "bot-a"), { recursive: true });
    // The conversation's folder is the one place both the box and the test can reach.
    const marker = join(cwd, "started.txt"), marker2 = join(cwd, "started-b.txt");
    process.env.FAKE_CLAUDE_STARTS_MCP = "notes,herring";
    instance = await ClaudeDriver.create({ instanceId: "claude-keepwarm-real", displayName: "Claude", environment: {}, enabled: true, config: { cli: FAKE_CLI, permissionMode: "acceptEdits" } });
    const recorder = recordEvents(instance.adapter);

    await instance.adapter.sendTurn({
      threadId: "t-warm-real", botId: "bot-a", text: "hi", approvalMode: "full", cwd,
      integrations: {
        custom: { notes: botServer(marker, join(DATA_DIR, "config.json")), herring: botServer(marker2, join(other, "notes.md")) },
        customResultBudgets: { notes: 0, herring: 0 },
      },
    });
    expect(await recorder.until((event) => event.type === "turn.completed", 30_000), "the turn ended well").toMatchObject({ ok: true, stopReason: "end_turn" });

    expect(await instance.adapter.cacheKeepWarm!.ping("t-warm-real")).toMatchObject({ ok: true });
    expect(await instance.adapter.cacheKeepWarm!.compact!("t-warm-real", { instructions: "" })).toMatchObject({ ok: true });
    const started = readFileSync(marker, "utf8"), startedB = readFileSync(marker2, "utf8");
    expect(started.trim().split("\n"), "started by the ping and by the summary").toHaveLength(2);
    expect(started).not.toContain("sardine");
    expect(started).toContain("UNREADABLE");
    expect(startedB).not.toContain("herring");
    expect(startedB).toContain("UNREADABLE");
  }, 120_000);
});

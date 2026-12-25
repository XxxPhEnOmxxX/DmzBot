import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Windows without Developer Mode refuses file symlinks with EPERM while directory junctions still work.
const refusedFileLinks = vi.hoisted(() => ({ on: false }));
vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  return {
    ...fs,
    symlinkSync: (target: Parameters<typeof fs.symlinkSync>[0], path: Parameters<typeof fs.symlinkSync>[1], type?: Parameters<typeof fs.symlinkSync>[2]) => {
      if (refusedFileLinks.on && type === "file") {
        throw Object.assign(new Error(`EPERM: operation not permitted, symlink '${String(target)}' -> '${String(path)}'`), { code: "EPERM", syscall: "symlink" });
      }
      fs.symlinkSync(target, path, type);
    },
  };
});

import { linkTestDirectory, supportsFileSymlinks } from "../testing/symlink-capability.ts";
import { keepChatsOutOfCodexHistory, linkSharedCodexHome } from "./codex-shared-home.ts";

const fileSymlinksAvailable = supportsFileSymlinks();
const itWithFileSymlinks = it.skipIf(!fileSymlinksAvailable);

let root: string;
let shared: string;
let plan: string;

function write(path: string, text = "x"): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}
const isLink = (path: string) => lstatSync(path).isSymbolicLink();
const linksTo = (path: string, target: string) => isLink(path) && realpathSync(path) === realpathSync(target);
const snapshot = () => Object.fromEntries(readdirSync(plan).sort().map(name => [name, isLink(join(plan, name)) ? readlinkSync(join(plan, name)) : "real"]));

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "dmz-codex-shared-home-"));
  shared = join(root, "person", ".codex");
  plan = join(root, "data", "engine-accounts", "chatgpt-plan", "abc", "codex");
  refusedFileLinks.on = false;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

describe("linkSharedCodexHome", () => {
  it("links the person's Codex home into the plan's, but never its sign-in, chats, local folders or SQLite journals", () => {
    write(join(shared, "skills", "review", "SKILL.md"));
    write(join(shared, "history.jsonl"));
    write(join(shared, "state_5.sqlite"));
    write(join(shared, "state_5.sqlite-wal"));
    write(join(shared, "state_5.sqlite-shm"));
    write(join(shared, "auth.json"), "person's sign-in");
    write(join(shared, "auth.lock"));
    write(join(shared, "models_cache.json"));
    write(join(shared, "session_index.jsonl"));
    write(join(shared, "logs_2.sqlite"));
    for (const folder of ["log", "memories", "tmp", "sessions", "archived_sessions", "shell_snapshots", "thread-writer-locks"]) mkdirSync(join(shared, folder), { recursive: true });

    expect(linkSharedCodexHome(shared, plan)).toBe(true);

    for (const name of ["skills", "plugins", "mcp-oauth-locks"]) {
      expect(linksTo(join(plan, name), join(shared, name)), name).toBe(true);
    }
    expect(readFileSync(join(plan, "skills", "review", "SKILL.md"), "utf8")).toBe("x");
    // Chats the plan starts stay in its own home, out of the person's Codex and ChatGPT apps.
    write(join(plan, "sessions", "2026", "rollout.jsonl"));
    expect(existsSync(join(shared, "sessions", "2026", "rollout.jsonl"))).toBe(false);
    for (const name of ["auth.json", "auth.lock", "models_cache.json", "log", "memories", "tmp", "state_5.sqlite-wal", "state_5.sqlite-shm", "history.jsonl",
      "session_index.jsonl", "state_5.sqlite", "logs_2.sqlite", "archived_sessions", "shell_snapshots", "thread-writer-locks"]) {
      expect(existsSync(join(plan, name)), name).toBe(false);
    }
  });

  itWithFileSymlinks("shares configuration and provider credentials with the plan (requires file symlinks)", () => {
    write(join(shared, "config.toml"), '[mcp_servers.notes]\ncommand = "notes"\n');
    write(join(shared, ".credentials.json"));

    expect(linkSharedCodexHome(shared, plan)).toBe(true);

    for (const name of ["config.toml", ".credentials.json"]) {
      expect(linksTo(join(plan, name), join(shared, name)), name).toBe(true);
    }
  });

  itWithFileSymlinks("omits AGENTS.md while linking personal sign-in, config and skills (requires file symlinks)", () => {
    write(join(shared, "AGENTS.md"), "person's instructions");
    write(join(shared, "AGENTS.override.md"), "person's override");
    write(join(shared, "config.toml"));
    write(join(shared, "skills", "review", "SKILL.md"));
    write(join(shared, "auth.json"), "person's sign-in");

    expect(linkSharedCodexHome(shared, plan, "person")).toBe(true);

    for (const name of ["AGENTS.md", "AGENTS.override.md"]) expect(existsSync(join(plan, name)), name).toBe(false);
    for (const name of ["config.toml", "skills", "auth.json"]) expect(linksTo(join(plan, name), join(shared, name)), name).toBe(true);
    expect(readFileSync(join(shared, "AGENTS.md"), "utf8")).toBe("person's instructions");
  });

  itWithFileSymlinks("removes a stale AGENTS.md link and preserves the target (requires file symlinks)", () => {
    write(join(shared, "AGENTS.md"), "person's instructions");
    write(join(shared, "config.toml"));
    mkdirSync(plan, { recursive: true });
    symlinkSync(join(shared, "AGENTS.md"), join(plan, "AGENTS.md"), "file");

    linkSharedCodexHome(shared, plan, "own");

    expect(() => lstatSync(join(plan, "AGENTS.md"))).toThrow();
    expect(linksTo(join(plan, "config.toml"), join(shared, "config.toml"))).toBe(true);
    expect(readFileSync(join(shared, "AGENTS.md"), "utf8")).toBe("person's instructions");
  });

  it("removes stale chat directory links without touching their targets", () => {
    const chat = join(shared, "sessions", "2026", "rollout-person.jsonl");
    write(chat, "person's chat");
    mkdirSync(plan, { recursive: true });
    linkTestDirectory(join(shared, "sessions"), join(plan, "sessions"));
    linkTestDirectory(join(root, "gone", "archived_sessions"), join(plan, "archived_sessions"));

    linkSharedCodexHome(shared, plan);

    for (const name of ["sessions", "archived_sessions"]) expect(() => lstatSync(join(plan, name)), name).toThrow();
    expect(readFileSync(chat, "utf8")).toBe("person's chat");
  });

  itWithFileSymlinks("removes stale history and SQLite links but keeps config linked (requires file symlinks)", () => {
    write(join(shared, "history.jsonl"), "person's history");
    write(join(shared, "state_5.sqlite"), "person's chat list");
    write(join(shared, "config.toml"), "person's config");
    mkdirSync(plan, { recursive: true });
    for (const name of ["history.jsonl", "state_5.sqlite", "config.toml"]) symlinkSync(join(shared, name), join(plan, name), "file");

    linkSharedCodexHome(shared, plan);

    for (const name of ["history.jsonl", "state_5.sqlite"]) expect(() => lstatSync(join(plan, name)), name).toThrow();
    expect(linksTo(join(plan, "config.toml"), join(shared, "config.toml"))).toBe(true);
    expect(readFileSync(join(shared, "history.jsonl"), "utf8")).toBe("person's history");
    expect(readFileSync(join(shared, "state_5.sqlite"), "utf8")).toBe("person's chat list");
  });

  it("removes links to the person's chats even when their home cannot be shared", () => {
    write(join(shared, "sessions", "2026", "rollout-person.jsonl"), "person's chat");
    write(join(shared, "mcp-oauth-locks"), "a file where a shared folder should be");
    mkdirSync(plan, { recursive: true });
    linkTestDirectory(join(shared, "sessions"), join(plan, "sessions"));

    expect(linkSharedCodexHome(shared, plan)).toBe(false);

    expect(() => lstatSync(join(plan, "sessions"))).toThrow();
    expect(readFileSync(join(shared, "sessions", "2026", "rollout-person.jsonl"), "utf8")).toBe("person's chat");
  });

  itWithFileSymlinks("links personal login and models and writes through the login link (requires file symlinks)", () => {
    write(join(shared, "auth.json"), "person's sign-in");
    write(join(shared, "models_cache.json"), "person's models");
    write(join(shared, "history.jsonl"));

    expect(linkSharedCodexHome(shared, plan, "person")).toBe(true);
    for (const name of ["auth.json", "models_cache.json"]) expect(linksTo(join(plan, name), join(shared, name)), name).toBe(true);
    expect(existsSync(join(plan, "history.jsonl"))).toBe(false);
    // A refreshed login written through the link is the person's own file.
    writeFileSync(join(plan, "auth.json"), "refreshed");
    expect(readFileSync(join(shared, "auth.json"), "utf8")).toBe("refreshed");
  });

  it("rejects a different login and accepts an unsigned-in home", () => {
    write(join(shared, "auth.json"), "person's sign-in");
    const copied = join(root, "copied", "codex");
    write(join(copied, "auth.json"), "a login of its own");
    expect(linkSharedCodexHome(shared, copied, "person")).toBe(false);
    expect(readFileSync(join(copied, "auth.json"), "utf8")).toBe("a login of its own");

    const signedOut = join(root, "signed-out", ".codex");
    write(join(signedOut, "config.toml"));
    expect(linkSharedCodexHome(signedOut, join(root, "fresh", "codex"), "person")).toBe(true);
  });

  it("still shares the folders an own-login turn uses when Windows refuses file links", () => {
    write(join(shared, "config.toml"), "person config");
    write(join(shared, "skills", "review", "SKILL.md"));
    refusedFileLinks.on = true;
    vi.spyOn(process, "platform", "get").mockReturnValue("win32");

    expect(linkSharedCodexHome(shared, plan)).toBe(true);

    // Junctions work without Developer Mode, so the folders a plan turn uses are shared; files are left alone.
    expect(linksTo(join(plan, "skills"), join(shared, "skills"))).toBe(true);
    expect(existsSync(join(plan, "config.toml"))).toBe(false);
    expect(readFileSync(join(shared, "config.toml"), "utf8")).toBe("person config");
  });

  itWithFileSymlinks("keeps the plan's real login and removes stale model and lock links (requires file symlinks)", () => {
    write(join(shared, "auth.json"), "person's sign-in");
    write(join(shared, "models_cache.json"), "person's models");
    write(join(plan, "auth.json"), "plan sign-in");
    symlinkSync(join(shared, "models_cache.json"), join(plan, "models_cache.json"), "file");
    symlinkSync(join(shared, "auth.lock"), join(plan, "auth.lock"), "file");

    linkSharedCodexHome(shared, plan);

    expect(isLink(join(plan, "auth.json"))).toBe(false);
    expect(readFileSync(join(plan, "auth.json"), "utf8")).toBe("plan sign-in");
    expect(existsSync(join(plan, "models_cache.json"))).toBe(false);
    expect(() => lstatSync(join(plan, "auth.lock"))).toThrow();
    expect(readFileSync(join(shared, "models_cache.json"), "utf8")).toBe("person's models");
  });

  it("keeps what earlier plan turns made, and lets only folders Codex rebuilds itself give way", () => {
    write(join(shared, "history.jsonl"), "person");
    write(join(shared, "skills", "review", "SKILL.md"));
    write(join(plan, "sessions", "2026", "11", "rollout-plan.jsonl"), "plan session");
    write(join(plan, "history.jsonl"), "plan history");
    write(join(plan, "skills", ".system", "openai-docs", "SKILL.md"));
    mkdirSync(join(plan, "plugins"), { recursive: true });
    write(join(plan, "thread-writer-locks", "thread-1.lock"));
    write(join(plan, "mcp-oauth-locks", "server.lock"));
    write(join(plan, "config.toml"), "plan config");
    write(join(shared, "config.toml"), "person config");

    linkSharedCodexHome(shared, plan);

    expect(isLink(join(plan, "sessions"))).toBe(false);
    expect(readFileSync(join(plan, "sessions", "2026", "11", "rollout-plan.jsonl"), "utf8")).toBe("plan session");
    expect(readFileSync(join(plan, "history.jsonl"), "utf8")).toBe("plan history");
    expect(readFileSync(join(shared, "history.jsonl"), "utf8")).toBe("person");
    // Codex's bundled .system skills and an empty folder are rebuilt; the person's skills take their place.
    expect(linksTo(join(plan, "skills"), join(shared, "skills"))).toBe(true);
    expect(linksTo(join(plan, "plugins"), join(shared, "plugins"))).toBe(true);
    expect(readFileSync(join(plan, "thread-writer-locks", "thread-1.lock"), "utf8")).toBe("x");
    expect(readFileSync(join(plan, "config.toml"), "utf8")).toBe("plan config");
    // A lock still in the plan's own folder may guard a live writer: shared on a later turn, once released.
    expect(isLink(join(plan, "mcp-oauth-locks"))).toBe(false);
    expect(console.error).toHaveBeenCalledTimes(1);
    expect(String(vi.mocked(console.error).mock.calls[0]?.[0])).toContain("keeps its own mcp-oauth-locks, config.toml from earlier turns");

    rmSync(join(plan, "mcp-oauth-locks", "server.lock"));
    linkSharedCodexHome(shared, plan);
    expect(linksTo(join(plan, "mcp-oauth-locks"), join(shared, "mcp-oauth-locks"))).toBe(true);
    expect(isLink(join(plan, "thread-writer-locks"))).toBe(false);
    expect(console.error).toHaveBeenCalledTimes(1);
  });

  it("keeps the same directory links on a second run and repoints them after a move", () => {
    write(join(shared, "skills", "review", "SKILL.md"), "before");
    linkSharedCodexHome(shared, plan);
    const first = snapshot();
    linkSharedCodexHome(shared, plan);
    expect(snapshot()).toEqual(first);

    const moved = join(root, "elsewhere", ".codex");
    write(join(moved, "skills", "review", "SKILL.md"), "moved");
    linkSharedCodexHome(moved, plan);
    expect(linksTo(join(plan, "skills"), join(moved, "skills"))).toBe(true);
    expect(readFileSync(join(plan, "skills", "review", "SKILL.md"), "utf8")).toBe("moved");
  });

  itWithFileSymlinks("keeps and repoints the shared config link across runs (requires file symlinks)", () => {
    write(join(shared, "config.toml"));
    write(join(shared, "skills", "review", "SKILL.md"));
    linkSharedCodexHome(shared, plan);
    const first = snapshot();
    linkSharedCodexHome(shared, plan);
    expect(snapshot()).toEqual(first);

    const moved = join(root, "elsewhere", ".codex");
    write(join(moved, "config.toml"), "moved");
    linkSharedCodexHome(moved, plan);
    expect(linksTo(join(plan, "config.toml"), join(moved, "config.toml"))).toBe(true);
    expect(readFileSync(join(plan, "config.toml"), "utf8")).toBe("moved");
    expect(existsSync(join(shared, "config.toml"))).toBe(true);
  });

  it("only makes the plan home when there is no separate absolute home to share", () => {
    write(join(plan, "config.toml"), "plan");
    for (const home of [null, "relative/.codex", plan, dirname(plan), join(plan, "inner")]) linkSharedCodexHome(home, plan);
    expect(readdirSync(plan)).toEqual(["config.toml"]);
    expect(existsSync(join(plan, "inner"))).toBe(false);

    const fresh = join(root, "fresh", "codex");
    linkSharedCodexHome(null, fresh);
    expect(readdirSync(fresh)).toEqual([]);
  });
});

describe("keepChatsOutOfCodexHistory", () => {
  const data = () => join(root, "data");
  const mausHome = (instanceId: string) => join(data(), "engine-accounts", "codex-own", createHash("sha256").update(instanceId).digest("hex"), "codex");
  const turn = (extra: Record<string, string> = {}, teamCloud = false, managed: string[] = []) => {
    const env: Record<string, string | undefined> = { HOME: join(root, "person"), ...extra };
    const placement = keepChatsOutOfCodexHistory(env, "codex", data(), teamCloud, managed);
    return { env, placement };
  };

  itWithFileSymlinks("runs a personal turn in DmzBot's home with login and setup linked (requires file symlinks)", () => {
    write(join(shared, "auth.json"), "person's sign-in");
    write(join(shared, "config.toml"), 'model = "gpt-5"\n');
    expect(turn().env).toMatchObject({ CODEX_HOME: mausHome("codex"), CODEX_SQLITE_HOME: mausHome("codex") });
    expect(linksTo(join(mausHome("codex"), "auth.json"), join(shared, "auth.json"))).toBe(true);
    expect(linksTo(join(mausHome("codex"), "config.toml"), join(shared, "config.toml"))).toBe(true);
    expect(turn({ CODEX_HOME: shared, CODEX_SQLITE_HOME: join(root, "elsewhere") }).env.CODEX_SQLITE_HOME).toBe(mausHome("codex"));
  });

  itWithFileSymlinks("omits personal AGENTS.md from an isolated turn home (requires file symlinks)", () => {
    write(join(shared, "auth.json"), "person's sign-in");
    write(join(shared, "AGENTS.md"), "person's instructions");
    write(join(shared, "config.toml"));
    const { env } = turn();
    expect(env.CODEX_HOME).toBe(mausHome("codex"));
    expect(existsSync(join(mausHome("codex"), "AGENTS.md"))).toBe(false);
    expect(linksTo(join(mausHome("codex"), "auth.json"), join(shared, "auth.json"))).toBe(true);
    expect(linksTo(join(mausHome("codex"), "config.toml"), join(shared, "config.toml"))).toBe(true);
  });

  it("keeps the person's home when the login may be in the keyring, cannot be linked, or the home is DmzBot's already", () => {
    write(join(shared, "auth.json"), "person's sign-in");
    write(join(shared, "config.toml"), 'cli_auth_credentials_store = "keyring"\n');
    const keyring = turn();
    expect(keyring.placement).toBe("person");
    expect(keyring.env.CODEX_HOME).toBeUndefined();
    write(join(shared, "config.toml"), "cli_auth_credentials_store = 'auto'\n");
    const auto = turn();
    expect(auto.placement).toBe("person");
    expect(auto.env.CODEX_HOME).toBeUndefined();
    // Only a top-level setting moves the login: one inside a table is about something else.
    write(join(shared, "config.toml"), '[profiles.work]\ncli_auth_credentials_store = "keyring"\n');
    const profile = turn();
    expect(profile.placement).toBe(fileSymlinksAvailable ? "isolated" : "unlinked");
    expect(profile.env.CODEX_HOME).toBe(fileSymlinksAvailable ? mausHome("codex") : undefined);

    const cloud = turn({}, true);
    expect(cloud.placement).toBe("person");
    expect(cloud.env.CODEX_HOME).toBeUndefined();
    const engineHome = join(data(), "engine-homes", "team", ".codex");
    write(join(engineHome, "auth.json"));
    expect(turn({ CODEX_HOME: engineHome })).toMatchObject({ placement: "person", env: { CODEX_HOME: engineHome } });

    rmSync(mausHome("codex"), { recursive: true });
    write(join(mausHome("codex"), "auth.json"), "a login of its own");
    const conflictingLogin = turn();
    expect(conflictingLogin.placement).toBe("unlinked");
    expect(conflictingLogin.env.CODEX_HOME).toBeUndefined();
  });

  it("keeps the person's home when it has no login file or a system-wide setting may put the login in the keyring", () => {
    write(join(shared, "config.toml"), 'model = "gpt-5"\n');
    const signedOut = turn();
    expect(signedOut.placement).toBe("person");
    expect(signedOut.env.CODEX_HOME).toBeUndefined();
    expect(existsSync(mausHome("codex"))).toBe(false);

    write(join(shared, "auth.json"), "person's sign-in");
    const managed = join(root, "etc", "codex", "requirements.toml");
    write(managed, 'cli_auth_credentials_store = "keyring"\n');
    const managedKeyring = turn({}, false, [managed, join(root, "etc", "codex", "missing.toml")]);
    expect(managedKeyring.placement).toBe("person");
    expect(managedKeyring.env.CODEX_HOME).toBeUndefined();
    write(managed, 'allowed_sandbox_modes = ["read-only"]\n');
    const otherSetting = turn({}, false, [managed]);
    expect(otherSetting.placement).toBe(fileSymlinksAvailable ? "isolated" : "unlinked");
    expect(otherSetting.env.CODEX_HOME).toBe(fileSymlinksAvailable ? mausHome("codex") : undefined);
  });

  it("keeps the person's home, and the turn going, when Windows refuses the file link that would share their login", () => {
    write(join(shared, "auth.json"), "person's sign-in");
    write(join(shared, "config.toml"), 'model = "gpt-5"\n');
    write(join(shared, "skills", "review", "SKILL.md"));
    refusedFileLinks.on = true;
    vi.spyOn(process, "platform", "get").mockReturnValue("win32");

    const env: Record<string, string | undefined> = { HOME: join(root, "person") };
    const placement = keepChatsOutOfCodexHistory(env, "codex", data());

    // The turn still runs, in the person's own home: its chats reach their Codex history, and the log says so.
    expect(placement).toBe("unlinked");
    expect(env.CODEX_HOME).toBeUndefined();
    expect(env.CODEX_SQLITE_HOME).toBeUndefined();
    const home = mausHome("codex");
    expect(linksTo(join(home, "skills"), join(shared, "skills"))).toBe(true);
    expect(existsSync(join(home, "auth.json"))).toBe(false);
    expect(existsSync(join(home, "config.toml"))).toBe(false);
    expect(vi.mocked(console.error).mock.calls.map((call) => String(call[0])).join(" ")).toContain('could not link "auth.json"');
  });

  it("keeps the person's home, and the turn going, when DmzBot's Codex home cannot be made", () => {
    write(join(shared, "auth.json"), "person's sign-in");
    write(join(data(), "engine-accounts", "codex-own"), "a file where a folder should be");
    let env: Record<string, string | undefined> = {};
    expect(() => { ({ env } = turn()); }).not.toThrow();
    expect(env.CODEX_HOME).toBeUndefined();
    expect(env.CODEX_SQLITE_HOME).toBeUndefined();
  });
});

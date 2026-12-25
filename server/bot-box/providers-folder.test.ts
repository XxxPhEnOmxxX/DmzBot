// No box shows DATA_DIR/providers, by itself, from above or from inside (change 2026-12-14-27, F2b): the engines' own
// folders, which a box does mount, live in DATA_DIR/engine-accounts. Each engine's folder here is the one its code makes.
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { newClaudeAccount } from "../claude-accounts.ts";
import { newClaudeBedrock } from "../claude-bedrock.ts";
import { newClaudeEndpoint } from "../claude-endpoints.ts";
import { newCodexEndpoint } from "../codex-endpoints.ts";
import { DATA_DIR, ensureDirs, type AppConfig } from "../config.ts";
import type { InstanceConfig } from "../contracts.ts";
import { discoveryDirectory, forgetDiscoveryDirectory } from "../drivers/acp/opencode-probe.ts";
import { chatgptAccountHome } from "../drivers/codex-account-home.ts";
import { codexEnvironment } from "../drivers/codex-declared.ts";
import { keepChatsOutOfCodexHistory } from "../drivers/codex-shared-home.ts";
import { ownPiAgentDir } from "../drivers/pi-agent-dir.ts";
import { assertProcessPlanIsBrokered } from "./brokered-spawn.ts";
import { planBox, visibleInBox } from "./plan.ts";

const home = homedir();
const accounts = join(DATA_DIR, "engine-accounts");
const providers = join(DATA_DIR, "providers");
/** The person's own sign-ins, where no box looks: a login file in HOME would refuse every spawn below by itself. */
const person = mkdtempSync(join(tmpdir(), "dmz-person-"));
afterAll(() => rmSync(person, { recursive: true, force: true }));

/** The box of a spawn that names `env` and mounts `rw`, and what the server-mode refusal says of it. The throwaway home
 * is under /tmp, which no box takes back from a variable, so the folder is named as a mount too. */
function spawn(env: Record<string, string>, rw: string[] = []) {
  const plan = planBox({ dataDir: DATA_DIR, home, codeRoots: [], engineRoots: [], bridges: [] }, { command: "/bin/sh", args: [], cwd: join(DATA_DIR, "workspaces", "bot-a"), env, rw });
  return { plan, check: () => assertProcessPlanIsBrokered({ plan, env }, { home, dataDir: DATA_DIR }) };
}

const cfg = { instances: {} } as AppConfig;
const configOf = (made: { instanceId: string; instances: Record<string, InstanceConfig> }) => made.instances[made.instanceId]!;
const folderOf = (entry: InstanceConfig) => (entry.config as { configDir: string }).configDir;

/** A folder that carries the person's linked login is refused for that file, wherever it is (the sign-in rule). What is
 * asked here is whether the folder itself is shown, so the link goes. */
function withoutLogin(name: string, folder: string): string {
  const { check } = spawn({ [name]: folder }, [folder]);
  expect(check).toThrow(expect.objectContaining({ reason: "sign-in-file" }));
  rmSync(join(folder, "auth.json"));
  return folder;
}

const ENGINES: Array<[string, () => Promise<[string, string]> | [string, string]]> = [
  ["a Claude account", () => ["CLAUDE_CONFIG_DIR", folderOf(configOf(newClaudeAccount(cfg, { displayName: "A" } as never)))]],
  ["a Claude endpoint", () => ["CLAUDE_CONFIG_DIR", folderOf(configOf(newClaudeEndpoint(cfg, { displayName: "E", baseUrl: "https://llm.acme.test", token: "t", model: "m" } as never)))]],
  ["Claude on Bedrock", () => ["CLAUDE_CONFIG_DIR", folderOf(configOf(newClaudeBedrock(cfg, { displayName: "B", awsProfile: "p", awsRegion: "us-east-1", model: "m" } as never)))]],
  ["a Codex endpoint", () => ["CODEX_HOME", configOf(newCodexEndpoint(cfg, { displayName: "C", baseUrl: "https://llm.acme.test/v1", token: "t" } as never)).environment!.CODEX_HOME!]],
  ["a declared Codex", () => ["CODEX_HOME", codexEnvironment("codex-declared", { declaration: {} } as never, {}).CODEX_HOME!]],
  ["a ChatGPT plan's Codex", () => ["CODEX_HOME", chatgptAccountHome("codex-plan")]],
  ["Codex on the person's own sign-in", () => {
    const own = join(person, ".codex");
    mkdirSync(own, { recursive: true });
    writeFileSync(join(own, "auth.json"), "{}");
    const env: Record<string, string | undefined> = { CODEX_HOME: own };
    expect(keepChatsOutOfCodexHistory(env, "codex", DATA_DIR, false, [])).toBe("isolated");
    return ["CODEX_HOME", withoutLogin("CODEX_HOME", env.CODEX_HOME!)];
  }],
  ["Pi", () => {
    mkdirSync(join(person, ".pi", "agent"), { recursive: true });
    writeFileSync(join(person, ".pi", "agent", "auth.json"), "{}");
    return ["PI_CODING_AGENT_DIR", withoutLogin("PI_CODING_AGENT_DIR", ownPiAgentDir({ HOME: person }, "pi", DATA_DIR, false)!)];
  }],
  ["OpenCode's model probe", async () => { forgetDiscoveryDirectory(); return ["", await discoveryDirectory()]; }],
];

beforeAll(() => {
  ensureDirs();
  mkdirSync(join(DATA_DIR, "workspaces", "bot-a"), { recursive: true });
});

describe("the server's providers folder", () => {
  it.each(ENGINES)("is left out of %s, whose folder the box still shows", async (_name, make) => {
    const [name, folder] = await make();
    expect(folder.startsWith(accounts), folder).toBe(true);
    mkdirSync(folder, { recursive: true });
    const { plan, check } = spawn(name ? { [name]: folder } : {}, [folder]);
    expect(visibleInBox(plan, folder)).not.toBe("none");
    expect(check).not.toThrow();
  });

  it.each([
    ["itself", providers],
    ["a folder inside it", join(providers, "claude-1")],
    ["a file's folder deeper inside it", join(providers, "chatgpt-plan", "abc", "codex")],
    ["the folder above it", DATA_DIR],
  ])("is refused when a box would show %s", (_name, path) => {
    mkdirSync(join(providers, "chatgpt-plan", "abc", "codex"), { recursive: true });
    mkdirSync(join(providers, "claude-1"), { recursive: true });
    expect(spawn({}, [path]).check).toThrow(expect.objectContaining({ name: "CredentialRefusedError", reason: "server-file" }));
  });

  it("keeps the engines' folders closed to other users of the machine", () => {
    expect(statSync(accounts).mode & 0o777).toBe(0o700);
  });
});

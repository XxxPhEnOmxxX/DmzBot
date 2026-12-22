// The permission rules written in the server's OpenCode config must hold in a conversation's engine home, which lacks that
// file. Scripted ACP peer; `verdict` answers as OpenCode 1.18.27 would from the environment and files its process got.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ensureDirs } from "../../config.ts";
import { engineHomes } from "../../engine-homes/engine-homes.ts";
import { audienceHome } from "../../engine-homes/layout.ts";
import { removeTempDir } from "../../testing/cleanup.ts";
import { recordEvents } from "../../testing/events.ts";
import { createOpenCodeDriver, openCodeOwnedDirectories } from "./opencode-go.ts";
import { fullAccessRules, neverLooser } from "./opencode-permission-rules.ts";

const FAKE_CLI = join(dirname(fileURLToPath(import.meta.url)), "../../testing/fake-acp-cli.ts");
const MODEL = "opencode/big-pickle";
type Env = Record<string, string | undefined>;
type Rules = Record<string, unknown>;

let serverHome = "";
const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

interface Files { project?: unknown; managed?: unknown; environment?: Env }

/** One turn; what the engine process got as its environment. */
async function turnEnvironment(config: unknown, homes: boolean, files: Files = {}, approvalMode: "ask" | "full" = "ask"): Promise<Env> {
  ensureDirs();
  engineHomes.stop();
  const home = mkdtempSync(join(tmpdir(), "dmz-opencode-rules-")), dataDir = join(home, "data"), cwd = join(home, "work"), dump = join(home, "env.json");
  cleanups.push(() => removeTempDir(home));
  mkdirSync(cwd);
  mkdirSync(join(home, ".config", "opencode"), { recursive: true });
  if (config !== undefined) writeFileSync(join(home, ".config", "opencode", "opencode.json"), typeof config === "string" ? config : JSON.stringify(config));
  if (files.project) writeFileSync(join(cwd, "opencode.json"), JSON.stringify(files.project));
  const managed = join(home, "managed");
  mkdirSync(managed);
  if (files.managed) writeFileSync(join(managed, "opencode.json"), JSON.stringify(files.managed));
  const instance = await createOpenCodeDriver(async () => ({ default: MODEL, options: [{ id: MODEL, label: MODEL }] })).create({
    instanceId: "opencode-rules", displayName: "OpenCode", enabled: true, config: { cli: FAKE_CLI, fullAuto: false },
    environment: { HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, ".config"), FAKE_ACP_MODELS: MODEL, FAKE_ACP_DUMP: dump, OPENCODE_TEST_MANAGED_CONFIG_DIR: managed, ...files.environment },
  });
  cleanups.push(() => instance.dispose());
  if (homes) {
    engineHomes.start({ dataDir, serverHome: home, audienceOf: () => "team", threads: () => [], log: () => {} });
    cleanups.push(() => engineHomes.stop());
  }
  const recorder = recordEvents(instance.adapter);
  cleanups.push(() => recorder.stop());
  await engineHomes.within("t-rules", () => instance.adapter.sendTurn({ threadId: "t-rules", botId: "bot-7", text: "hi", model: MODEL, approvalMode, cwd }));
  expect(await recorder.until((event) => event.type === "turn.completed")).toMatchObject({ ok: true });
  const env = (JSON.parse(readFileSync(dump, "utf8")) as { env: Env }).env;
  expect(env.HOME).toBe(homes ? audienceHome(dataDir, "team") : home);
  serverHome = home;
  return env;
}

const isRules = (value: unknown): value is Rules => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const merge = (under: Rules, over: Rules): Rules => {
  const merged = { ...under };
  for (const [key, value] of Object.entries(over)) merged[key] = isRules(merged[key]) && isRules(value) ? merge(merged[key], value) : value;
  return merged;
};
const compiled = new Map<string, RegExp>();
const matches = (value: string, pattern: string) => {
  const known = compiled.get(pattern);
  if (known) return known.test(value);
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  const made = new RegExp(`^${escaped.endsWith(" .*") ? `${escaped.slice(0, -3)}( .*)?` : escaped}$`, "s");
  compiled.set(pattern, made);
  return made.test(value);
};

/** The last rule that matches, in the order OpenCode 1.18.27 merges its config files (`written`, first to last), then
 * OPENCODE_PERMISSION, with `tools` under all of it. Undefined where they say nothing and OpenCode's defaults decide. */
function verdict(env: Env, written: readonly unknown[], permission: string, target: string): unknown {
  let rules: Rules = {}, tools: Rules = {};
  for (const config of written as Rules[]) {
    if (config.permission) rules = merge(rules, typeof config.permission === "string" ? { "*": config.permission } : config.permission as Rules);
    if (config.tools) tools = merge(tools, config.tools as Rules);
  }
  rules = merge(rules, JSON.parse(env.OPENCODE_PERMISSION ?? "{}") as Rules);
  const switched = Object.fromEntries(Object.entries(tools).map(([tool, on]) => [["write", "patch"].includes(tool) ? "edit" : tool, on ? "allow" : "deny"]));
  const expand = (pattern: string) => pattern.replace(/^(?:~(?=\/|$)|\$HOME)/, () => env.HOME!);
  return Object.entries(merge(switched, rules))
    .flatMap(([key, value]) => Object.entries(isRules(value) ? value : { "*": value }).map(([pattern, action]) => ({ key, pattern: expand(pattern), action })))
    .findLast((rule) => matches(permission, rule.key) && matches(target, rule.pattern))?.action;
}

describe.each([["the server's HOME", false], ["a conversation's engine home", true]] as const)("the server's OpenCode rules in %s", (_, homes) => {
  /** The server's file is only there when the engine runs in the server's HOME. */
  const seen = (config: unknown, files: Files = {}) => [...(homes ? [] : [config]), ...(files.project ? [files.project] : []), ...(files.managed ? [files.managed] : [])];

  it.each([
    ["one action for a tool", { permission: { bash: "deny" } }, "bash", "ls", "deny"],
    ["a pattern of a tool", { permission: { bash: { "*": "allow", "rm *": "deny" } } }, "bash", "rm notes.txt", "deny"],
    ["an allow after a deny for everything", { permission: { "*": "deny", bash: "allow" } }, "bash", "ls", "allow"],
    ["one action for everything", { permission: "deny" }, "webfetch", "https://example.com", "deny"],
    ["an ask", { permission: { edit: "ask" } }, "edit", "notes.txt", "ask"],
    ["a folder pattern", { permission: { external_directory: { "*": "ask", "/srv/private/*": "deny" } } }, "external_directory", "/srv/private/*", "deny"],
    ["a tool switched off", { tools: { bash: false } }, "bash", "ls", "deny"],
    ["a file tool switched off", { tools: { write: false } }, "edit", "notes.txt", "deny"],
    ["a permission over a switched-off tool", { tools: { bash: false }, permission: { bash: "ask" } }, "bash", "ls", "ask"],
  ] as const)("keeps %s", async (_name, config, permission, target, action) => {
    expect(verdict(await turnEnvironment(config, homes), seen(config), permission, target)).toBe(action);
  });

  it.each(["~/private/*", "$HOME/private/*", "{env:HOME}/private/*"])("keeps %s on the server's HOME", async (pattern) => {
    const config = { permission: { external_directory: { [pattern]: "deny" } } };
    const env = await turnEnvironment(config, homes);
    const written = JSON.parse(JSON.stringify(seen(config)).replaceAll("{env:HOME}", serverHome)) as unknown[];
    expect(verdict(env, written, "external_directory", join(serverHome, "private", "*"))).toBe("deny");
  });

  it("keeps the last of two spellings of one folder where it was written", async () => {
    const config = { permission: { external_directory: { "{env:HOME}/a/*": "deny", "*": "allow", "~/a/*": "deny" } } };
    const env = await turnEnvironment(config, homes);
    const written = JSON.parse(JSON.stringify(seen(config)).replaceAll("{env:HOME}", serverHome)) as unknown[];
    expect(verdict(env, written, "external_directory", join(serverHome, "a", "*"))).toBe("deny");
  });

  it.each([
    ["a stricter project file", { permission: { bash: "allow" } }, { project: { permission: { bash: "deny" } } }, "bash", "deny"],
    ["a stricter managed file", { permission: { bash: "allow" } }, { managed: { permission: { bash: "deny" } } }, "bash", "deny"],
    ["a project's own rule for another tool", { permission: { bash: "deny" } }, { project: { permission: { edit: "ask" } } }, "edit", "ask"],
    ["OPENCODE_PERMISSION over the file", { permission: { bash: "allow", edit: "deny" } }, { environment: { OPENCODE_PERMISSION: '{"bash":"deny"}' } }, "bash", "deny"],
    ["the file beside OPENCODE_PERMISSION", { permission: { bash: "allow", edit: "deny" } }, { environment: { OPENCODE_PERMISSION: '{"bash":"deny"}' } }, "edit", "deny"],
  ] as const)("keeps %s", async (_name, config, files, permission, action) => {
    expect(verdict(await turnEnvironment(config, homes, files), seen(config, files), permission, "x")).toBe(action);
  });

  it.each([
    ["a deny for everything after an allow", { permission: { bash: "allow", "*": "deny" } }, { permission: { "*": "deny" } }, "bash", "ls"],
    ["a denied pattern after an allowed one", { permission: { bash: { "git *": "allow", "* --force": "deny" } } }, { permission: { bash: { "* --force": "deny" } } }, "bash", "git push --force"],
    ["a deny for DmzBot's folders too", { permission: { external_directory: "ask", "*": "deny" } }, { permission: { "*": "deny" } }, "external_directory", openCodeOwnedDirectories("bot-7")[0]!],
  ] as const)("never lets a project's order loosen %s", async (_name, config, project, permission, target) => {
    expect(verdict(await turnEnvironment(config, homes, { project }), seen(config, { project }), permission, target)).toBe("deny");
  });

  it("control: a folder rule that is one action is passed as before, byte for byte", async () => {
    const env = await turnEnvironment({ permission: { external_directory: "deny" } }, homes);
    expect(env.OPENCODE_PERMISSION).toBe(JSON.stringify({ external_directory: { "*": "deny", ...ownFolders() } }));
  });

  it.each([
    ["no file", undefined, {}],
    ["a file without rules", { model: MODEL }, {}],
    ["a file OpenCode cannot read either", '{ "permission": ', {}],
    ["rules only in the project, which the engine reads itself", undefined, { project: { permission: { bash: "deny" } } }],
  ])("control: %s adds nothing", async (_name, config, files) => {
    const env = await turnEnvironment(config, homes, files);
    expect(env.OPENCODE_PERMISSION).toBe(JSON.stringify({ external_directory: ownFolders() }));
  });

  if (!homes) it("control: the engine reads the server's rules itself, so none is passed", async () => {
    expect((await turnEnvironment({ permission: { bash: "deny" } }, false)).OPENCODE_PERMISSION).toBe(JSON.stringify({ external_directory: ownFolders() }));
  });
});

/** What a full access turn gets when nothing is denied. */
const FULL = JSON.stringify(Object.fromEntries(["*", "external_directory", "read", "edit", "bash", "glob", "grep", "list", "task", "lsp", "skill", "webfetch",
  "websearch", "codesearch", "todoread", "todowrite", "doom_loop"].map((permission) => [permission, "allow"])));

describe.each([["the server's HOME", false], ["a conversation's engine home", true]] as const)("a full access turn in %s", (_, homes) => {
  const seen = (config: unknown, files: Files) => [...(homes || config === undefined ? [] : [config]), ...(files.project ? [files.project] : []), ...(files.managed ? [files.managed] : [])];
  const answer = async (config: unknown, files: Files, permission: string, target: string) =>
    verdict(await turnEnvironment(config, homes, files, "full"), seen(config, files), permission, target);

  it.each<[string, unknown, Files, string, string]>([
    ["one tool", { permission: { bash: "deny" } }, {}, "bash", "ls"],
    ["a pattern of a tool", { permission: { bash: { "*": "allow", "rm *": "deny" } } }, {}, "bash", "rm notes.txt"],
    ["everything", { permission: "deny" }, {}, "webfetch", "https://example.com"],
    ["an MCP server's tools", { permission: { "crm_*": "deny" } }, {}, "crm_delete", "*"],
    ["a folder", { permission: { external_directory: { "/srv/private/*": "deny" } } }, {}, "external_directory", "/srv/private/*"],
    ["a tool switched off", { tools: { write: false } }, {}, "edit", "notes.txt"],
    ["a tool, in the managed file", undefined, { managed: { permission: { bash: "deny" } } }, "bash", "ls"],
    ["a tool, in the project's file", undefined, { project: { permission: { bash: "deny" } } }, "bash", "ls"],
    ["a tool, in OPENCODE_PERMISSION", undefined, { environment: { OPENCODE_PERMISSION: '{"bash":"deny"}' } }, "bash", "ls"],
  ])("denies %s", async (_name, config, files, permission, target) => {
    expect(await answer(config, files, permission, target)).toBe("deny");
  });

  it.each<[string, unknown, Files, string, string]>([
    ["another tool", { permission: { bash: "deny" } }, {}, "edit", "notes.txt"],
    ["another command of the tool", { permission: { bash: { "rm *": "deny" } } }, {}, "bash", "ls"],
    ["what follows a deny for everything", { permission: { "*": "deny", bash: "allow" } }, {}, "bash", "ls"],
    ["what an ask follows a deny for", { permission: { "*": "deny", bash: "ask" } }, {}, "bash", "ls"],
    ["an ask beside a deny", { permission: { bash: "deny", "crm_*": "ask" } }, {}, "crm_read", "*"],
    ["DmzBot's own folders", { permission: { external_directory: "deny" } }, {}, "external_directory", openCodeOwnedDirectories("bot-7")[0]!],
  ])("allows %s without asking", async (_name, config, files, permission, target) => {
    expect(await answer(config, files, permission, target)).toBe("allow");
  });

  it("adds only the written rule to what the engine gets", async () => {
    const passed = (await turnEnvironment({ permission: { bash: "deny" } }, homes, {}, "full")).OPENCODE_PERMISSION!;
    expect(FULL).toHaveLength(296);
    expect(JSON.parse(passed)).toEqual({ ...JSON.parse(FULL) as Rules, "bash *": "deny", "external_directory *": ownFolders() });
  });

  it.each<[string, unknown, Files]>([
    ["no file", undefined, {}],
    ["a file without rules", { model: MODEL }, {}],
    ["rules that only ask or allow", { permission: { "*": "ask", bash: { "*": "ask", "git *": "allow" } } }, { project: { permission: { edit: "ask" } } }],
  ])("control: %s changes no byte", async (_name, config, files) => {
    expect((await turnEnvironment(config, homes, files, "full")).OPENCODE_PERMISSION).toBe(FULL);
  });
});

const ownFolders = () => Object.fromEntries(openCodeOwnedDirectories("bot-7").flatMap((directory) => [[directory, "allow"], [join(directory, "*"), "allow"]]));

describe("OpenCode rules the server cannot read", () => {
  const warned = () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    cleanups.push(() => warn.mockRestore());
    return () => warn.mock.calls.map((call) => call.join(" ")).filter((line) => line.includes("OpenCode"));
  };

  it("says nothing without such a rule, or where the engine reads the rules itself", async () => {
    const lines = warned();
    await turnEnvironment({ permission: { bash: "deny" } }, true, { project: { permission: { edit: "ask" } } });
    await turnEnvironment({ permission: { bash: { "{file:./secret-rule.txt}": "deny" } } }, false);
    expect(lines()).toEqual([]);
  });

  it.each<[string, unknown, Files]>([
    ["{file:", { permission: { bash: { "{file:./secret-rule.txt} *": "deny" } } }, {}],
    ["{env:", { permission: { bash: "ask" } }, { project: { permission: { edit: { "{env:SECRET_RULE}/*": "allow" } } } }],
  ])("denies the tools and tells the administrator once about a %s rule, without its text", async (marker, config, files) => {
    const lines = warned();
    for (let turn = 0; turn < 2; turn += 1) {
      const env = await turnEnvironment(config, true, files);
      expect(verdict(env, files.project ? [files.project] : [], "bash", "ls")).toBe("deny");
      expect(verdict(env, files.project ? [files.project] : [], "webfetch", "x")).toBe("deny");
    }
    expect(lines()).toHaveLength(1);
    expect(lines()[0]).toContain(`${marker}...}`);
    expect(lines()[0]).toContain("`permission`");
    expect(lines()[0]).not.toMatch(/secret|SECRET/);
    expect(lines()[0]).not.toContain(serverHome);
  });
});

describe("a deny the server cannot read on full access", () => {
  it.each([["the server's HOME", false], ["a conversation's engine home", true]] as const)("denies every tool in %s, and an allow like it changes nothing", async (_, homes) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    cleanups.push(() => warn.mockRestore());
    const written = (action: string) => ({ permission: { bash: { "{file:./cmd.txt}": action } } });
    const env = await turnEnvironment(written("deny"), homes, {}, "full");
    for (const permission of ["bash", "webfetch", "crm_read"]) expect(verdict(env, homes ? [] : [written("deny")], permission, "x")).toBe("deny");
    expect((await turnEnvironment(written("allow"), homes, {}, "full")).OPENCODE_PERMISSION).toBe(FULL);
  });

  it("is told to the administrator once, without its text", async () => {
    vi.resetModules();
    const fresh = await import("./opencode-permission-rules.ts");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    cleanups.push(() => warn.mockRestore());
    for (let turn = 0; turn < 2; turn += 1) fresh.fullAccessRules({ "*": "allow" }, { bash: { "{file:./secret-rule.txt}": "deny" } });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]!.join(" ")).not.toContain("secret");
  });
});

describe("OpenCode rules another file reorders", () => {
  // Every order and every hidden subset of small rule sets: the engine merges the files it sees, then what it is passed.
  it("never answers more permissively than the files say together", () => {
    const strictness = { allow: 0, ask: 1, deny: 2 } as Record<string, number>;
    const values: unknown[] = ["allow", "deny", { a: "allow", "*": "deny" }, { "*": "ask", a: "allow" }, { "*": "deny" }];
    const files: Rules[] = [{}];
    for (const first of values) for (const second of values) files.push({ bash: first, "*": second }, { "*": second, bash: first });
    for (const value of values) files.push({ bash: value }, { "*": value });
    let checked = 0;
    const worse: string[] = [];
    for (const server of files) for (const one of files) for (const two of [{}, { bash: "deny" }, { "*": "allow" }, { bash: { b: "allow" } }]) {
      const together = merge(merge(server, one), two);
      const passed = JSON.stringify(neverLooser(together, [one, two]));
      for (const visible of [[], [one], [two], [one, two]]) for (const permission of ["bash", "edit"]) for (const target of ["a", "b", "c"]) {
        checked += 1;
        const wanted = verdict({}, [{ permission: together }], permission, target);
        const got = verdict({ OPENCODE_PERMISSION: passed }, visible.map((rules) => ({ permission: rules })), permission, target);
        // With nothing said, OpenCode allows both tools.
        if (strictness[String(got ?? "allow")]! < strictness[String(wanted ?? "allow")]!) worse.push(JSON.stringify({ server, one, two, visible, permission, target, wanted, got }));
      }
    }
    expect(worse.slice(0, 3)).toEqual([]);
    expect(checked).toBeGreaterThan(50_000);
  });

  it("denies on full access exactly what the files deny together, wherever they put a name", () => {
    const values: unknown[] = ["allow", "ask", "deny", { a: "allow", "*": "deny" }, { "*": "ask", a: "deny" }];
    const files: Rules[] = [{}];
    for (const first of values) for (const second of values) files.push({ bash: first, "*": second }, { "*": second, bash: first });
    for (const value of values) files.push({ bash: value }, { "b*": value }, { "*": value });
    const wrong: string[] = [];
    let checked = 0;
    for (const server of files) for (const project of files) {
      const together = merge(server, project);
      const env = { OPENCODE_PERMISSION: JSON.stringify(fullAccessRules(JSON.parse(FULL) as Rules, together)) };
      for (const visible of [[], [project], [server, project]]) for (const permission of ["bash", "edit"]) for (const target of ["a", "b"]) {
        checked += 1;
        const wanted = verdict({}, [{ permission: together }], permission, target) === "deny" ? "deny" : "allow";
        const got = verdict(env, visible.map((rules) => ({ permission: rules })), permission, target);
        // Without a deny the turn gets the text it always got, where a file's own ask may still stand.
        if (got !== wanted && env.OPENCODE_PERMISSION !== FULL) wrong.push(JSON.stringify({ server, project, visible, permission, target, wanted, got }));
      }
    }
    expect(wrong.slice(0, 3)).toEqual([]);
    expect(checked).toBeGreaterThan(20_000);
  });

  it("keeps a pattern that a hidden file replaced from coming back", () => {
    const first = { "*": "deny", bash: { "*": "allow" } }, hidden = { bash: "deny" }, last = { bash: { a: "allow" } };
    const together = [first, hidden, last].reduce<Rules>(merge, {});
    const env = { OPENCODE_PERMISSION: JSON.stringify(neverLooser(together, [first, hidden, last])) };
    expect(verdict({}, [{ permission: together }], "bash", "c")).toBe("deny");
    expect(verdict(env, [{ permission: first }, { permission: last }], "bash", "c")).toBe("deny");
  });

  it("changes nothing when no other file has rules", () => {
    const rules = { "*": "deny", bash: { "*": "ask", "git *": "allow" } };
    expect(JSON.stringify(neverLooser(rules, []))).toBe(JSON.stringify(rules));
  });

  it("denies every tool for a rule whose text stands in a file", () => {
    expect(neverLooser({ bash: { "{file:./cmd.txt}": "deny" }, edit: "allow" }, [])).toEqual({ "*": "deny", bash: "deny", edit: "deny" });
  });
});

// The permission rules of the server's OpenCode config, for an engine that runs in a conversation's engine home, where
// that config is not. They travel in OPENCODE_PERMISSION, which OpenCode merges over every file it reads itself.
// Read from OpenCode 1.18.27: the last matching rule wins, and a merge keeps a name where the first file put it.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

type Env = Record<string, string | undefined>;
type Rules = Record<string, unknown>;

export interface OpenCodeConfigSource {
  text: string;
  /** The server's own (`server`), the machine's (`managed`), a project folder's or OPENCODE_CONFIG_CONTENT's. */
  from: "server" | "managed" | "project" | "content";
  /** An engine in an engine home may read it too. */
  visible: boolean;
  /** An engine in an engine home may not find it. */
  hidden: boolean;
}

export function opencodeConfigDir(env: Env): string {
  const home = env.HOME || env.USERPROFILE || homedir();
  return join(env.XDG_CONFIG_HOME || join(home, ".config"), "opencode");
}

/** JSON with comments and trailing commas, as OpenCode reads its config. */
export function parseJsonc(text: string): unknown {
  let plain = "";
  let inString = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]!;
    if (inString) {
      plain += character;
      if (character === "\\") plain += text[++index] ?? "";
      else if (character === '"') inString = false;
    } else if (character === '"') {
      inString = true;
      plain += character;
    } else if (character === "/" && text[index + 1] === "/") {
      while (index < text.length && text[index] !== "\n") index += 1;
      plain += "\n";
    } else if (character === "/" && text[index + 1] === "*") {
      index += 2;
      while (index < text.length && !(text[index] === "*" && text[index + 1] === "/")) index += 1;
      index += 1;
    } else if (character === "}" || character === "]") {
      plain = `${plain.trimEnd().replace(/,$/u, "")}${character}`;
    } else plain += character;
  }
  try {
    return JSON.parse(plain);
  } catch {
    return undefined;
  }
}

/** The machine's managed config folder, over every other file. */
function managedConfigDir(env: Env): string {
  if (env.OPENCODE_TEST_MANAGED_CONFIG_DIR) return env.OPENCODE_TEST_MANAGED_CONFIG_DIR;
  if (process.platform === "darwin") return "/Library/Application Support/opencode";
  return process.platform === "win32" ? join(env.ProgramData || "C:\\ProgramData", "opencode") : "/etc/opencode";
}

/** The config files an engine in the server's HOME reads, in OpenCode's order: global config, OPENCODE_CONFIG, project
 * files root down, .opencode, OPENCODE_CONFIG_CONTENT, managed config. */
export function openCodeConfigSources(env: Env, cwd: string, projectConfig: boolean): OpenCodeConfigSource[] {
  const sources: OpenCodeConfigSource[] = [];
  const add = (text: string | undefined, source: Omit<OpenCodeConfigSource, "text">) => { if (text) sources.push({ text, ...source }); };
  const addFile = (path: string, source: Omit<OpenCodeConfigSource, "text">) => {
    try {
      add(readFileSync(path, "utf8"), source);
    } catch {}
  };
  const own = { from: "server", visible: false, hidden: true } as const;
  const named = { from: "server", visible: true, hidden: true } as const;
  for (const name of ["config.json", "opencode.json", "opencode.jsonc"]) addFile(join(opencodeConfigDir(env), name), own);
  if (env.OPENCODE_CONFIG) addFile(env.OPENCODE_CONFIG, named);
  const project = (folder: string) => ({ from: "project", visible: true, hidden: folder !== resolve(cwd) }) as const;
  const projectFolders: string[] = [];
  if (projectConfig) {
    for (let folder = resolve(cwd); ; folder = dirname(folder)) {
      projectFolders.push(folder);
      if (existsSync(join(folder, ".git")) || dirname(folder) === folder) break;
    }
    for (const folder of [...projectFolders].reverse()) {
      for (const name of ["opencode.json", "opencode.jsonc"]) addFile(join(folder, name), project(folder));
    }
  }
  const configFolders = [
    ...projectFolders.map((folder) => [join(folder, ".opencode"), project(folder)] as const),
    [join(env.HOME || env.USERPROFILE || homedir(), ".opencode"), own] as const,
    ...(env.OPENCODE_CONFIG_DIR ? [[env.OPENCODE_CONFIG_DIR, named] as const] : []),
  ];
  for (const [folder, source] of configFolders) {
    for (const name of ["opencode.json", "opencode.jsonc"]) addFile(join(folder, name), source);
  }
  add(env.OPENCODE_CONFIG_CONTENT, { from: "content", visible: true, hidden: false });
  for (const name of ["opencode.json", "opencode.jsonc"]) addFile(join(managedConfigDir(env), name), { from: "managed", visible: true, hidden: false });
  return sources;
}

const isRules = (value: unknown): value is Rules => Boolean(value) && typeof value === "object" && !Array.isArray(value);

function merge(under: Rules, over: Rules): Rules {
  const merged = { ...under };
  for (const [name, value] of Object.entries(over)) {
    const existing = merged[name];
    merged[name] = isRules(existing) && isRules(value) ? merge(existing, value) : value;
  }
  return merged;
}

/** The older `tools: { bash: false }`, as the rules OpenCode makes of it. */
function toolRules(tools: Rules): Rules {
  const rules: Rules = {};
  for (const [tool, on] of Object.entries(tools)) rules[tool === "write" || tool === "patch" ? "edit" : tool] = on ? "allow" : "deny";
  return rules;
}

/** `~` and `$HOME` name the server's HOME in the rules written there. The last spelling of a folder keeps its place. */
function withServerHome(rules: Rules, home: string): Rules {
  return Object.fromEntries(Object.entries(rules).map(([name, value]) => {
    if (!isRules(value)) return [name, value];
    const expanded: Rules = {};
    for (const [pattern, action] of Object.entries(value)) {
      const path = pattern === "~" || pattern.startsWith("~/") ? home + pattern.slice(1) : pattern.startsWith("$HOME") ? home + pattern.slice(5) : pattern;
      delete expanded[path];
      expanded[path] = action;
    }
    return [name, expanded];
  }));
}

export interface WrittenOpenCodeRules {
  rules: Rules;
  /** Some of them stand in a file an engine in an engine home may not find. */
  hidden: boolean;
  /** The rules of each file the engine may also read itself, for neverLooser. */
  beside: Rules[];
}

/** Every rule an engine in the server's HOME would follow. `given` is the OPENCODE_PERMISSION already set, which wins
 * over the files. */
export function writtenOpenCodeRules(env: Env, cwd: string, projectConfig: boolean, given: Rules): WrittenOpenCodeRules {
  let tools: Rules = {}, permission: Rules = {};
  let hidden = false;
  const beside: Rules[] = [];
  for (const source of openCodeConfigSources(env, cwd, projectConfig)) {
    // Security: a bot may write a project's file, so its text never pulls in a value of the server's environment.
    const text = source.from === "project" ? source.text : source.text.replace(/\{env:([^}]+)\}/gu, (_, name: string) => env[name] || "");
    const config = parseJsonc(text);
    if (!isRules(config)) continue;
    const ownTools = isRules(config.tools) ? config.tools : {};
    const own = typeof config.permission === "string" ? { "*": config.permission } : isRules(config.permission) ? config.permission : {};
    if (!Object.keys(ownTools).length && !Object.keys(own).length) continue;
    tools = merge(tools, ownTools);
    permission = merge(permission, own);
    hidden ||= source.hidden;
    if (source.visible) beside.push(toolRules(ownTools), own);
  }
  return { hidden, rules: withServerHome(merge(toolRules(tools), merge(permission, given)), env.HOME || env.USERPROFILE || homedir()), beside };
}

const STRICTNESS = ["allow", "ask", "deny"];
const stricter = (one: string, other: string) => STRICTNESS[Math.max(STRICTNESS.indexOf(one), STRICTNESS.indexOf(other))]!;

/** Whether one name can match what the other does. */
function overlap(one: string, other: string): boolean {
  const plain = (name: string) => name.replaceAll("\\", "/").toLowerCase();
  return /[*?]/u.test(one + other) || plain(one) === plain(other);
}

/** Whether a merge that starts from one of `files` can put `later` ahead of `earlier`. */
function canMoveAhead(later: string, earlier: string, files: readonly Rules[]): boolean {
  return files.some((file) => {
    const names = Object.keys(file), at = names.indexOf(later), before = names.indexOf(earlier);
    return at >= 0 && (before < 0 || before > at);
  });
}

const UNREADABLE = ["file", "env"] as const;
const unreadableIn = (rules: Rules) => UNREADABLE.filter((kind) => JSON.stringify(rules).includes(`{${kind}:`));
const told = new Set<string>();

/** The written rules that deny, and whether the server can tell what each one covers. */
function denials(rules: Rules): { any: boolean; unreadable: Rules } {
  let any = false;
  const unreadable: Rules = {};
  for (const [name, value] of Object.entries(rules)) {
    for (const [pattern, action] of Object.entries(isRules(value) ? value : { "*": value })) {
      if (action === "allow" || action === "ask") continue;
      any = true;
      if (unreadableIn({ [name]: { [pattern]: action } }).length) unreadable[name] = { ...unreadable[name] as Rules | undefined, [pattern]: action };
    }
  }
  return { any, unreadable };
}

/** Whether a full access turn has a written deny to keep. */
export const deniesAnything = (rules: Rules): boolean => denials(rules).any;

/** A full access turn's OPENCODE_PERMISSION: `allowed`, then the written rules, where only a deny still holds back.
 * Security: a name one of the engine's files has keeps its place there, ahead of a new `*`, which would undo its deny. In
 * OpenCode 1.18.27 a closing " *" is optional in a name, so `bash *` is `bash` under a name the files lack, and comes last. */
export function fullAccessRules(allowed: Rules, rules: Rules): Rules {
  const { any, unreadable } = denials(rules);
  if (!any) return allowed;
  if (Object.keys(unreadable).length) {
    warnUnreadableOpenCodeRules(unreadable);
    return { ...allowed, "* *": "deny" };
  }
  const only = (action: unknown) => (action === "allow" || action === "ask" ? "allow" : "deny");
  return { ...allowed, ...Object.fromEntries(Object.entries(rules).map(([name, value]) => [
    name.endsWith(" *") ? name : `${name} *`,
    isRules(value) ? Object.fromEntries(Object.entries(value).map(([pattern, action]) => [pattern, only(action)])) : only(value),
  ])) };
}

/** Tells the administrator, once per process and kind, why a bot lost OpenCode's tools. Security: never the rule's text,
 * a path or a variable's name or value. */
export function warnUnreadableOpenCodeRules(rules: Rules): void {
  for (const kind of unreadableIn(rules)) {
    if (told.has(kind)) continue;
    told.add(kind);
    console.warn(`OpenCode: a permission rule in its config uses {${kind}:...}, which the server cannot read${kind === "env" ? " from a project's file" : ""}, so OpenCode's tools are denied in conversations. Write the value itself in the \`permission\` (or \`tools\`) key.`);
  }
}

/** `rules` as OPENCODE_PERMISSION for an engine that may also read any of the files in `beside`. Security: those files
 * decide the order names end up in, and the last match wins, so a rule that could end up after a stricter one it used to
 * precede takes that one's action. The answer is never more permissive than `rules` in their own order. */
export function neverLooser(rules: Rules, beside: readonly Rules[]): Rules {
  // OpenCode puts the file's text there; what the rule covers is unknown here.
  if (unreadableIn(rules).length) return { "*": "deny", ...Object.fromEntries(Object.keys(rules).map((name) => [name, "deny"])) };
  const entries = Object.entries(rules).flatMap(([name, value]) => Object.entries(isRules(value) ? value : { "*": value })
    .map(([pattern, action]) => ({ name, pattern, action: STRICTNESS.includes(action as string) ? action as string : "deny" })));
  const patternsOf = (name: string) => beside.flatMap((file) => (isRules(file[name]) ? [file[name]] : []));
  const safe: Rules = {};
  entries.forEach((entry, index) => {
    let action = entry.action;
    for (const later of entries.slice(index + 1)) {
      if (!overlap(entry.name, later.name) || !overlap(entry.pattern, later.pattern)) continue;
      const moves = later.name === entry.name
        ? canMoveAhead(later.pattern, entry.pattern, patternsOf(entry.name))
        : canMoveAhead(later.name, entry.name, beside);
      if (moves) action = stricter(action, later.action);
    }
    safe[entry.name] = isRules(rules[entry.name]) ? { ...safe[entry.name] as Rules | undefined, [entry.pattern]: action } : action;
  });
  // A pattern another file replaced, or wrote with `~`, comes back when the engine reads only part of the files.
  for (const [name, value] of Object.entries(safe)) {
    if (!isRules(value)) continue;
    for (const pattern of patternsOf(name).flatMap((patterns) => Object.keys(patterns))) value[pattern] ??= "deny";
  }
  return safe;
}

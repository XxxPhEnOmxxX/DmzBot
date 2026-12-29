// The guard of the list: an engine is on it only with a recorded read in that engine's own format, whose file says where
// it came from, and only while the driver still turns that recording into something the server recognizes.
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import type { AnyProviderDriver, RuntimeEvent } from "../contracts.ts";
import { ensureDirs } from "../config.ts";
import { BUILT_IN_DRIVERS } from "../drivers/builtIn.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { recordEvents } from "../testing/events.ts";
import { PROVEN_ENGINES } from "./engines.ts";
import { skillsReadByText, skillsReadByTools, takeChildToolCalls } from "./skill-reads.ts";

const FORMATS = fileURLToPath(new URL("../drivers/skill-read-formats/", import.meta.url));
const FAKES = fileURLToPath(new URL("../testing/", import.meta.url));
type Origin = { kind: "capture"; engine: string; version: string; date: string; command: string; api: string } | { kind: "fixture"; commit: string; file: string };
interface Format { origin: Origin; folders: Record<string, string[]>; cases: Array<{ path: string; skill: string; events: any[] }> }
const formatOf = (kind: string): Format => JSON.parse(readFileSync(join(FORMATS, `${kind}.json`), "utf8"));

/** Why this origin proves nothing, or null. */
function originProblem(origin: Partial<Record<string, unknown>> | undefined): string | null {
  const text = (key: string) => typeof origin?.[key] === "string" && (origin[key] as string).trim() !== "";
  if (origin?.kind === "capture") return ["engine", "version", "date", "command", "api"].every(text) && /\d/.test(origin.version as string) ? null : "a capture names its engine, version, date, command and API";
  if (origin?.kind === "fixture") {
    if (!text("commit") || !text("file")) return "a fixture names its commit and file";
    try { execFileSync("git", ["cat-file", "-e", `${origin.commit as string}:${origin.file as string}`], { cwd: FORMATS, stdio: "ignore" }); return null; } catch { return "the commit does not hold that file"; }
  }
  return "no origin";
}

/** What the server is left with after a turn: its tools, its subagents' and the calls of its child agents. */
function toolsOf(events: readonly RuntimeEvent[], threadId: string): Array<{ name: string; input?: string }> {
  return [
    ...events.flatMap((event) => event.type === "item.started" && event.itemType === "tool" ? [{ name: event.title ?? "tool", input: event.input }] : []),
    ...events.flatMap((event) => event.type === "subagent.updated" ? (event.entries ?? []).flatMap((entry) => entry.kind === "tool" && entry.name ? [{ name: entry.name, input: entry.input }] : []) : []),
    ...takeChildToolCalls(threadId),
  ];
}

async function replay(driver: AnyProviderDriver, cli: string, variable: string, recorded: unknown, text: string) {
  ensureDirs();
  chmodSync(cli, 0o755);
  const scratch = mkdtempSync(join(tmpdir(), "dmz-skill-read-")), file = join(scratch, "events.json"), threadId = basename(scratch);
  writeFileSync(file, JSON.stringify(recorded));
  const instance = await driver.create({ instanceId: `skill-read-${driver.driverKind}`, displayName: "Fixture", enabled: true, environment: { [variable]: file }, config: { cli } as never });
  const recorder = recordEvents(instance.adapter);
  try {
    await instance.adapter.sendTurn({ threadId, text });
    await recorder.until((event) => event.type === "turn.completed");
    return toolsOf(recorder.events, threadId);
  } finally { recorder.stop(); await instance.dispose(); await removeTempDir(scratch); }
}

const driverOf = (kind: string) => BUILT_IN_DRIVERS.find((driver) => driver.driverKind === kind)!;
const textOf = (events: any[]) => events.flatMap((event) => event.params?.item?.type === "userMessage" ? event.params.item.content.map((part: { text?: string }) => part.text ?? "") : []).join("\n");
/** One player per engine on the list: it feeds a recorded case to the engine's real driver, through its fake CLI. */
const PLAYERS: Record<string, (events: any[]) => Promise<Array<{ name: string; input?: string }>>> = {
  claudeAgent: (events) => replay(driverOf("claudeAgent"), join(FAKES, "fake-claude-cli.ts"), "FAKE_CLAUDE_EXTRA_FRAMES", { before: events, after: [] }, "Go."),
  codex: (events) => replay(driverOf("codex"), join(FAKES, "fake-codex-app-server.ts"), "FAKE_CODEX_EXTRA_NOTIFICATIONS", events, textOf(events) || "Go."),
};

describe("the engines whose skill reads are proven", () => {
  it("lists only engines there are, each with a player and a recorded format", () => {
    expect(PROVEN_ENGINES.size).toBeGreaterThan(0);
    const kinds = new Set(BUILT_IN_DRIVERS.map((driver) => driver.driverKind));
    for (const kind of PROVEN_ENGINES) {
      expect(kinds.has(kind), kind).toBe(true);
      expect(Object.hasOwn(PLAYERS, kind), kind).toBe(true);
      expect(existsSync(join(FORMATS, `${kind}.json`)), kind).toBe(true);
    }
  });

  it("each recording says where it came from", () => {
    for (const kind of PROVEN_ENGINES) expect(originProblem(formatOf(kind).origin), kind).toBeNull();
    expect(originProblem(undefined)).toBe("no origin");
    expect(originProblem({ kind: "documentation", engine: "x" })).toBe("no origin");
    expect(originProblem({ kind: "capture", engine: "codex", date: "2026-12-29", command: "codex", api: "fake" })).not.toBeNull();
    expect(originProblem({ kind: "fixture", commit: "0".repeat(40), file: "server/index.ts" })).not.toBeNull();
  });

  it("no recording holds a path of this machine or a credential", () => {
    for (const name of readdirSync(FORMATS)) expect(readFileSync(join(FORMATS, name), "utf8")).not.toMatch(/\/root|\/home\/|scratchpad|sk-|api[_-]?key"/i);
  });

  it("each covers both folders, another file, the link, the terminal and a child agent", () => {
    const paths = (kind: string) => formatOf(kind).cases.map((one) => one.path).join("\n");
    for (const kind of PROVEN_ENGINES) for (const needed of [/\.revisions\/<hash>\/SKILL\.md/, /another file/, /skills\/<name>\/SKILL\.md/, /link in the task folder/, /terminal/, /subagent|child agent/]) expect(paths(kind), kind).toMatch(needed);
    expect(paths("codex")).toMatch(/\$name/);
  });
});

describe.skipIf(process.platform === "win32")("a recorded read, through the engine's own driver", () => {
  for (const kind of PROVEN_ENGINES) {
    const format = formatOf(kind), skills = new Map(Object.entries(format.folders));
    it.concurrent.each(format.cases.map((one) => [one.path, one] as const))(`${kind}: %s`, async (_path, one) => {
      const tools = await PLAYERS[kind]!(one.events);
      expect([...new Set([...skillsReadByTools(tools, skills), ...skillsReadByText(textOf(one.events), skills)])]).toEqual([one.skill]);
    });
  }
});

// A signed address (2026-12-23-07): code that compares a text with its redaction and acts on the difference goes on as
// before, and what is shown of a tool or kept of an error masks the signature.
import { tmpdir } from "node:os";
import { expect, it } from "vitest";

import { packageSecretFindings } from "../shared/package-format.ts";
import { draftWorkflow } from "../shared/skill-burger/draft.ts";
import type { RunMessage } from "../shared/skill-burger/layers.ts";
import { runLogText, timelineEvents } from "../src/lib/taskTimeline.ts";
import { instructionsUpdateRefusal } from "./automation-instructions.ts";
import { commandAllowlistCandidate } from "./command-allowlist.ts";
import { acpRpcError } from "./drivers/acp/rpc-error.ts";
import { outputTail } from "./harness/live-steps.ts";
import { redactBotAuthored } from "./message-redaction.ts";
import { captureRecentLog } from "./recent-log.ts";
import { toolStep } from "./step-summary.ts";
import { toolDetailPreview } from "./tool-summary.ts";
import { stuckCommand } from "./turn-watchdog.ts";

const VALUE = "Synthetic%2FValue9";
const ADDRESS = `https://files.example/a.csv?expires=60&signature=${VALUE}`;
const MASKED = `https://files.example/a.csv?expires=60&signature=«redacted ${VALUE.length} chars»`;
const COMMAND = `curl -o a.csv "${ADDRESS}"`;
const candidate = { command: COMMAND, cwd: tmpdir(), providerInstanceId: "claude" };

it("a command with one can still be saved, and its card still offers to", () => {
  expect(commandAllowlistCandidate(candidate)).toEqual(candidate);
  const card = { title: COMMAND, commandAllowlist: candidate } as never;
  expect(redactBotAuthored({ role: "bot", kind: "options", text: "", card } as never) as { card?: unknown }).toMatchObject({ card: { title: COMMAND, commandAllowlist: candidate } });
});

it("a token cut at a percent sign is refused in a saved command as a plain one is", () => {
  for (const token of ["Synth3tic0Value9", "Syn%2FValue9Value9"])
    expect(commandAllowlistCandidate({ ...candidate, command: `curl "https://api.example/a?token=${token}"` }), token).toBeNull();
});

it("instructions with one can still be replaced", () => {
  expect(instructionsUpdateRefusal(`Read ${ADDRESS} every day.`, "Read it weekly.")).toBeNull();
});

it("a package with one reports no secret", () => {
  expect(packageSecretFindings({ package: { name: "Reports", description: `Reads ${ADDRESS}` } } as never)).toEqual([]);
});

it("a skill made from a run keeps the command whole, though the run's row shows it masked", () => {
  const row = (command: string): RunMessage => redactBotAuthored({
    id: command, role: "bot", kind: "activity", tool: { name: "Bash", ok: true, summary: command, input: toolDetailPreview({ command }) },
  } as never) as unknown as RunMessage;
  const rows = [row(COMMAND), row("cp a.csv archive/a.csv")];
  expect(rows[0]!.tool!.summary).toBe(`curl -o a.csv "${MASKED}"`);
  const drafted = JSON.stringify(draftWorkflow([{ id: "u", role: "user", kind: "text", text: "Keep the report" }, ...rows]));
  expect(drafted).toContain(VALUE);
  expect(drafted).not.toContain("redacted");
});

it("the bot's words keep it, and a tool's title and line mask it", () => {
  const said = redactBotAuthored({ role: "bot", kind: "text", text: `Here it is: ${ADDRESS}` } as never) as { text?: string };
  expect(said.text).toBe(`Here it is: ${ADDRESS}`);
  const { tool } = redactBotAuthored({ role: "bot", kind: "activity", tool: { name: COMMAND, summary: COMMAND } } as never) as { tool?: { name: string; summary?: string } };
  expect([tool!.name, tool!.summary]).toEqual([`curl -o a.csv "${MASKED}"`, `curl -o a.csv "${MASKED}"`]);
  // A row an older version stored.
  const events = timelineEvents([{ id: "m", at: 1, role: "bot", kind: "activity", tool: { name: COMMAND, summary: COMMAND, ok: true } }] as never);
  expect(JSON.stringify(events) + runLogText(events)).not.toContain(VALUE);
});

it("a live step, a stuck command, an engine's error and the server's log mask it", () => {
  expect(JSON.stringify(toolStep({ title: "Bash", summary: COMMAND }))).not.toContain(VALUE);
  expect(outputTail(`saved ${ADDRESS}`)).toEqual([`saved ${MASKED}`]);
  expect(stuckCommand({ runningTools: new Map([["t", { command: COMMAND, startedAt: 0 }]]) } as never, 60_000)!.command).not.toContain(VALUE);
  expect(acpRpcError({ message: `403 from ${ADDRESS}` }, "session/prompt").message).toBe(`403 from ${MASKED} (session/prompt)`);
  const target = { warn: () => {}, error: () => {} };
  const recent = captureRecentLog(target as never);
  (target.warn as (line: string) => void)(`403 from ${ADDRESS}`);
  expect(recent().join()).toContain(`403 from ${MASKED}`);
});

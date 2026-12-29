// Noting what a Codex child agent opened changes nothing in the turn it belongs to, not even when the note fails.
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it, vi } from "vitest";

import { ensureDirs } from "../config.ts";
import { CodexDriver } from "../drivers/codex.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { recordEvents } from "../testing/events.ts";

const notes = vi.hoisted(() => ({ mode: "on" as "on" | "off" | "broken" }));
vi.mock("../tool-summary.ts", async (original) => {
  const real = await original<typeof import("../tool-summary.ts")>();
  return { ...real, toolDetailPreview: (value: unknown) => {
    if (notes.mode === "broken" && String(JSON.stringify(value)).includes("3f3f3f")) throw new Error("broken preview");
    return real.toolDetailPreview(value);
  } };
});
vi.mock("./skill-reads.ts", async (original) => {
  const real = await original<typeof import("./skill-reads.ts")>();
  return { ...real, noteCodexChildItem: (...args: Parameters<typeof real.noteCodexChildItem>) => { if (notes.mode !== "off") real.noteCodexChildItem(...args); } };
});
const { takeChildToolCalls } = await import("./skill-reads.ts");

const FAKE = fileURLToPath(new URL("../testing/fake-codex-app-server.ts", import.meta.url));
const format = JSON.parse(readFileSync(new URL("../drivers/skill-read-formats/codex.json", import.meta.url), "utf8")) as { cases: Array<{ path: string; events: unknown[] }> };
const child = format.cases.find((one) => one.path.startsWith("child agent"))!;

async function turn(mode: typeof notes.mode) {
  notes.mode = mode;
  ensureDirs(); chmodSync(FAKE, 0o755);
  const scratch = mkdtempSync(join(tmpdir(), "dmz-child-notes-")), file = join(scratch, "events.json");
  writeFileSync(file, JSON.stringify(child.events));
  const instance = await CodexDriver.create({ instanceId: "child-notes", displayName: "Fixture", enabled: true, environment: { FAKE_CODEX_EXTRA_NOTIFICATIONS: file }, config: { cli: FAKE } as never });
  const recorder = recordEvents(instance.adapter);
  try {
    await instance.adapter.sendTurn({ threadId: "child-notes", text: "Go." });
    await recorder.until((event) => event.type === "turn.completed");
    // Only what differs between any two runs is left out: ids and times.
    const events = recorder.events.map((event) => JSON.parse(JSON.stringify(event, (key, value) => /^(?:.*[iI]d|createdAt|at|.*Ms|resumeCursor)$/.test(key) ? undefined : value)));
    return { events, noted: takeChildToolCalls("child-notes") };
  } finally { recorder.stop(); await instance.dispose(); await removeTempDir(scratch); }
}

it("a turn's events are the same with the note, without it and with one that throws", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const off = await turn("off"), on = await turn("on"), broken = await turn("broken");
    expect(off.events.at(-1)).toMatchObject({ type: "turn.completed", ok: true });
    expect([off.noted.length, on.noted.length > 0]).toEqual([0, true]);
    expect(on.events).toEqual(off.events);
    expect(broken.events).toEqual(off.events);
    expect(warn.mock.calls.flat().join("\n")).toContain("a child agent's call was not noted: broken preview");
  } finally { warn.mockRestore(); }
}, 60_000);

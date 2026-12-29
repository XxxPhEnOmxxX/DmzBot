// One clock (2026-12-27-81, P14), on the real server with a fake engine: check_back and wait_until keep demands open and
// wake them, what the old file still holds runs once, and the conversation shows it all with its Cancel.
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";

import type { Demand } from "../shared/demands.ts";
import type { CheckBackRecord } from "./host/check-backs.ts";
import type { Message } from "./store.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { startIdentityServer } from "./testing/identity-server.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

const HOUR = 60 * 60_000;
const until = <T>(look: () => T | Promise<T>) => expect.poll(look, { timeout: 60_000 });

it("wakes the demand of a check-back and of a wait once each, in their conversation, and what the old file held once", async () => {
  const folder = mkdtempSync(join(tmpdir(), "dmz-one-clock-")), replies = join(folder, "replies.json"), calls = join(folder, "calls.json"), report = join(folder, "report.txt"), signed = join(folder, "signed.txt");
  writeFileSync(replies, JSON.stringify({ "it happened: the report": "REPORT-SAID", "it happened: the signature": "SIGNED-SAID", "FROM-BEFORE": "BEFORE-SAID", "missing: \\\"see if CI passed": "CI-SAID", "missing: \"see if CI passed": "CI-SAID", "Merge it": "Merged." }));
  writeFileSync(calls, JSON.stringify({ "Merge it": [
    { server: "agents", name: "check_back", input: { when: "in 2 hours", note: "see if CI passed" } },
    { server: "agents", name: "check_back", input: { when: "in 3 hours", note: "never" } },
    { server: "agents", name: "wait_until", input: { label: "the report", kind: "file_exists", path: report, follow_up: "Say it is out." } },
  ] }));
  const server = await startIdentityServer({ FAKE_CLAUDE_MARKER_REPLIES: replies, FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_TOOL_CALLS_FILE: calls }, { features: { singleLine: true } });
  const data = join(server.dumpPath, "..");
  const demands = (): Demand[] => {
    const db = new DatabaseSync(join(data, "runtime.db"), { readOnly: true });
    try { return (db.prepare("SELECT json FROM demands ORDER BY created_at, rowid").all() as { json: string }[]).map(({ json }) => JSON.parse(json) as Demand); } finally { db.close(); }
  };
  const old = (): CheckBackRecord[] => { try { return JSON.parse(readFileSync(join(data, "check-backs.json"), "utf8")).checkBacks; } catch { return []; } };
  try {
    const owner = server.ownerCookie();
    const ok = async (method: string, path: string, body?: unknown) => { const answer = await server.answer(method, path, owner, {}, body); expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300); return answer.body as Record<string, any>; };
    const { id: bot, threadId: thread } = (await ok("POST", "/api/bots", withOnly({ name: "Scout" }, "automations"))).bot as { id: string; threadId: string };
    const rows = async () => (await ok("GET", `/api/threads/${thread}/messages?limit=100`)).messages as Message[];
    const lines = async () => (await rows()).flatMap(({ checkBack }) => (checkBack ? [[checkBack.note, checkBack.status]] : []));
    const said = async (words: string) => (await rows()).filter(({ role, kind, text }) => role === "bot" && kind === "text" && text === words).length;

    await ok("POST", `/api/bots/${bot}/messages`, { text: "Merge it", threadId: thread, sendId: randomUUID() });
    await until(() => said("Merged.")).toBe(1);
    await until(() => demands().map(({ status, owes, need }) => [status, owes, need])).toEqual([["active", "bot", "see if CI passed"], ["active", "bot", "never"], ["waiting", "outside", "the report, then: Say it is out."]]);
    expect(demands()[0]).toMatchObject({ title: "Merge it", nextCheckAt: expect.closeTo(Date.now() + 2 * HOUR, -5.5) });
    expect(old(), "nothing in the old file").toEqual([]);
    expect(await lines()).toEqual([["see if CI passed", "pending"], ["never", "pending"]]);

    // What wakes it later tells of "Merge it" too, and is not to set these again.
    writeFileSync(calls, JSON.stringify({ "it happened: the report": [{ server: "agents", name: "wait_until", input: { label: "the signature", kind: "file_exists", path: signed, follow_up: "File it." } }] }));
    writeFileSync(report, "x");
    await until(() => said("REPORT-SAID")).toBe(1);
    await until(() => demands()[2]).toMatchObject({ status: "waiting", owes: "outside", need: "the signature, then: File it." });
    writeFileSync(calls, "{}");
    writeFileSync(signed, "x");
    await until(() => said("SIGNED-SAID")).toBe(1);
    await until(() => demands()[2]!.status).toBe("done");
    expect((await rows()).filter(({ text }) => text?.includes("[Wait finished")), "no run of its own beside it").toEqual([]);

    const [ci, never] = demands();
    await server.restart((dir) => {
      writeFileSync(join(dir, "check-backs.json"), JSON.stringify({ version: 1, checkBacks: [{ id: "old-one", botId: bot, threadId: thread, note: "FROM-BEFORE", dueAt: Date.now(), createdAt: Date.now() - HOUR, zone: "UTC", origin: { kind: "user", request: "before" } }] }));
      const db = new DatabaseSync(join(dir, "runtime.db"));
      try { db.prepare("UPDATE demands SET next_check_at = ?1, json = json_set(json, '$.nextCheckAt', ?1) WHERE id = ?2").run(Date.now(), ci!.id); } finally { db.close(); }
    });
    await until(() => said("CI-SAID")).toBe(1);
    await until(() => said("BEFORE-SAID")).toBe(1);
    await until(old).toEqual([]);
    await until(() => demands()[0]!.status).toBe("done");
    await ok("POST", `/api/check-backs/${never!.id}/cancel`);
    expect(await lines(), "the line outlives the restart").toEqual([["see if CI passed", "started"], ["never", "cancelled"]]);
    expect(demands()[1]!.status).toBe("cancelled");
    expect([await said("CI-SAID"), await said("BEFORE-SAID"), await said("REPORT-SAID")], "once each").toEqual([1, 1, 1]);
  } finally { await server.stop(); await removeTempDir(folder); }
}, 180_000);

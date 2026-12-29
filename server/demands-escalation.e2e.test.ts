// A routine that keeps failing, on a real server with the fake engine (2026-12-27-81, P15): its failures are one thing for
// the group's resource bot, with their count. With nobody answering there all of it stops, no further up; a late word
// brings it back.
import { randomUUID } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { removeTempDir } from "./testing/cleanup.ts";
import { demandFiles } from "./testing/demand-files.ts";
import { hostTimeout } from "./testing/host-timeout.ts";
import { startIdentityServer } from "./testing/identity-server.ts";

const until = <T>(look: () => T | Promise<T>) => expect.poll(look, { timeout: 60_000 }), MODEL = "claude-sonnet-5-6";

it("goes up once for all the failures of a routine, stops there when nobody answers, and comes back with a late word", async () => {
  const folder = mkdtempSync(join(tmpdir(), "dmz-demands-escalation-")), at = (name: string) => join(folder, name);
  writeFileSync(at("replies.json"), JSON.stringify({ "brought back": "BACK-TO-IT", "could not go on": "WHAT-NOW", "DmzBot woke you": "LOOKED-AGAIN", "Use the old list": "Thank you." }));
  writeFileSync(at("plays.json"), JSON.stringify({ [MODEL]: "refused" }));
  const server = await startIdentityServer({ FAKE_CLAUDE_MARKER_REPLIES: at("replies.json"), FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_TOOL_CALLS_FILE: at("calls.json"), FAKE_CLAUDE_MODEL_PLAYS: at("plays.json") }, { features: { singleLine: true } });
  const files = demandFiles(server);
  try {
    const owner = server.ownerCookie(), gina = server.cookieFor(["bots.create"]);
    const ok = async (who: string, method: string, path: string, body?: unknown) => { const answer = await server.answer(method, path, who, {}, body); expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300); return answer.body as any; };
    const [kiwi, helper] = [(await ok(owner, "POST", "/api/bots", { name: "Kiwi", visibility: "everyone" })).bot, (await ok(owner, "POST", "/api/bots", { name: "Helper", visibility: "everyone" })).bot];
    await ok(owner, "PATCH", `/api/bots/${kiwi.id}`, { modelSelection: { instanceId: "claude", model: MODEL } });
    const unit = (await ok(owner, "POST", "/api/org/units", { name: "Sales" })).unit.id as string, ginaId = server.database((db) => String(db.prepare("SELECT id FROM people WHERE email = 'person1@example.test'").get()!.id));
    await ok(owner, "PUT", `/api/org/units/${unit}/people/${ginaId}`, { role: "responsible" });
    for (const { id } of [kiwi, helper]) await ok(owner, "PUT", `/api/bots/${id}/unit`, { unitId: unit });
    server.database((db) => { db.prepare("INSERT INTO org_unit_work (unit_id, resource_bot_id, resource_person_id, pick, types) VALUES (?, ?, ?, 'load', '[]')").run(unit, helper.id, ginaId); });

    const { routine } = await ok(owner, "POST", "/api/routines", { name: "Lot", prompt: "COUNT-LOT", botId: kiwi.id, schedule: { type: "cron", expression: "30 7 * * 1-5", timeZone: "Europe/London" } });
    const up = () => files.demands().filter(({ raised }) => raised), failed = () => files.demands().filter(({ requester }) => requester.ref === routine.id);
    for (const count of [1, 2, 3]) {
      await ok(owner, "POST", `/api/routines/${routine.id}/run`, {});
      await until(() => failed().filter(({ reason }) => reason === "failure")).toHaveLength(count);
      await until(() => up().map(({ owner: bot, raised }) => [bot, raised])).toEqual([[helper.id, { bot: kiwi.id, cause: "failure", count, by: routine.id }]]);
    }

    // Each run is tried once more by itself, which is the same failure of the same demand.
    await until(async () => ((await ok(owner, "GET", "/api/routines")).runs as { status: string; retried?: string }[]).map(({ status, retried }) => [status, retried])).toEqual([["failed", "failed"], ["failed", "failed"], ["failed", "failed"]]);
    await until(() => failed().map(({ status, reason }) => [status, reason])).toEqual([["stalled", "failure"], ["stalled", "failure"], ["stalled", "failure"]]);
    expect(up().map(({ raised }) => raised!.count)).toEqual([3]);

    const [one] = up(), said = async () => ((await ok(gina, "GET", `/api/threads/${up()[0]!.thread}/messages?limit=100`)).messages as { role: string; kind: string; text?: string }[]).filter(({ role, kind }) => role === "bot" && kind === "text").map(({ text }) => text);
    for (const asked of [1, 2, 3]) {
      await server.restart(() => { files.noQuiet(one!.person!); files.due(one!.id); });
      await until(() => up()[0]).toMatchObject({ status: "waiting", owes: "person", asked });
      await until(said).toEqual(Array.from({ length: asked }, () => "WHAT-NOW"));
    }
    await server.restart(() => { files.due(one!.id); });
    await until(() => up().map(({ status, reason }) => [status, reason])).toEqual([["stalled", "no-answer"]]);
    expect(failed().map(({ status }) => status)).toEqual(["stalled", "stalled", "stalled"]);
    expect(await said(), "nobody is asked a fourth time").toHaveLength(3);

    writeFileSync(at("plays.json"), "{}");
    writeFileSync(at("calls.json"), JSON.stringify({ "brought back": [], "Use the old list": [{ server: "agents", name: "demands", input: { action: "same", id: one!.id } }] }));
    await ok(gina, "POST", `/api/bots/${helper.id}/messages`, { text: "Use the old list", threadId: up()[0]!.thread, sendId: randomUUID() });
    await until(() => [...up(), ...failed()].map(({ status }) => status)).toEqual(["done", "done", "done", "done"]);
  } finally { await server.stop(); await removeTempDir(folder); }
}, hostTimeout(300_000));

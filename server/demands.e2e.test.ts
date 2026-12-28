// One bot and two things it owes, from the first word to the end, on a real server with the fake engine (2026-12-27-81,
// P15): what a person asked and a routine's lot. Each waits through restarts, asks three times and stops, goes up to the
// resource bot and closes with what that brought back. Neither is ever in the other's content, and nobody opens a screen.
import { randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it } from "vitest";

import { removeTempDir } from "./testing/cleanup.ts";
import { demandFiles } from "./testing/demand-files.ts";
import { hostTimeout } from "./testing/host-timeout.ts";
import { startIdentityServer } from "./testing/identity-server.ts";

const until = <T>(look: () => T | Promise<T>) => expect.poll(look, { timeout: 60_000 });

it("carries a person's request and a routine's lot to their end in one bot, with nobody at a screen", async () => {
  const folder = mkdtempSync(join(tmpdir(), "dmz-demands-whole-")), at = (name: string) => join(folder, name), calls = at("calls.json");
  const agents = (input: object) => [{ server: "agents", name: "demands", input }];
  // The first that is in the prompt is the one played: what a wake says comes before the titles it says it of.
  const base = {
    "brought back": agents({ action: "close", evidence: "Done with what the group said." }), "DmzBot woke you": [],
    "ORDER-SHIRTS": agents({ action: "update", owes: "person", need: "SHIRT-SIZE" }), "COUNT-LOT": agents({ action: "update", owes: "person", need: "LOT-SHELF" }),
  };
  writeFileSync(at("replies.json"), JSON.stringify({
    "brought back": "ALL-DONE", "could not go on": "WHAT-DO-THEY-NEED", "DmzBot woke you": "ANY-NEWS", "ORDER-SHIRTS": "Which SHIRT-SIZE?", "COUNT-LOT": "Which LOT-SHELF?", "It is": "Thank you.",
  }));
  writeFileSync(calls, JSON.stringify(base));
  const server = await startIdentityServer({ FAKE_CLAUDE_MARKER_REPLIES: at("replies.json"), FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_TOOL_CALLS_FILE: calls, FAKE_CLAUDE_PROMPTS: at("prompts.jsonl"), FAKE_CLAUDE_VERSION: "2.1.284" }, { features: { singleLine: true } });
  const files = demandFiles(server);
  try {
    const owner = server.ownerCookie(), gina = server.cookieFor(["bots.create"]), ana = server.cookieFor([]);
    const ok = async (who: string, method: string, path: string, body?: unknown) => { const answer = await server.answer(method, path, who, {}, body); expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300); return answer.body as any; };
    const wrapper = at("claude.mjs");
    writeFileSync(wrapper, ["#!/usr/bin/env node", `process.env.FAKE_CLAUDE_DUMP = ${JSON.stringify(at("spawn"))} + "." + process.pid;`, `await import(${JSON.stringify(pathToFileURL(join(process.cwd(), "server/testing/fake-claude-cli.ts")).href)});`].join("\n"), { mode: 0o755 });
    await ok(owner, "PATCH", "/api/instances/claude", { cli: wrapper });
    const [kiwi, helper] = [(await ok(owner, "POST", "/api/bots", { name: "Kiwi", visibility: "everyone" })).bot, (await ok(owner, "POST", "/api/bots", { name: "Helper", visibility: "everyone" })).bot];
    const unit = (await ok(owner, "POST", "/api/org/units", { name: "Sales" })).unit.id as string, ginaId = server.database((db) => String(db.prepare("SELECT id FROM people WHERE email = 'person1@example.test'").get()!.id));
    await ok(owner, "PUT", `/api/org/units/${unit}/people/${ginaId}`, { role: "responsible" });
    for (const { id } of [kiwi, helper]) await ok(owner, "PUT", `/api/bots/${id}/unit`, { unitId: unit });
    server.database((db) => { db.prepare("INSERT INTO org_unit_work (unit_id, resource_bot_id, resource_person_id, pick, types) VALUES (?, ?, ?, 'load', '[]')").run(unit, helper.id, ginaId); });

    const { threadId } = (await ok(ana, "POST", `/api/bots/${kiwi.id}/tasks`, { title: "Mine" })).task;
    await ok(ana, "POST", `/api/bots/${kiwi.id}/messages`, { text: "ORDER-SHIRTS", threadId, sendId: randomUUID() });
    await until(() => files.demands().map(({ status }) => status)).toEqual(["waiting"]);
    const { routine } = await ok(owner, "POST", "/api/routines", { name: "Lot", prompt: "COUNT-LOT", botId: kiwi.id, schedule: { type: "cron", expression: "30 7 * * 1-5", timeZone: "Europe/London" } });
    await ok(owner, "POST", `/api/routines/${routine.id}/run`, {});
    const state = () => files.demands().filter(({ raised }) => !raised).map(({ status, owes, reason, asked, need }) => ({ status, owes, reason, asked, need }));
    const both = (more: object) => [{ need: "SHIRT-SIZE", ...more }, { need: "LOT-SHELF", ...more }];
    await until(state).toMatchObject(both({ status: "waiting", owes: "person", asked: 1 }));
    const [hers, lots] = files.demands();
    expect([hers!.requester.kind, lots!.requester]).toEqual(["person", { kind: "routine", ref: routine.id }]);
    expect(hers!.person).not.toBe(lots!.person);
    expect(hers!.thread).not.toBe(lots!.thread);

    // The days between two questions pass while the server is off.
    const later = () => server.restart(() => { files.noQuiet(hers!.person!, lots!.person!); files.due(hers!.id, lots!.id); });
    const said = async (who: string, thread: string) => ((await ok(who, "GET", `/api/threads/${thread}/messages?limit=100`)).messages as { role: string; kind: string; text?: string }[]).filter(({ role, kind }) => role === "bot" && kind === "text").map(({ text }) => text);
    // The turns are over, and not only what they called: a restart in the middle of one is another story (demands-restart).
    const asked = async (times: number) => {
      const again = Array.from({ length: times - 1 }, () => "ANY-NEWS");
      await until(async () => [await said(ana, hers!.thread), await said(owner, lots!.thread)]).toEqual([["Which SHIRT-SIZE?", ...again], ["Which LOT-SHELF?", ...again]]);
      await until(state).toMatchObject(both({ status: "waiting", owes: "person", asked: times }));
    };
    await asked(1);
    await until(async () => ((await ok(owner, "GET", "/api/routines")).runs as { status: string }[]).map(({ status }) => status)).toEqual(["completed"]);
    for (const times of [2, 3]) { await later(); await asked(times); }
    await later();
    await until(state).toMatchObject(both({ status: "stalled", reason: "no-answer", asked: 3 }));
    await until(() => files.demands().filter(({ raised }) => raised).map(({ status, owner: bot, raised }) => [status, bot, raised!.bot, raised!.cause])).toHaveLength(2);
    expect(await said(ana, hers!.thread), "three questions and no fourth").toEqual(["Which SHIRT-SIZE?", "ANY-NEWS", "ANY-NEWS"]);
    expect(await said(owner, lots!.thread)).toEqual(["Which LOT-SHELF?", "ANY-NEWS", "ANY-NEWS"]);

    const up = files.demands().filter(({ raised }) => raised), ginas = up[0]!.person!;
    expect(up).toMatchObject([{ owner: helper.id, raised: { bot: kiwi.id, cause: "no-answer", count: 1 } }, { owner: helper.id, raised: { bot: kiwi.id, cause: "no-answer", count: 1 } }]);
    // Her own quiet hours may hold what she is asked.
    await server.restart(() => { files.noQuiet(ginas); files.due(...up.filter(({ asked }) => asked === 0).map(({ id }) => id)); });
    await until(() => files.demands().filter(({ raised }) => raised)).toMatchObject([{ status: "waiting", owes: "person", asked: 1 }, { status: "waiting", owes: "person", asked: 1 }]);
    const about = (need: string) => files.demands().find((demand) => demand.raised && demand.need.includes(need))!;
    for (const [need, words, demand, other] of [["SHIRT-SIZE", "It is medium", hers!, lots!], ["LOT-SHELF", "It is shelf nine", lots!, hers!]] as const) {
      const { id, thread } = about(need), before = files.demands().find((one) => one.id === other.id)!.version;
      const { "brought back": back, ...rest } = base;
      writeFileSync(calls, JSON.stringify({ "brought back": back, [words]: agents({ action: "same", id }), ...rest }));
      await ok(gina, "POST", `/api/bots/${helper.id}/messages`, { text: words, threadId: thread, sendId: randomUUID() });
      await until(() => files.demands().find((one) => one.id === demand.id)).toMatchObject({ status: "done", evidence: "Done with what the group said." });
      expect(files.demands().find((one) => one.id === other.id)!.version, "the other is not touched").toBe(before);
    }
    // The four of them, and each message of hers, which joined what it answered.
    await until(() => files.demands().map(({ status }) => status)).toEqual(Array.from({ length: 6 }, () => "done"));
    await until(async () => [(await said(ana, hers!.thread)).at(-1), (await said(owner, lots!.thread)).at(-1)]).toEqual(["ALL-DONE", "ALL-DONE"]);

    const [mine, theirs] = [["ORDER-SHIRTS", "SHIRT-SIZE", "medium"], ["COUNT-LOT", "LOT-SHELF", "shelf nine"]];
    const crossed = (text: string) => mine!.some((word) => text.includes(word)) && theirs!.some((word) => text.includes(word));
    expect([await said(ana, hers!.thread), await said(owner, lots!.thread)].map((words) => crossed(JSON.stringify(words)))).toEqual([false, false]);
    const kiwis = readFileSync(at("prompts.jsonl"), "utf8").trim().split("\n").filter((line) => !line.includes("could not go on") && (line.includes("brought back") || !line.includes("It is ")) && [...mine!, ...theirs!].some((word) => line.includes(word)));
    const spawned = readdirSync(folder).filter((name) => name.startsWith("spawn.")).map((name) => JSON.parse(readFileSync(at(name), "utf8")) as { prompt: unknown; systemPrompt?: string; mcpConfig: { mcpServers: Record<string, { env: Record<string, string> }> } | null })
      .filter(({ mcpConfig }) => mcpConfig?.mcpServers.agents?.env.DMZ_BOT_ID === kiwi.id).map(({ prompt, systemPrompt }) => `${systemPrompt}${JSON.stringify(prompt)}`);
    expect(kiwis.length, "both were told of, each turn").toBeGreaterThanOrEqual(8);
    expect(spawned.length).toBeGreaterThanOrEqual(2);
    expect([...kiwis, ...spawned].filter(crossed), "neither in the other's").toEqual([]);
  } finally { await server.stop(); await removeTempDir(folder); }
}, hostTimeout(360_000));

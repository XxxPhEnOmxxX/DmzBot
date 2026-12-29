// What a turn left before a restart cut it stands in the turn that runs again, on a real server (2026-12-29-01): the
// question it asked its person waits for the answer, and what it set for later keeps its date, though the second turn says
// neither. A conversation runs the same turn again; a routine starts its run over in another one.
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { removeTempDir } from "./testing/cleanup.ts";
import { demandFiles } from "./testing/demand-files.ts";
import { hostTimeout } from "./testing/host-timeout.ts";
import { startIdentityServer } from "./testing/identity-server.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

const until = <T>(look: () => T | Promise<T>) => expect.poll(look, { timeout: 60_000 });

it("keeps what a cut turn asked and set for later when the turn that runs again says nothing of it", async () => {
  const folder = mkdtempSync(join(tmpdir(), "dmz-demands-rerun-")), calls = join(folder, "calls.json"), gate = join(folder, "finish");
  const tool = (name: string, input: object) => [{ server: "agents", name, input }];
  const asks = (need: string) => tool("demands", { action: "update", owes: "person", need });
  writeFileSync(calls, JSON.stringify({ "ORDER-SHIRTS": asks("SHIRT-SIZE"), "COUNT-LOT": asks("LOT-SHELF"), "WATCH-PRICE": tool("check_back", { when: "in 3 hours", note: "PRICE-NOTE" }), "WATCH-LOT": tool("demands", { action: "update", need: "LOT-PRICE", check: "in 3 hours" }) }));
  const server = await startIdentityServer({ FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate, FAKE_CLAUDE_TOOL_CALLS_FILE: calls }, { features: { singleLine: true } });
  const files = demandFiles(server);
  try {
    let owner = server.ownerCookie();
    const ana = server.cookieFor([]);
    const ok = async (who: string, method: string, path: string, body?: unknown) => { const answer = await server.answer(method, path, who, {}, body); expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300); return answer.body as any; };
    const { bot } = await ok(owner, "POST", "/api/bots", withOnly({ name: "Kiwi", visibility: "everyone" }, "automations"));
    const open = async (title: string) => (await ok(ana, "POST", `/api/bots/${bot.id}/tasks`, { title })).task.threadId as string;
    const say = (threadId: string, text: string) => ok(ana, "POST", `/api/bots/${bot.id}/messages`, { text, threadId, sendId: randomUUID() });
    const [shirts, price] = [await open("Shirts"), await open("Price")];
    await say(shirts, "ORDER-SHIRTS");
    await say(price, "WATCH-PRICE");
    for (const prompt of ["COUNT-LOT", "WATCH-LOT"]) {
      const { routine } = await ok(owner, "POST", "/api/routines", { name: prompt, prompt, botId: bot.id, schedule: { type: "cron", expression: "30 7 * * 1-5", timeZone: "Europe/London" } });
      await ok(owner, "POST", `/api/routines/${routine.id}/run`, {});
    }
    const state = () => Object.fromEntries(files.demands().map(({ title, status, owes, asked, need, nextCheckAt }) => [title, { status, owes, asked, need, nextCheckAt }]));
    const asked = (need: string) => ({ status: "waiting", owes: "person", asked: 1, need });
    await until(state).toMatchObject({ "ORDER-SHIRTS": asked("SHIRT-SIZE"), "COUNT-LOT": asked("LOT-SHELF"), "WATCH-PRICE": { status: "active", need: "PRICE-NOTE" }, "WATCH-LOT": { status: "active", need: "LOT-PRICE" } });
    const before = state();
    expect(existsSync(gate), "no turn has ended").toBe(false);

    await server.restart(() => { writeFileSync(calls, "{}"); });
    owner = server.ownerCookie();
    writeFileSync(gate, "finish");
    await until(async () => ((await ok(owner, "GET", "/api/routines")).runs as { status: string }[]).map(({ status }) => status)).toEqual(["completed", "completed"]);
    for (const thread of [shirts, price]) await until(async () => ((await ok(ana, "GET", `/api/threads/${thread}/messages?limit=100`)).messages as { role: string; kind: string; text?: string }[]).filter(({ role, kind, text }) => role === "bot" && kind === "text" && text?.includes("reply to:"))).toHaveLength(1);
    expect(state()).toMatchObject({ "ORDER-SHIRTS": asked("SHIRT-SIZE"), "COUNT-LOT": asked("LOT-SHELF"), "WATCH-PRICE": { status: "active", owes: "bot", need: "PRICE-NOTE", nextCheckAt: before["WATCH-PRICE"]!.nextCheckAt }, "WATCH-LOT": { status: "active", owes: "bot", need: "LOT-PRICE", nextCheckAt: before["WATCH-LOT"]!.nextCheckAt } });

    writeFileSync(calls, JSON.stringify({ "Medium": tool("demands", { action: "same", id: files.demands().find(({ title }) => title === "ORDER-SHIRTS")!.id }) }));
    await say(shirts, "Medium, please.");
    await until(() => state()["ORDER-SHIRTS"]!.status).toBe("done");
    expect(files.demands().filter(({ status }) => status !== "done").map(({ title }) => title).toSorted(), "nothing else moved").toEqual(["COUNT-LOT", "WATCH-LOT", "WATCH-PRICE"]);
    expect(state()["COUNT-LOT"]).toMatchObject(asked("LOT-SHELF"));
  } finally {
    writeFileSync(gate, "finish");
    await server.stop();
    rmSync(gate, { force: true });
    await removeTempDir(folder);
  }
}, hostTimeout(240_000));

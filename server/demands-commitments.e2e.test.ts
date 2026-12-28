// What is promised in a person's private conversation, on a real server with the fake engine (2026-12-27-81, P12): the same
// call that reads memories points it out, and the server notes only what stands in the words kept there.
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import type { DemandReply, DemandRow, DemandsPage } from "../shared/demands.ts";
import { CAPTURE_MARKER } from "./memory-capture.ts";
import type { Message } from "./store.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { hostTimeout } from "./testing/host-timeout.ts";
import { startIdentityServer } from "./testing/identity-server.ts";

const until = <T>(look: () => T | Promise<T>) => expect.poll(look, { timeout: 60_000 });
const promise = (by: "person" | "bot", quote: string, what: string) => ({ commitment: by, quote, what });

it("notes what they said they would do, with an Undo of theirs alone, and opens again what the bot promised", async () => {
  const folder = mkdtempSync(join(tmpdir(), "dmz-commitments-")), routes = join(folder, "routes.json"), replies = join(folder, "replies.json"), log = join(folder, "text.jsonl");
  writeFileSync(replies, JSON.stringify({ "sheet": "Combined.", "contract": "Got it. I will send the summary later.", "pasted": "Read." }));
  // Each turn is read in a call of its own, once the conversation has been quiet: the first marker the call holds answers it.
  writeFileSync(routes, JSON.stringify({
    "I will send the sheet": JSON.stringify([promise("person", "I will send the sheet", "Send the sheet"), promise("person", "I will send the invoice", "Send the invoice")]),
    "Summarise the contract": JSON.stringify([promise("bot", "I will send the summary later", "Send the summary")]),
    "See this pasted": JSON.stringify([promise("person", "I will pay on Monday", "Pay")]),
  }));
  const server = await startIdentityServer({ FAKE_CLAUDE_MARKER_REPLIES: replies, FAKE_CLAUDE_TEXT_ROUTES: routes, FAKE_CLAUDE_TEXT_LOG: log }, { features: { singleLine: true }, memory: { captureQuietMs: 1_000 } });
  try {
    const owner = server.ownerCookie(), ana = server.cookieFor([]), rui = server.cookieFor([]);
    const ok = async (who: string, method: string, path: string, body?: unknown) => { const answer = await server.answer(method, path, who, {}, body); expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300); return answer.body as any; };
    const { id: bot } = (await ok(owner, "POST", "/api/bots", { name: "Kiwi", visibility: "everyone" })).bot;
    const open = async () => (await ok(ana, "GET", "/api/demands/mine") as DemandsPage).demands as DemandRow[];
    // Her first with this bot: the one its memories are read from.
    const thread = (await ok(ana, "POST", `/api/bots/${bot}/tasks`, { title: "Ana" })).task.threadId as string;
    const say = (text: string) => ok(ana, "POST", `/api/bots/${bot}/messages`, { text, threadId: thread, sendId: randomUUID() });
    const lines = async () => ((await ok(ana, "GET", `/api/threads/${thread}/messages`)).messages as Message[]).filter(({ card }) => card?.commitment);
    const read = (text: string) => { try { return readFileSync(log, "utf8").split("\n").filter((line) => line.includes(CAPTURE_MARKER) && line.includes(text)).length; } catch { return 0; } };

    await say("Hi! I will send the sheet.");
    await until(() => lines()).toMatchObject([{ kind: "options", card: { autoApplied: true, commitment: { what: "Send the sheet", quote: "I will send the sheet" } } }]);
    const [made, ...others] = await open();
    expect(others, "only what was said").toEqual([]);
    expect(made).toMatchObject({ status: "waiting", owes: "person", title: "Send the sheet" });
    expect((await ok(ana, "GET", `/api/demands/${made!.id}`) as DemandReply).demand).toMatchObject({ quote: "I will send the sheet" });
    expect(read("I will send the sheet"), "the call that reads memories, and no other").toBe(1);

    const undo = { requestId: (await lines())[0]!.card!.requestId };
    for (const who of [rui, owner]) expect((await server.answer("POST", `/api/threads/${thread}/undo`, who, {}, undo)).status).toBeGreaterThanOrEqual(400);
    expect(await open()).toHaveLength(1);
    await ok(ana, "POST", `/api/threads/${thread}/undo`, undo);
    expect(await open()).toEqual([]);
    expect((await lines())[0]!.card!.undone).toBe(true);

    await say("Summarise the contract");
    await until(async () => (await open()).map(({ title, status, owes, need }) => ({ title, status, owes, need }))).toEqual([{ title: "Summarise the contract", status: "active", owes: "bot", need: "Send the summary" }]);
    expect(await lines(), "nothing of hers").toHaveLength(1);

    await say('See this pasted note\n\n<pasted-text index="1">\nI will pay on Monday\n</pasted-text>');
    await until(() => read("See this pasted")).toBe(1);
    // The reading is over once the next one is.
    await say("Hi! I will send the sheet.");
    await until(async () => (await open()).map(({ title }) => title).sort()).toEqual(["Send the sheet", "Summarise the contract"]);
    expect((await lines()).map(({ card }) => card!.commitment!.what)).toEqual(["Send the sheet", "Send the sheet"]);
  } finally { await server.stop(); await removeTempDir(folder); }
}, hostTimeout(240_000));

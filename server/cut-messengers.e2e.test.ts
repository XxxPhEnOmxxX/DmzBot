// Someone outside writes by a messenger while the server stops: what it took in is answered by the next start, once, and
// what an operator writes back is never lost. A real server with a fake engine and the simulated service.
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, it, vi } from "vitest";

import type { LineView } from "../shared/work-lines.ts";
import { createMessengers } from "./identity/messengers.ts";
import { createOrg } from "./identity/org.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

const WAIT = { timeout: 90_000, interval: 100 };
let server: IdentityServer | undefined, folder = "";
afterEach(async () => { await server?.stop(); server = undefined; rmSync(folder, { recursive: true, force: true }); });

it.each([["on", true], ["off", false]])("answers after it is back whoever it took a message from while it was stopping, and keeps what an operator wrote, with the single line %s", async (_name, singleLine) => {
  folder = mkdtempSync(join(tmpdir(), "dmz-cut-messengers-"));
  const at = (name: string) => join(folder, name);
  writeFileSync(at("replies.json"), JSON.stringify({ "plum price": "Plums are ten." }));
  writeFileSync(at("calls.json"), JSON.stringify({ "hold-": [{ name: "Read", input: { file_path: "/x" }, hold: true }] }));
  server = await startIdentityServer({
    NODE_OPTIONS: `--import=${new URL("./testing/simulated-messenger-hooks.mjs", import.meta.url).href}`, DMZ_TEST_SIMULATED_MESSENGER: folder,
    FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_MARKER_REPLIES: at("replies.json"), FAKE_CLAUDE_TOOL_CALLS_FILE: at("calls.json"), FAKE_CLAUDE_RELEASE: at("release"),
    // Keeps the engine, and so the stopping server, alive long enough to be written to.
    FAKE_CLAUDE_EXIT_DELAY_MS: "3000",
  }, { features: { singleLine } });
  const running = server, owner = running.ownerCookie();
  const ok = async (method: string, path: string, body?: unknown) => {
    const answer = await running.answer(method, path, owner, {}, body) as { status: number; body: any };
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
    return answer.body;
  };
  const bot = (await ok("POST", "/api/bots", { name: "Sales", visibility: "everyone" })).bot.id as string, me = (await ok("GET", "/api/team/people")).people[0].key as string;
  if (singleLine) await ok("PUT", `/api/bots/${bot}/operators`, { operators: [`person:${me}`] });
  let channel = "";
  await running.restart(() => running.database((db) => {
    const by = String(db.prepare("SELECT id FROM people LIMIT 1").get()!.id), messengers = createMessengers(db, createOrg(db).read);
    messengers.judgeWith({ bot: (id: string) => ({ name: id, owner: null, own: false }), ownBotOf: () => null, gaps: () => ({}) } as never);
    const { id, revision } = messengers.add(by, { kind: "simulated", name: "office", place: { at: "company" }, default: { bot } });
    messengers.changeLink(by, id, revision, messengers.linksOf(id)[0]!.id, { strangers: true, mandate: { classes: ["write"], native: "refused", outside: "wait" } });
    channel = messengers.change(by, id, revision + 1, { on: true }).id;
  }));
  const writes = (from: string, text: string) => appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel, news: { is: "message", id: randomUUID(), at: Date.now(), conversation: { id: from, kind: "direct" }, from: { id: from, name: from }, text } })}\n`);
  const out = (to: string): string[] => (existsSync(at("out.jsonl")) ? readFileSync(at("out.jsonl"), "utf8").trim().split("\n").filter(Boolean) : [])
    .map((line) => JSON.parse(line) as { conversation: string; text: string }).filter((one) => one.conversation === to).map(({ text }) => text);
  const lines = async () => ((await ok("GET", `/api/bots/${bot}/lines`)).lines as LineView[]).filter(({ origin }) => origin === "contact");

  writes("lia", "plum price?");
  await vi.waitFor(() => { expect(out("lia"), running.output().slice(-2_000)).toEqual(["Plums are ten."]); }, WAIT);
  // Taking a line over and writing by it are of the single line.
  const [line] = singleLine ? await lines() : [];
  if (line) await ok("POST", `/api/bots/${bot}/lines/${line.id}/actions`, { action: "take" });
  // Someone's turn that does not end: the server waits for its engine.
  writes("rui", "hold-this");
  await vi.waitFor(() => { expect(readFileSync(running.dumpPath, "utf8")).toContain("hold-this"); }, WAIT);

  const contacts = Array.from({ length: 12 }, (_, n) => `late-${n}`), replies: { text: string; status: number; body: unknown }[] = [], had = running.output().length;
  let taken = 0, back: Promise<void> | undefined;
  const stopsAndStarts = () => running.restart((dataDir) => {
    const db = new DatabaseSync(join(dataDir, "messengers.db"), { readOnly: true });
    // Who they are is sealed there: besides these, only Lia and Rui wrote.
    try { taken = Number(db.prepare("SELECT count(DISTINCT conversation) AS n FROM inbox").get()!.n) - 2; } finally { db.close(); }
    // The service brings nothing of theirs again: what was taken in is the server's to answer.
    writeFileSync(at("in.jsonl"), "");
  });
  for (const [n, from] of contacts.entries()) {
    writes(from, "plum price?");
    await new Promise((resolve) => setTimeout(resolve, 60));
    if (n < 4) continue;
    back ??= stopsAndStarts();
    if (!line) continue;
    const text = `From the office ${n}.`;
    await running.answer("POST", `/api/bots/${bot}/lines/${line.id}/reply`, owner, {}, { text, sendId: randomUUID() }).then(({ status, body }) => { replies.push({ text, status, body }); });
  }
  await back;
  expect(running.output().slice(had)).not.toMatch(/statement has been finalized|database is not open/);
  expect(taken, "some were taken in before it stopped").toBeGreaterThan(0);
  expect(replies).toHaveLength(singleLine ? 8 : 0);
  expect(replies.map(({ status }) => status), JSON.stringify(replies.at(-1))).toEqual(replies.map(() => 200));
  // The simulated service writes down what a channel sent once something came by it.
  writes("mia", "plum price?");
  await vi.waitFor(() => { expect(out("mia")).toEqual(["Plums are ten."]); }, WAIT);
  await vi.waitFor(() => { expect(contacts.flatMap(out)).toEqual(Array.from({ length: taken }, () => "Plums are ten.")); }, WAIT);
  expect(contacts.filter((from) => out(from).length > 1), "each once").toEqual([]);
  await vi.waitFor(() => { expect(replies.map(({ text }) => out("lia").filter((one) => one.includes(text)).length)).toEqual(replies.map(() => 1)); }, WAIT);
}, 240_000);

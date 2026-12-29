// A bot's questions to a person who wrote by a messenger, on a real server with a fake engine and the simulated service:
// one at a time, answered there or on the web, by what the person may do from there (spec 2026-12-27-84, section 10).
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createOrg } from "./identity/org.ts";
import { createMessengers } from "./identity/messengers.ts";
import { readSeal } from "./messengers/seal.ts";
import { sealSender } from "./messengers/sender.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

type Line = { role: string; kind: string; text?: string; turnSucceeded?: boolean; card?: { requestId?: string; answered?: string } };
type Dump = { askSocket: string; prompt: unknown; mcpConfig: { mcpServers: { agents: { env: { DMZ_COMMS_TOKEN: string } } } } };
const WAIT = { timeout: 60_000, interval: 150 };

describe("a bot's questions by a messenger", () => {
  let folder: string, server: IdentityServer, ana: string, bot: { id: string; threadId: string }, channel: string;
  const at = (name: string) => join(folder, name);
  const writes = (text: string, more: object = {}) => {
    const news = { is: "message", id: randomUUID(), at: Date.now(), conversation: { id: "ana-phone", kind: "direct" }, from: { id: "ana-phone", name: "Ana" }, text, ...more };
    appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel, news })}\n`);
  };
  const out = () => (existsSync(at("out.jsonl")) ? readFileSync(at("out.jsonl"), "utf8").trim().split("\n").filter(Boolean) : []).map((line) => JSON.parse(line) as { text: string; choices: string[] });
  const comes = async (text: string) => { await vi.waitFor(() => { expect(out().at(-1)?.text, server.output().slice(-1_500)).toContain(text); }, WAIT); return out().at(-1)!; };
  const lines = async () => (await server.answer("GET", `/api/threads/${bot.threadId}/messages?limit=100`, ana)).body.messages as Line[];
  const card = async (id: string) => (await lines()).find((line) => line.card?.requestId === id)?.card;
  const said = async (text: string) => (await lines()).filter((line) => line.role === "user" && line.text?.includes(text)).length;
  const dump = () => JSON.parse(readFileSync(server.dumpPath, "utf8")) as Dump;
  /** Asks as the turn that runs now would; the answer comes once someone gives it. */
  const asks = (tool: string, input: object) => {
    const id = randomUUID(), socket = connect(dump().askSocket);
    const answer = new Promise<Record<string, any>>((resolve, reject) => {
      let had = "";
      socket.on("data", (chunk) => { had += String(chunk); if (had.includes("\n")) { socket.destroy(); resolve(JSON.parse(had.split("\n")[0]!)); } });
      socket.on("error", reject);
    });
    answer.catch(() => {});
    socket.write(`${JSON.stringify({ t: "ask", id, tool, input })}\n`);
    return { id, answer };
  };
  const question = (text: string, ...options: string[]) => asks("AskUserQuestion", { questions: [{ question: text, options: options.map((label) => ({ label })) }] });
  const turn = async (mark: string) => {
    rmSync(server.dumpPath, { force: true });
    writes(mark);
    await vi.waitFor(() => { expect(JSON.stringify(dump().prompt)).toContain(mark); }, WAIT);
  };
  const release = async (text: string) => { writeFileSync(at("release"), ""); await comes(text); rmSync(at("release")); };

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "dmz-messenger-asks-"));
    writeFileSync(at("replies.json"), JSON.stringify({ "hold-one": "Done one.", "hold-two": "Done two.", "hold-three": "Done three." }));
    writeFileSync(at("calls.json"), JSON.stringify({ "hold-": [{ name: "Bash", input: { command: "sleep" }, hold: true }] }));
    server = await startIdentityServer({
      NODE_OPTIONS: `--import=${new URL("./testing/simulated-messenger-hooks.mjs", import.meta.url).href}`, DMZ_TEST_SIMULATED_MESSENGER: folder,
      FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_MARKER_REPLIES: at("replies.json"), FAKE_CLAUDE_TOOL_CALLS_FILE: at("calls.json"), FAKE_CLAUDE_RELEASE: at("release"),
    });
    server.ownerCookie();
    ana = server.cookieFor(["bots.create", "connectors.manage", "bots.manage", "bots.trust"]);
    bot = ((await server.answer("GET", "/api/bots", ana)).body.bots as Array<typeof bot & { defaultBot?: object }>).find((one) => one.defaultBot)!;
    // Asked, not done at once: on the bot, and on the conversation it already has.
    for (const path of [`/api/bots/${bot.id}`, `/api/bots/${bot.id}/tasks/${bot.threadId}`]) expect((await server.answer("PATCH", path, ana, {}, { approvalMode: "ask" })).status, path).toBeLessThan(300);
    await server.restart((dataDir) => server.database((db) => {
      const id = String(db.prepare("SELECT id FROM people WHERE email = 'person1@example.test'").get()!.id), seal = readSeal(dataDir)!, row = randomUUID();
      const messengers = createMessengers(db, createOrg(db).read);
      messengers.judgeWith({ bot: () => null, ownBotOf: () => bot.id, gaps: () => ({}) });
      const made = messengers.add(id, { kind: "simulated", name: "Office", place: { at: "company" }, default: { own: true } });
      channel = messengers.change(id, made.id, made.revision, { on: true }).id;
      db.prepare("INSERT INTO messenger_people (id, space, ref, person_id, sealed, how, created_by, created_at) VALUES (?, ?, ?, ?, ?, 'hand', ?, ?)")
        .run(row, "simulated", seal.refOf("simulated", "ana-phone"), id, sealSender(seal, "person", row, { id: "ana-phone" }), id, Date.now());
    }));
  }, 240_000);
  afterAll(async () => { await server?.stop(); rmSync(folder, { recursive: true, force: true }); });

  it("come one at a time, and what she says there answers the one she has", async () => {
    await turn("hold-one");
    const first = question("Which file?", "README", "Guide");
    expect((await comes("Which file?")).choices).toEqual(["README", "Guide"]);
    const second = asks("Bash", { command: "rm -r build" });
    await vi.waitFor(async () => { expect(await card(second.id)).toBeTruthy(); }, WAIT);
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(out().at(-1)!.text, "the second waits for the first").toContain("Which file?");
    writes("2");
    expect(JSON.stringify(await first.answer)).toContain("Guide");
    await comes("rm -r build");
    writes("yes, but keep the logs");
    await vi.waitFor(async () => { expect(await said("keep the logs")).toBe(1); }, WAIT);
    expect((await card(second.id))!.answered, "a condition approves nothing").toBeUndefined();
    writes("yes");
    expect(await second.answer).toMatchObject({ behavior: "allow" });
    expect(await said("yes")).toBe(1);
    await release("Done one.");
  }, 180_000);

  it("answered on the web are over there too, and the next one comes", async () => {
    await turn("hold-two");
    const first = question("Which colour?", "Red", "Blue"), before = out().length;
    await comes("Which colour?");
    const second = question("Which size?", "Small", "Large");
    await vi.waitFor(async () => { expect(await card(second.id)).toBeTruthy(); }, WAIT);
    expect((await server.answer("POST", `/api/threads/${bot.threadId}/respond`, ana, {}, { requestId: first.id, behavior: "answer", message: "Red" })).status).toBe(200);
    await comes("Which size?");
    writes("Large");
    expect(JSON.stringify(await second.answer)).toContain("Large");
    expect(out().length - before).toBe(2);
    await release("Done two.");
  }, 180_000);

  it("kept through a restart and answered after the turn that asked is gone, start one with no more than she may do from there", async () => {
    await turn("hold-three");
    const late = question("hold-late which one?", "hold-late A", "hold-late B");
    await comes("hold-late which one?");
    const next = question("And after that?", "Rest", "Work");
    await vi.waitFor(async () => { expect(await card(next.id)).toBeTruthy(); }, WAIT);
    expect((await server.answer("POST", `/api/bots/${bot.id}/interrupt`, ana, {}, { threadId: bot.threadId })).status).toBeLessThan(300);
    await vi.waitFor(async () => { expect(((await server.answer("GET", "/api/bots", ana)).body.bots as Array<{ id: string; busy?: boolean }>).find(({ id }) => id === bot.id)!.busy).toBeFalsy(); }, WAIT);
    expect((await card(late.id))!.answered).toBeUndefined();
    // Told a little after the bot is no longer busy: counted before that, it would look like something new.
    await comes("I stopped");
    const had = out().length;
    await server.restart();
    rmSync(server.dumpPath, { force: true });
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    expect(out().slice(had), "asked once, and the second still waits").toEqual([]);
    writes("hold-late B");
    await vi.waitFor(() => { expect(JSON.stringify(dump().prompt)).toContain("hold-late B"); }, WAIT);
    const asTurn = async () => {
      const answer = await fetch(`http://127.0.0.1:${server.port()}/api/internal/team-memory`, { method: "POST", headers: { authorization: `Bearer ${dump().mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN}`, "content-type": "application/json" }, body: "{}" });
      return { status: answer.status, body: await answer.json() as Record<string, unknown> };
    };
    await vi.waitFor(async () => { expect((await asTurn()).status).not.toBe(401); }, WAIT);
    expect(await asTurn()).toMatchObject({ status: 403, body: { permission: "bots.manage" } });
    expect((await card(late.id))!.answered).toBeTruthy();
    expect((await comes("And after that?")).choices).toEqual(["Rest", "Work"]);
    writeFileSync(at("release"), "");
  }, 180_000);
});

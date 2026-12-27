// A linked person talks with their own DmzBot by a messenger, on a real server with a fake engine and the simulated
// service (testing/simulated-messenger-hooks.mjs): one conversation, and each answer where its question came from.
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createOrg } from "./identity/org.ts";
import { createMessengers } from "./identity/messengers.ts";
import { readSeal } from "./messengers/seal.ts";
import { sealSender } from "./messengers/sender.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

type Line = { role: string; kind: string; text?: string; turnSucceeded?: boolean; tool?: { name: string } };
const WAIT = { timeout: 40_000, interval: 150 };

describe("a person's conversation by a messenger", () => {
  let folder: string, server: IdentityServer, ana: string, bot: { id: string; threadId: string }, channel: string;
  const at = (name: string) => join(folder, name);
  const writes = (text: string, more: object = {}, from = "ana-phone") => {
    const news = { is: "message", id: randomUUID(), at: Date.now(), conversation: { id: from, kind: "direct" }, from: { id: from, name: "Ana" }, text, ...more };
    appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel, news })}\n`);
  };
  const out = (to = "ana-phone"): string[] => (existsSync(at("out.jsonl")) ? readFileSync(at("out.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as { conversation: string; text: string }) : [])
    .filter(({ conversation }) => conversation === to).map(({ text }) => text);
  const lines = async (): Promise<Line[]> => (await server.answer("GET", `/api/threads/${bot.threadId}/messages?limit=100`, ana)).body.messages as Line[];
  const said = async (text: string) => (await lines()).filter((line) => line.role === "user" && line.text?.includes(text)).length;
  const web = async (text: string) => { expect((await server.answer("POST", `/api/bots/${bot.id}/messages`, ana, {}, { text, threadId: bot.threadId })).status).toBeLessThan(300); };
  /** Calls a route as the turn that runs now would. */
  const asTurn = async (path: string) => {
    const token = (JSON.parse(readFileSync(server.dumpPath, "utf8")) as { mcpConfig: { mcpServers: { agents: { env: { DMZ_COMMS_TOKEN: string } } } } }).mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN;
    const answer = await fetch(`http://127.0.0.1:${server.port()}/api/internal/${path}`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: "{}" });
    return { status: answer.status, body: await answer.json() as Record<string, unknown> };
  };

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "dmz-messenger-e2e-"));
    writeFileSync(at("replies.json"), JSON.stringify({ "good morning": "Morning, Ana.", "from the desk": "Seen on the web.", "hold-far": "Held far.", "hold-web": "Held web.", "look at this": "Looked.", "while away": "Back." }));
    writeFileSync(at("calls.json"), JSON.stringify({ "hold-": [{ name: "Bash", input: { command: "sleep" }, hold: true }] }));
    server = await startIdentityServer({
      NODE_OPTIONS: `--import=${new URL("./testing/simulated-messenger-hooks.mjs", import.meta.url).href}`, DMZ_TEST_SIMULATED_MESSENGER: folder,
      FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_MARKER_REPLIES: at("replies.json"), FAKE_CLAUDE_TOOL_CALLS_FILE: at("calls.json"), FAKE_CLAUDE_RELEASE: at("release"),
    });
    server.ownerCookie();
    ana = server.cookieFor(["bots.create", "connectors.manage", "bots.manage", "bots.trust"]);
    bot = ((await server.answer("GET", "/api/bots", ana)).body.bots as Array<typeof bot & { defaultBot?: object }>).find((one) => one.defaultBot)!;
    await server.restart((dataDir) => server.database((db) => {
      const id = String(db.prepare("SELECT id FROM people WHERE email = 'person1@example.test'").get()!.id), seal = readSeal(dataDir)!;
      const messengers = createMessengers(db, createOrg(db).read);
      messengers.judgeWith({ bot: () => null, ownBotOf: () => bot.id, gaps: () => ({}) });
      const made = messengers.add(id, { kind: "simulated", name: "Office", place: { at: "company" }, default: { own: true } });
      channel = messengers.change(id, made.id, made.revision, { on: true }).id;
      const row = randomUUID();
      db.prepare("INSERT INTO messenger_people (id, space, ref, person_id, sealed, how, created_by, created_at) VALUES (?, ?, ?, ?, ?, 'hand', ?, ?)")
        .run(row, "simulated", seal.refOf("simulated", "ana-phone"), id, sealSender(seal, "person", row, { id: "ana-phone" }), id, Date.now());
    }));
  }, 240_000);
  afterAll(async () => { await server?.stop(); rmSync(folder, { recursive: true, force: true }); });

  it("is the one she has on the web, and answered where she wrote", async () => {
    writes("good morning");
    await vi.waitFor(() => { expect(out(), server.output().slice(-2_000)).toEqual(["Morning, Ana."]); }, WAIT);
    expect(await said("good morning")).toBe(1);
    await web("from the desk");
    await vi.waitFor(async () => { expect((await lines()).some(({ text }) => text === "Seen on the web.")).toBe(true); }, WAIT);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(out()).toEqual(["Morning, Ana."]);
  }, 90_000);

  it("does nothing administrative by the messenger that she may do on the web, and says where to", async () => {
    writes("hold-far please");
    await vi.waitFor(async () => { expect(await said("hold-far")).toBe(1); expect((await asTurn("team-memory")).status).not.toBe(401); }, WAIT);
    expect(await asTurn("team-memory")).toMatchObject({ status: 403, body: { permission: "bots.manage", errorKey: "serverError.agents.permissionOnWeb" } });
    // bots.trust stays: whatever this answers, it is not for want of a permission.
    expect((await asTurn("computer/select")).body.code).not.toBe("agent_permission");
    writeFileSync(at("release"), "");
    await vi.waitFor(() => { expect(out().at(-1)).toBe("Held far."); }, WAIT);
    rmSync(at("release"));

    await web("hold-web please");
    await vi.waitFor(async () => { expect(await said("hold-web")).toBe(1); expect((await asTurn("team-memory")).status).not.toBe(401); }, WAIT);
    expect((await asTurn("team-memory")).body.code).not.toBe("agent_permission");
    writeFileSync(at("release"), "");
    await vi.waitFor(async () => { expect((await lines()).some(({ text }) => text === "Held web.")).toBe(true); }, WAIT);
  }, 120_000);

  it("keeps what someone else wrote apart, and nobody unknown gets a turn", async () => {
    const before = (await lines()).length;
    writes("hello?", {}, "stranger");
    await vi.waitFor(() => { expect(out("stranger")).toHaveLength(1); }, WAIT);
    expect((await lines()).length).toBe(before);
    writes("look at this", { forwarded: true });
    await vi.waitFor(() => { expect(out().at(-1)).toBe("Looked."); }, WAIT);
    expect((await lines()).find((line) => line.role === "user" && line.text?.includes("look at this"))!.text).toContain("\n> look at this");
    expect(readFileSync(join(server.dumpPath, "..", "turn-taint.json"), "utf8")).toContain('"messenger"');
  }, 90_000);

  it("is one turn for what came while the server was away, and none for what it had already", async () => {
    const had = out().length;
    await server.restart(() => { writes("while away one"); writes("while away two"); });
    await vi.waitFor(() => { expect(out().slice(had), server.output().slice(-2_000)).toContain("Back."); }, WAIT);
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    expect(out().slice(had)).toEqual(["Back."]);
    const theirs = (await lines()).filter((line) => line.role === "user");
    expect(theirs.filter(({ text }) => text?.includes("while away")).map(({ text }) => text)).toEqual(["while away one\n\nwhile away two"]);
    expect(theirs.filter(({ text }) => text === "good morning")).toHaveLength(1);
  }, 150_000);
});

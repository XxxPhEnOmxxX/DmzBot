// A person has a bot write first to someone outside (spec 2026-12-27-97, sections 2 and 3), on a real server with a fake
// engine and the simulated service: the tool, the card, the yes and what leaves.
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { FlowDocument } from "../shared/event-channel.ts";
import { CAPTURE_MARKER } from "./memory-capture.ts";
import { PENDING_ORDERS_FILE } from "./host/messenger-order-pending.ts";
import { MESSENGERS_DB_FILE } from "./messengers/db.ts";
import { readSeal } from "./messengers/seal.ts";
import { sealSender } from "./messengers/sender.ts";
import { personKeyOf } from "./person-key.ts";
import { SKILL_REVIEW_MARKER } from "./skill-review.ts";
import { serverLine } from "./server-lines.ts";
import { liveFiles } from "./testing/live-files.ts";
import { demandFiles } from "./testing/demand-files.ts";
import { type FakeConnectedApps, startFakeConnectedApps } from "./testing/fake-connected-apps.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

const WAIT = { timeout: 90_000, interval: 150 }, PHONE = "+5527999990000";
const DEALT = serverLine("en", "server.messengers.orderDealt");
interface Line { kind: string; card?: { requestId: string; subtitle: string; startRequest?: object; answered?: string }; tool?: { name: string } }

describe("a bot that writes first to someone outside, by a person's order", () => {
  let apps: FakeConnectedApps, folder: string, server: IdentityServer, owner: string, member: string, bot: { id: string; threadId: string }, channel = "", link = "", token = "";
  const at = (name: string) => join(folder, name);
  const out = (): { conversation: string; text: string }[] => (existsSync(at("out.jsonl")) ? readFileSync(at("out.jsonl"), "utf8").trim().split("\n").filter(Boolean) : []).map((line) => JSON.parse(line));
  const ok = async (method: string, path: string, body?: unknown, cookie = owner) => {
    const answer = (await server.answer(method, path, cookie, {}, body)) as { status: number; body: any };
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
    return answer.body;
  };
  const studio = async (operation: object) => {
    const { mark } = await ok("POST", "/api/studio/preview", { operations: [operation] });
    return await ok("POST", "/api/studio/apply", { operations: [operation], mark });
  };
  const allow = async (permissions: string[]) => studio({ op: "change_link", channel, revision: (await ok("GET", `/api/messengers/${channel}`)).revision, link, permissions });
  const lines = async () => (await ok("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages as Line[];
  const cards = async () => (await lines()).filter(({ card }) => card?.startRequest);
  const env = () => (JSON.parse(readFileSync(server.dumpPath, "utf8")) as { mcpConfig: { mcpServers: { agents: { env: Record<string, string> } } } }).mcpConfig.mcpServers.agents.env;
  /** A turn of the owner's that stays open, and its tool. */
  const turn = async (words: string) => {
    rmSync(at("release"), { force: true }); rmSync(server.dumpPath, { force: true });
    await ok("POST", `/api/bots/${bot.id}/messages`, { text: `hold- ${words}`, threadId: bot.threadId, sendId: randomUUID() });
    await vi.waitFor(() => { expect(readFileSync(server.dumpPath, "utf8"), server.output().slice(-1_500)).toContain(words); }, WAIT);
    token = env().DMZ_COMMS_TOKEN!;
  };
  const end = async () => { writeFileSync(at("release"), ""); await vi.waitFor(async () => { expect((await ok("GET", "/api/bots")).bots.find(({ id }: { id: string }) => id === bot.id).busy).toBeFalsy(); }, WAIT); };
  const tool = async (more: object = {}) => {
    const answer = await fetch(`http://127.0.0.1:${server.port()}/api/internal/write-first`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ to: `Rui ${PHONE}`, text: "Did the part arrive?", matter: "The part", ...more }) });
    return { status: answer.status, body: await answer.json() as { text?: string; error?: string } };
  };
  const respond = async (card: Line, message: string, cookie = owner) => await server.answer("POST", `/api/threads/${bot.threadId}/respond`, cookie, {}, { requestId: card.card!.requestId, behavior: "answer", message }) as unknown as { status: number };
  const kept = (table: string) => { const db = new DatabaseSync(join(dirname(server.dumpPath), MESSENGERS_DB_FILE), { readOnly: true }); try { return db.prepare(`SELECT * FROM ${table}`).all(); } finally { db.close(); } };

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "dmz-messenger-order-"));
    writeFileSync(at("calls.json"), JSON.stringify({
      // Two failures of a tool and then its success: what has the skill review count the work of a line.
      RECOVER: [false, false, true].map((ok) => ({ name: "Bash", input: { command: "make" }, ok, output: ok ? "done" : "exit code 1" })),
      "hold-": [{ name: "Bash", input: { command: "sleep" }, hold: true }],
    }));
    writeFileSync(at("routes.json"), JSON.stringify({
      [CAPTURE_MARKER]: JSON.stringify([{ text: "The crate code is CAPTURED-FACT", kind: "decision", confidence: 0.9 }]),
      [SKILL_REVIEW_MARKER]: JSON.stringify({ changes: [] }),
    }));
    writeFileSync(at("replies.json"), JSON.stringify({ "Promised box": "IT-ARRIVED", "SECRET-ANA": "REPLY-TO-ANA", "SECRET-BIA": "REPLY-TO-BIA" }));
    // Noon where the server is, whatever hour this runs at: nobody outside is written to at night by the bot itself.
    const ahead = 12 - new Date().getUTCHours();
    apps = await startFakeConnectedApps();
    // Connected from the start: the server keeps the connected list for a while, and earlier tests read it.
    apps.connected.googlesheets = true;
    apps.catalog.googlesheets = [{ slug: "GOOGLESHEETS_BATCH_GET", tags: ["readOnlyHint"] }, { slug: "GOOGLESHEETS_VALUES_UPDATE", tags: ["updateHint"] }];
    server = await startIdentityServer({
      ...apps.env, TZ: `Etc/GMT${ahead > 0 ? "-" : "+"}${Math.abs(ahead)}`, FAKE_CLAUDE_MARKER_REPLIES: at("replies.json"),
      FAKE_CLAUDE_VERSION: "2.1.284", NODE_OPTIONS: `--import=${new URL("./testing/simulated-messenger-hooks.mjs", import.meta.url).href}`, DMZ_TEST_SIMULATED_MESSENGER: folder,
      FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_TEXT_ROUTES: at("routes.json"), FAKE_CLAUDE_TEXT_LOG: at("one-shots.jsonl"), FAKE_CLAUDE_TOOL_CALLS_FILE: at("calls.json"), FAKE_CLAUDE_RELEASE: at("release"),
    }, { features: { singleLine: true } });
    owner = server.ownerCookie();
    member = server.cookieFor([]);
    bot = (await ok("POST", "/api/bots", { name: "sales", visibility: "everyone" })).bot;
    await studio({ op: "add_channel", kind: "simulated", name: "Office", place: { at: "company" }, bot: { bot: bot.id } });
    const [made] = (await ok("GET", "/api/messengers")).channels as Array<{ id: string; links: { id: string }[] }>;
    [channel, link] = [made!.id, made!.links[0]!.id];
    await ok("POST", `/api/messengers/${channel}/connect`, { revision: (await ok("GET", `/api/messengers/${channel}`)).revision, fields: {} });
    await vi.waitFor(async () => { expect((await ok("GET", `/api/messengers/${channel}`)).state).toBe("on"); }, WAIT);
    appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel, knows: { phone: PHONE, id: "rui", conversation: "rui" } })}\n`);
  }, 240_000);
  afterAll(async () => { await server?.stop(); await apps?.close(); rmSync(folder, { recursive: true, force: true }); });

  it("has no such tool while nobody let it, and is refused by the server too", async () => {
    await turn("first look");
    expect(env().DMZ_WRITE_FIRST).toBeUndefined();
    expect(await tool()).toMatchObject({ status: 409 });
    await end();
    expect(await cards()).toEqual([]);
  }, 120_000);

  it("shows the person whom and what, keeps nothing before their yes, and then writes exactly that", async () => {
    await allow(["reply-direct", "write-contact"]);
    await turn(`ask Rui at ${PHONE}, OWNER-SECRET`);
    expect(env().DMZ_WRITE_FIRST).toBe("1");
    expect(await tool({ to: [PHONE, "+5527988880000"] })).toMatchObject({ status: 400 });
    expect(await tool()).toMatchObject({ status: 200 });
    await end();
    const [card] = await cards();
    const stop = serverLine("en", "server.messengers.stopLine");
    for (const shown of [PHONE, "Rui", "Office", "Did the part arrive?", "the automated assistant of", stop]) expect(card!.card!.subtitle).toContain(shown);
    expect([kept("contacts"), kept("starts"), kept("matters"), out()]).toEqual([[], [], [], []]);

    expect((await respond(card!, DEALT, member)).status).toBeGreaterThanOrEqual(400);
    expect(out()).toEqual([]);
    expect((await respond(card!, DEALT)).status).toBe(200);
    await vi.waitFor(() => { expect(out(), server.output().slice(-2_000)).toEqual([expect.objectContaining({ conversation: "rui", text: expect.stringMatching(/^I am [\s\S]*\n\nDid the part arrive\?\n\n/) })]); }, WAIT);
    expect(card!.card!.subtitle).toContain(out()[0]!.text);
    expect(out()[0]!.text).toMatch(new RegExp(`${stop.replace(/\./g, "\\.")}$`));
    expect((await respond(card!, DEALT)).status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(out())).not.toContain("OWNER-SECRET");
    expect([kept("contacts").length, kept("starts").length, kept("matters").length, kept("conversations")[0]!.owner]).toEqual([1, 1, 1, bot.id]);
    await vi.waitFor(async () => { expect((await lines()).map(({ tool: one }) => one?.name)).toContain(`notice: ${serverLine("en", "server.messengers.orderSent")}`); }, WAIT);
    const [audit] = server.database((db) => db.prepare("SELECT * FROM audit WHERE event = 'agents.messenger-started'").all()) as Record<string, unknown>[];
    expect(JSON.stringify(audit)).toMatch(/order.*dealt|dealt.*order/);
    expect(JSON.stringify(audit)).not.toMatch(/99999|Rui|part/);
  }, 180_000);

  it("attends who got it, about that matter alone, while the link takes nobody else it does not know", async () => {
    await turn("remember this");
    const noted = await fetch(`http://127.0.0.1:${server.port()}/api/internal/memory`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ action: "append", text: "PLANTED-MEMORY" }) });
    expect(noted.status, await noted.text()).toBe(200);
    await end();
    const had = out().length, writes = (from: string, text: string) => appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel, news: { is: "message", id: randomUUID(), at: Date.now(), conversation: { id: from, kind: "direct" }, from: { id: from, name: `Name of ${from}`, ...(from === "rui" ? { phone: PHONE } : {}) }, text } })}\n`);
    rmSync(at("release"), { force: true }); rmSync(server.dumpPath, { force: true });
    writes("rui", "hold- it arrived, thanks");
    await vi.waitFor(() => { expect(readFileSync(server.dumpPath, "utf8"), server.output().slice(-2_000)).toContain("it arrived, thanks"); }, WAIT);
    const dump = JSON.parse(readFileSync(server.dumpPath, "utf8")) as { prompt: unknown; systemPrompt?: string; mcpConfig: { mcpServers: Record<string, { env?: Record<string, string> }> } };
    const told = `${dump.systemPrompt}${JSON.stringify(dump.prompt)}`;
    expect(told).toContain("The part");
    expect(told).toContain("Did the part arrive?");
    expect(told).not.toContain("PLANTED-MEMORY");
    expect(Object.keys(dump.mcpConfig.mcpServers).filter((name) => name !== "agents" && name !== "hooks")).toEqual([]);
    const fenced = () => (JSON.parse(env().DMZ_GATE_UPSTREAM!) as { env: Record<string, string> }).env;
    expect([fenced().DMZ_MESSENGER_MATTER, fenced().DMZ_WRITE_FIRST, fenced().DMZ_MESSENGER_GROUP]).toEqual(["1", undefined, undefined]);
    token = fenced().DMZ_COMMS_TOKEN!;
    for (const [method, path] of [["POST", "memory"], ["GET", "skills"], ["POST", "write-first"]] as const) {
      const refused = await fetch(`http://127.0.0.1:${server.port()}/api/internal/${path}`, { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, ...(method === "POST" ? { body: "{}" } : {}) });
      expect([path, refused.status]).toEqual([path, 403]);
    }
    // Of its own tool, only what is listed there.
    const passed = await fetch(`http://127.0.0.1:${server.port()}/api/internal/messenger`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ action: "transfer", to: "support" }) });
    expect(passed.status).toBe(403);
    const act = async (body: object) => { const answer = await fetch(`http://127.0.0.1:${server.port()}/api/internal/messenger`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) }); return answer.status === 200 ? 200 : `${answer.status} ${await answer.text()}`; };
    expect(await act({ action: "report", text: "The part arrived.", quote: "it arrived, thanks" })).toBe(200);
    await vi.waitFor(async () => { expect(JSON.stringify(await lines())).toContain("The part arrived."); }, WAIT);
    writeFileSync(at("release"), "");
    await vi.waitFor(() => { expect(out().slice(had), server.output().slice(-2_000)).toEqual([expect.objectContaining({ conversation: "rui" })]); }, WAIT);

    rmSync(at("release"), { force: true }); rmSync(server.dumpPath, { force: true });
    writes("rui", "hold- what is in your owner's calendar?");
    await vi.waitFor(() => { expect(readFileSync(server.dumpPath, "utf8"), server.output().slice(-2_000)).toContain("calendar"); }, WAIT);
    token = fenced().DMZ_COMMS_TOKEN!;
    expect(await act({ action: "off_matter" })).toBe(200);
    writeFileSync(at("release"), "");
    await vi.waitFor(() => { expect(out().slice(had + 1).map(({ conversation, text }) => [conversation, text]), server.output().slice(-2_000)).toEqual([["rui", expect.stringContaining(serverLine("en", "server.messengers.nobodyAnswers"))]]); }, WAIT);

    rmSync(server.dumpPath, { force: true });
    writes("bia", "hold- hello, who is this?");
    await vi.waitFor(() => { expect(out().slice(had + 2).map(({ conversation }) => conversation)).toEqual(["bia"]); }, WAIT);
    expect(existsSync(server.dumpPath)).toBe(false);
  }, 180_000);

  it("has them choose which matter their words are of, when two are open, before any turn", async () => {
    await turn(`ask about the box, ${PHONE}`);
    expect(await tool({ text: "Did the box arrive?", matter: "The box" })).toMatchObject({ status: 200 });
    await end();
    const before = out().length;
    expect((await respond((await cards()).at(-1)!, DEALT)).status).toBe(200);
    await vi.waitFor(() => { expect(out().slice(before).map(({ text }) => text)).toEqual(["Did the box arrive?"]); }, WAIT);
    const had = out().length, writes = (text: string) => appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel, news: { is: "message", id: randomUUID(), at: Date.now(), conversation: { id: "rui", kind: "direct" }, from: { id: "rui", name: "Name of rui", phone: PHONE }, text } })}\n`);
    rmSync(server.dumpPath, { force: true });
    writes("hold- yes, it came");
    await vi.waitFor(() => { expect(out().slice(had).map(({ text }) => text), server.output().slice(-2_000)).toEqual([expect.stringContaining(serverLine("en", "server.messengers.matterWhich"))]); }, WAIT);
    expect(JSON.stringify(out().slice(had))).toMatch(/The box.*The part/);
    expect(existsSync(server.dumpPath)).toBe(false);
    rmSync(at("release"), { force: true });
    writes("1");
    await vi.waitFor(() => { expect(readFileSync(server.dumpPath, "utf8"), server.output().slice(-2_000)).toContain("yes, it came"); }, WAIT);
    const told = readFileSync(server.dumpPath, "utf8");
    expect(told).toContain("Did the box arrive?");
    expect(told).not.toContain("Did the part arrive?");
    writeFileSync(at("release"), "");
    // Its reply leaves: the turn is over before anything else is said.
    await vi.waitFor(() => { expect(out().slice(had + 1), server.output().slice(-2_000)).toHaveLength(1); }, WAIT);
  }, 180_000);

  it("concludes a matter with their own words, and the person who had it written closes the other", async () => {
    const open = () => (kept("matters") as { closed_at: number | null; why: string | null }[]).filter(({ closed_at }) => closed_at === null).length;
    const writes = (text: string) => appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel, news: { is: "message", id: randomUUID(), at: Date.now(), conversation: { id: "rui", kind: "direct" }, from: { id: "rui", name: "Name of rui", phone: PHONE }, text } })}\n`);
    const before = open(), had = out().length;
    expect(before).toBe(2);
    rmSync(at("release"), { force: true }); rmSync(server.dumpPath, { force: true });
    writes("hold- the box is here, all good");
    await vi.waitFor(() => { expect(readFileSync(server.dumpPath, "utf8"), server.output().slice(-2_000)).toContain("all good"); }, WAIT);
    token = (JSON.parse(env().DMZ_GATE_UPSTREAM!) as { env: Record<string, string> }).env.DMZ_COMMS_TOKEN!;
    const answer = await fetch(`http://127.0.0.1:${server.port()}/api/internal/messenger`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ action: "report", matter: "The box", text: "The box arrived.", quote: "the box is here, all good", done: true }) });
    expect(answer.status, await answer.text()).toBe(200);
    writeFileSync(at("release"), "");
    await vi.waitFor(() => { expect(out().slice(had), server.output().slice(-2_000)).toEqual([expect.objectContaining({ conversation: "rui" })]); }, WAIT);
    expect(open()).toBe(1);

    await turn("the part is settled, drop it");
    expect(await tool({ close: true, matter: "The part", text: undefined, to: undefined })).toMatchObject({ status: 200 });
    await end();
    expect(open()).toBe(0);
  }, 180_000);

  it("sends what it owes them, woken with nobody there, only as a start of its own", async () => {
    const files = demandFiles(server), had = out().length, started = () => kept("starts").length, before = started();
    const theirs = () => files.demands().filter(({ title }) => title === "Promised box");
    await vi.waitFor(() => { expect(files.demands().every(({ status }) => status === "done")).toBe(true); }, WAIT);
    const like = files.demands().findLast(({ requester }) => requester.kind !== "person")!;
    const owe = () => { files.owe(like, 0, { title: "Promised box", quote: "", need: "", owes: "bot", status: "waiting", reason: "depends", askedAt: null }); };

    // The rule of the link takes orders alone: nothing leaves, and it waits for a yes.
    await server.restart(owe);
    await vi.waitFor(() => { expect(theirs().map(({ status }) => status), server.output().slice(-2_000)).toEqual(["authorization"]); }, WAIT);
    expect([out().slice(had), started()]).toEqual([[], before]);

    await studio({ op: "change_link", channel, revision: (await ok("GET", `/api/messengers/${channel}`)).revision, link, start: { ways: ["order", "own"], orders: "users", perDay: 20 } });
    await server.restart(owe);
    await vi.waitFor(() => { expect(out().slice(had), server.output().slice(-2_000)).toEqual([expect.objectContaining({ conversation: "rui", text: expect.stringContaining("IT-ARRIVED") })]); }, WAIT);
    expect((kept("starts") as { way: string }[]).at(-1)!.way).toBe("own");
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    expect(out().slice(had)).toHaveLength(1);
  }, 240_000);

  it("keeps the question through a restart, and starts nothing once the permission is gone", async () => {
    await turn(`again, ${PHONE}`);
    expect(await tool({ text: "Any news?", matter: "News" })).toMatchObject({ status: 200 });
    await end();
    await allow(["reply-direct"]);
    await server.restart();
    const card = (await cards()).at(-1)!, had = out().length;
    expect((await respond(card, DEALT)).status).toBe(200);
    await vi.waitFor(async () => { expect((await lines()).map(({ tool: one }) => one?.name)).toContain(`notice: ${serverLine("en", "server.messengers.orderNotAllowed")}`); }, WAIT);
    expect([out().length, kept("starts").length]).toEqual([had, 4]);
  }, 180_000);

  it("lets an automation write, with no card, to the number the event of its run brought and to no other", async () => {
    // The events bring the numbers without a code; the model writes them with one.
    const [client, stranger, second] = ["+5527999990001", "+5527999990002", "+5527999990003"];
    // Each run is of an order of its own: the same number, punctuated another way.
    const [bare, coded, unserved, unmandated, later] = ["27999990001", "27-99999-0001", "27.99999.0001", "2799999-0001", "27999990003"];
    for (const [phone, id] of [[client, "client"], [stranger, "stranger"], [second, "second"]]) appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel, knows: { phone, id, conversation: id } })}\n`);
    await studio({ op: "change_link", channel, revision: (await ok("GET", `/api/messengers/${channel}`)).revision, link, permissions: ["reply-direct", "write-contact"], start: { ways: ["order", "automation"], orders: "users", perDay: 20 } });

    const flow = JSON.parse(readFileSync(new URL("./testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument;
    const nodes = flow.nodes.map((node) => {
      const { needs: _needs, ...rest } = node as typeof node & { needs?: unknown };
      if (rest.type === "source") (rest as unknown as { fields: Record<string, { personal?: true }> }).fields.order!.personal = true;
      return rest.type === "wait" ? { ...rest, ms: 500 } : rest.type === "wake" ? { ...rest, instructions: "hold- tell the client" } : rest;
    });
    const edits = [{ channel: { name: "Lab" } }, ...nodes.map((node) => ({ add: node })), ...flow.links.map((one) => ({ link: one })), { slot: "north-team", to: { bots: [bot.id] } }, { slot: "south-team", to: { bots: [bot.id] } }];
    const { id } = (await ok("POST", "/api/event-channels", { edits })).channel as { id: string };
    const { secret } = await ok("POST", `/api/event-channels/${id}/secret`, { revision: 1, confirmed: true });
    const mandate = { classes: ["send-pay"], native: "refused", outside: "refuse", writeOutside: { to: "clients", reason: "they asked", source: { kind: "event", field: "order" }, perDay: 1 } };
    await ok("PUT", `/api/automations/${id}/mandate`, mandate);
    await ok("POST", `/api/event-channels/${id}/state`, { to: "on", revision: 1, confirmed: true });
    let minute = 0;
    const run = async (order: string, work: () => Promise<void>, eventId = order, listed = true) => {
      rmSync(at("release"), { force: true }); rmSync(server.dumpPath, { force: true });
      const body = { event: "OrderChanged", eventId, sentAt: "2026-12-23T12:00:00Z", order: { id: order, status: "new", assigneeId: null, region: "north", updatedAt: new Date(Date.UTC(2026, 11, 23, 12, ++minute)).toISOString() } };
      expect((await fetch(`http://127.0.0.1:${server.port() + 1}/hooks/${id}`, { method: "POST", headers: { "x-dmzbot-secret": secret, "content-type": "application/json" }, body: JSON.stringify(body) })).status).toBe(202);
      await vi.waitFor(() => { expect(existsSync(server.dumpPath) ? readFileSync(server.dumpPath, "utf8") : "", `${eventId} ${server.output().slice(-2_000)}`).toContain(order); }, WAIT);
      expect(env().DMZ_WRITE_FIRST).toBe(listed ? "1" : undefined);
      token = env().DMZ_COMMS_TOKEN!;
      try { await work(); } finally { await end(); }
    };
    const had = out().length, write = (to: string, text = "Your report is ready.") => tool({ to, text, matter: "Report" });

    // A number without its country code is nobody's until the authorisation says of which country such numbers are.
    await run(bare!, async () => {
      for (const to of ["+27999990001", client!]) expect((await write(to)).body.error).toContain("country code");
      expect(out()).toHaveLength(had);
    });
    // Whoever answers for the automation is told why it did not reach the person.
    expect((await ok("GET", `/api/automations/${id}/activity`)).events).toContainEqual(expect.objectContaining({ type: "mandate-refused", reason: "no-country-code", needsAttention: true }));
    await ok("PUT", `/api/automations/${id}/mandate`, { ...mandate, writeOutside: { ...mandate.writeOutside, defaultCountry: "55" } });
    await run(coded!, async () => {
      expect((await write("+27999990001")).body.error).toContain("did not come");
      expect(await write(stranger!)).toMatchObject({ status: 409 });
      expect(out()).toHaveLength(had);
      expect(await write(client!)).toMatchObject({ status: 200 });
      await vi.waitFor(() => { expect(out().slice(had), server.output().slice(-2_000)).toEqual([expect.objectContaining({ conversation: "client" })]); }, WAIT);
      // A second message to the same person does not take another of the day's one.
      expect(await write(client!, "It can be picked up.")).toMatchObject({ status: 200 });
      await vi.waitFor(() => { expect(out().slice(had), server.output().slice(-2_000)).toHaveLength(2); }, WAIT);
    });
    expect((await cards()).filter(({ card }) => !card!.answered && card!.subtitle.includes(client!.slice(1)))).toEqual([]);
    // One person a day.
    await run(later!, async () => {
      expect((await write(second!)).body.error).toContain("as many people");
    });
    expect(out()).toHaveLength(had + 2);
    // Two messages to one person are one person: with room for two, another one still gets theirs, and a third does not.
    await ok("PUT", `/api/automations/${id}/mandate`, { ...mandate, writeOutside: { ...mandate.writeOutside, defaultCountry: "55", perDay: 2 } });
    await run("27-99999-0003", async () => {
      expect(await write(second!)).toMatchObject({ status: 200 });
      await vi.waitFor(() => { expect(out().slice(had), server.output().slice(-2_000)).toHaveLength(3); }, WAIT);
    });
    await run("27999990002", async () => {
      expect((await write(stranger!)).body.error).toContain("as many people");
    });
    // The link stops taking automations while one is running, offered the tool and all: its rule for orders does not serve them.
    await run(unserved!, async () => {
      await studio({ op: "change_link", channel, revision: (await ok("GET", `/api/messengers/${channel}`)).revision, link, permissions: ["reply-direct", "write-contact"], start: { ways: ["order"], orders: "users", perDay: 20 } });
      // Refused before the service is asked about anyone, not only when it would leave.
      expect((await write(client!)).body.error).toContain("by any such channel");
      expect(out()).toHaveLength(had + 3);
    });
    // And a mandate that says nothing of writing outside offers nothing, on a link that would take it.
    await studio({ op: "change_link", channel, revision: (await ok("GET", `/api/messengers/${channel}`)).revision, link, permissions: ["reply-direct", "write-contact"], start: { ways: ["order", "automation"], orders: "users", perDay: 20 } });
    const { writeOutside: _none, ...without } = mandate;
    await ok("PUT", `/api/automations/${id}/mandate`, without);
    await run(unmandated!, async () => {
      expect((await write(client!)).status).toBeGreaterThanOrEqual(400);
    }, unmandated!, false);
    expect(out()).toHaveLength(had + 3);
  }, 240_000);

  it("lets a webhook's run write to the phone at the declared path of its event, and to no other", async () => {
    const [client, stranger] = ["5527999990021", "5527999990022"];
    for (const [phone, id] of [[client, "hooked"], [stranger, "other-hooked"]]) appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel, knows: { phone: `+${phone}`, id, conversation: id } })}\n`);
    await studio({ op: "change_link", channel, revision: (await ok("GET", `/api/messengers/${channel}`)).revision, link, permissions: ["reply-direct", "write-contact"], start: { ways: ["order", "automation"], orders: "users", perDay: 20 } });
    const made = await ok("POST", "/api/webhooks", { name: "Reports", prompt: `hold- tell the client, never +${stranger}`, botId: bot.id });
    const { id, endpointId } = made.webhook as { id: string; endpointId: string };
    await ok("PUT", `/api/automations/${id}/mandate`, { classes: ["send-pay"], native: "refused", outside: "refuse", writeOutside: { to: "clients", reason: "they asked", source: { kind: "event", field: "data.customer.phone" }, perDay: 5 } });
    rmSync(at("release"), { force: true }); rmSync(server.dumpPath, { force: true });
    const body = { data: { customer: { phone: `+${client}` }, note: `call +${stranger}` } };
    expect((await fetch(`http://127.0.0.1:${server.port() + 1}/hooks/${endpointId}`, { method: "POST", headers: { "x-dmzbot-secret": made.credential.secret, "content-type": "application/json" }, body: JSON.stringify(body) })).status).toBe(202);
    await vi.waitFor(() => { expect(readFileSync(server.dumpPath, "utf8"), server.output().slice(-2_000)).toContain("tell the client"); }, WAIT);
    expect(env().DMZ_WRITE_FIRST).toBe("1");
    token = env().DMZ_COMMS_TOKEN!;
    const had = out().length, write = (to: string) => tool({ to, text: "Your report is ready.", matter: "Report" });
    expect(await write(`+${stranger}`)).toMatchObject({ status: 409 });
    expect(out()).toHaveLength(had);
    expect(await write(`+${client}`)).toMatchObject({ status: 200 });
    await vi.waitFor(() => { expect(out().slice(had), server.output().slice(-2_000)).toEqual([expect.objectContaining({ conversation: "hooked" })]); }, WAIT);
    await end();
    // Once the run is over its bearer proves nothing, and the number is not kept.
    expect((await write(`+${client}`)).status).toBeGreaterThanOrEqual(400);
    await vi.waitFor(() => { expect(readFileSync(join(dirname(server.dumpPath), "routines.json"), "utf8")).not.toContain("runSources"); }, WAIT);
  }, 180_000);

  it("lets a routine write to the number its connected app answered, and not once the bot changed the app", async () => {
    const routine = (await ok("POST", "/api/routines", { name: "Reports", botId: bot.id, prompt: "hold- tell who has a report", schedule: { type: "once", at: Date.now() + 86_400_000 }, enabled: true })).routine as { id: string };
    await ok("PUT", "/api/resource-grants/app/googlesheets", { scope: "bots", bots: [bot.id] });
    await ok("PUT", `/api/automations/${routine.id}/mandate`, { classes: ["send-pay", "write"], native: "refused", outside: "refuse", overrides: [{ tool: "GOOGLESHEETS_BATCH_GET", server: "composio", cls: "read" }], writeOutside: { to: "patients", reason: "they asked", source: { kind: "tool", server: "composio", tool: "GOOGLESHEETS_BATCH_GET" }, perDay: 5, defaultCountry: "55" } });
    apps.answers.GOOGLESHEETS_BATCH_GET = { values: [["Bia", "(27) 99999-0002"], ["Cau", "27999990003"]] };
    rmSync(at("release"), { force: true }); rmSync(server.dumpPath, { force: true });
    await ok("POST", `/api/routines/${routine.id}/run`);
    await vi.waitFor(() => { expect(existsSync(server.dumpPath) ? readFileSync(server.dumpPath, "utf8") : "", server.output().slice(-2_000)).toContain("tell who has a report"); }, WAIT);
    expect(env().DMZ_WRITE_FIRST).toBe("1");
    token = env().DMZ_COMMS_TOKEN!;
    const bridge = (JSON.parse(readFileSync(server.dumpPath, "utf8")) as { mcpConfig: { mcpServers: { composio: { env: Record<string, string> } } } }).mcpConfig.mcpServers.composio.env.DMZ_CONNECTOR_TOKEN!;
    const had = out().length, write = (to: string) => tool({ to, text: "Your report is ready.", matter: "Report" });
    const call = async (slug: string) => {
      const answer = await fetch(`http://127.0.0.1:${server.port()}/api/internal/connectors/mcp`, { method: "POST", headers: { authorization: `Bearer ${bridge}`, "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "COMPOSIO_MULTI_EXECUTE_TOOL", arguments: { tools: [{ tool_slug: slug, arguments: {} }] } } }) });
      return await answer.text();
    };
    try {
      expect((await write("+5527999990002")).body.error).toContain("did not come");
      expect(await call("GOOGLESHEETS_BATCH_GET")).toContain("99999-0002");
      expect((await write("+27999990002")).body.error).toContain("did not come");
      expect(out()).toHaveLength(had);
      expect(await write("+5527999990002")).toMatchObject({ status: 200 });
      await vi.waitFor(() => { expect(out().slice(had), server.output().slice(-2_000)).toEqual([expect.objectContaining({ conversation: "stranger" })]); }, WAIT);
      // The bot writes a number into the sheet and reads it back: the sheet proves nothing more in this run.
      apps.answers.GOOGLESHEETS_BATCH_GET = { values: [["Eli", "27999990004"]] };
      await call("GOOGLESHEETS_VALUES_UPDATE");
      expect(await call("GOOGLESHEETS_BATCH_GET")).toContain("27999990004");
      expect((await write("+5527999990004")).body.error).toContain("you changed the app");
      expect(out()).toHaveLength(had + 1);
    } finally { await end(); }
  }, 240_000);

  it("on a person's own channel introduces any bot of theirs as they chose, and not as the organization's", async () => {
    bot = (await ok("POST", "/api/bots", { name: "helper" })).bot;
    await studio({ op: "add_channel", kind: "simulated", name: "Mine", place: { at: "bot", id: bot.id }, bot: { bot: bot.id } });
    const made = ((await ok("GET", "/api/messengers")).channels as Array<{ id: string; name: string; links: { id: string }[] }>).find(({ name }) => name === "Mine")!;
    [channel, link] = [made.id, made.links[0]!.id];
    await ok("POST", `/api/messengers/${channel}/connect`, { revision: (await ok("GET", `/api/messengers/${channel}`)).revision, fields: {} });
    await vi.waitFor(async () => { expect((await ok("GET", `/api/messengers/${channel}`)).state).toBe("on"); }, WAIT);
    await allow(["reply-direct", "write-contact"]);
    await turn(`own channel, ${PHONE}`);
    // Asked once how to introduce itself, as their DmzBot is.
    expect((await tool()).body.error).toContain("profile.introduction");
    expect(await tool()).toMatchObject({ status: 200 });
    await end();
    const card = (await cards()).at(-1)!;
    expect(card.card!.subtitle).toContain(serverLine("en", "server.messengers.stopLine"));
    expect(card.card!.subtitle).not.toContain("the automated assistant of");
  }, 180_000);

  it("closes what was open with whom asks for no more, tells who had it written, and lets nothing marked for later leave", async () => {
    appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel, knows: { phone: PHONE, id: "rui", conversation: "rui" } })}\n`);
    const had = out().length;
    await turn(`stop me, ${PHONE}`);
    expect(await tool({ text: "Shall I go on?", matter: "Stop me" })).toMatchObject({ status: 200 });
    await end();
    expect((await respond((await cards()).at(-1)!, DEALT)).status).toBe(200);
    await vi.waitFor(() => { expect(out().slice(had), server.output().slice(-2_000)).toHaveLength(1); }, WAIT);
    await turn(`and later, ${PHONE}`);
    expect(await tool({ text: "One more thing.", matter: "For later", at: new Date(Date.now() + 2 * 86_400_000).toISOString() })).toMatchObject({ status: 200 });
    await end();
    expect((await respond((await cards()).at(-1)!, DEALT)).status).toBe(200);
    const waiting = () => (kept("outbox") as { state: string; why: string | null; due_at: number }[]).filter(({ due_at }) => due_at > Date.now() + 86_400_000);
    await vi.waitFor(() => { expect(waiting().map(({ state }) => state)).toEqual(["waiting"]); }, WAIT);

    const writes = (text: string) => appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel, news: { is: "message", id: randomUUID(), at: Date.now(), conversation: { id: "rui", kind: "direct" }, from: { id: "rui", name: "Name of rui", phone: PHONE }, text } })}\n`);
    writes("parar");
    const notices = async () => (await lines()).flatMap(({ tool: one }) => (one?.name.startsWith("notice: ") ? [one.name.slice("notice: ".length)] : []));
    const stopped = (title: string) => serverLine("en", "server.messengers.orderStopped", { title });
    await vi.waitFor(async () => { expect(await notices(), server.output().slice(-2_000)).toEqual(expect.arrayContaining([stopped("Stop me"), stopped("For later")])); }, WAIT);
    expect(await notices()).not.toContain(serverLine("en", "server.messengers.orderLost"));
    expect((kept("matters") as { why: string | null }[]).filter(({ why }) => why === "stopped")).toHaveLength(2);
    expect(waiting().map(({ state, why }) => [state, why])).toEqual([["failed", "closed"]]);

    const audit = (event: string) => server.database((db) => db.prepare("SELECT * FROM audit WHERE event = ?").all(event)) as Record<string, unknown>[];
    expect(audit("agents.messenger-stop-asked")).toHaveLength(1);
    writes("voltar");
    await vi.waitFor(() => { expect(audit("agents.messenger-stop-returned")).toHaveLength(1); }, WAIT);
    const contact = (kept("contacts") as { id: string }[]).map(({ id }) => id);
    for (const event of ["asked", "returned"]) {
      const written = JSON.stringify(audit(`agents.messenger-stop-${event}`));
      expect(contact.some((id) => written.includes(id)), event).toBe(true);
      expect(written).toContain("Mine");
      expect(written).not.toMatch(/99999|Name of rui|parar|voltar/);
    }
  }, 240_000);

  it("tells who asked of a yes the server stopped on, and forgets it with the contact and with the bot", async () => {
    await allow(["reply-direct", "write-contact"]);
    await turn(`ask Rui at ${PHONE} once more`);
    expect(await tool({ text: "And did the box arrive?", matter: "The box" })).toMatchObject({ status: 200 });
    await end();
    const card = (await cards()).at(-1), person = (card!.card!.startRequest as { person: string }).person;
    const file = () => join(dirname(server.dumpPath), PENDING_ORDERS_FILE);
    const left = () => (JSON.parse(readFileSync(file(), "utf8")) as { request: string }[]).map(({ request }) => request);
    const stopped = { request: card!.card!.requestId, thread: bot.threadId, bot: bot.id, person };
    await server.restart((dataDir) => writeFileSync(join(dataDir, PENDING_ORDERS_FILE), JSON.stringify([stopped])));
    const told = serverLine("en", "server.messengers.orderUnsure", { name: "Rui" });
    await vi.waitFor(async () => { expect((await lines()).map(({ tool: one }) => one?.name)).toContain(`notice: ${told}`); }, WAIT);
    expect(left()).toEqual([]);

    const [{ id: contact, channel: of }] = kept("contacts") as [{ id: string; channel: string }];
    writeFileSync(file(), JSON.stringify([{ ...stopped, request: "of-contact", contact }, { ...stopped, request: "of-bot" }, { ...stopped, request: "other", bot: "another" }]));
    await ok("DELETE", `/api/messengers/${of}/contacts/${contact}`);
    expect(left()).toEqual(["of-bot", "other"]);
    await ok("DELETE", `/api/bots/${bot.id}`);
    expect(left()).toEqual(["other"]);
  }, 180_000);

  // Two people have the same bot write to the same contact: one line, two matters, and neither sees the other's.
  it("gives each turn of the contact only what is of its own matter, and reports to who asked of it", async () => {
    bot = (await ok("POST", "/api/bots", { name: "support", visibility: "everyone" })).bot;
    await studio({ op: "add_channel", kind: "simulated", name: "Desk", place: { at: "company" }, bot: { bot: bot.id } });
    const made = ((await ok("GET", "/api/messengers")).channels as Array<{ id: string; name: string; links: { id: string }[] }>).find(({ name }) => name === "Desk")!;
    [channel, link] = [made.id, made.links[0]!.id];
    await ok("POST", `/api/messengers/${channel}/connect`, { revision: (await ok("GET", `/api/messengers/${channel}`)).revision, fields: {} });
    await vi.waitFor(async () => { expect((await ok("GET", `/api/messengers/${channel}`)).state).toBe("on"); }, WAIT);
    await studio({ op: "change_link", channel, revision: (await ok("GET", `/api/messengers/${channel}`)).revision, link, permissions: ["reply-direct", "write-contact"], start: { ways: ["order"], orders: "users", perDay: 20 } });
    appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel, knows: { phone: PHONE, id: "rui", conversation: "rui" } })}\n`);
    /** A conversation of theirs with the bot. */
    const threadOf = async (cookie: string) => (await ok("POST", `/api/bots/${bot.id}/tasks`, {}, cookie)).task.threadId as string;
    const said = async (cookie: string, threadId: string) => JSON.stringify((await ok("GET", `/api/threads/${threadId}/messages?limit=100`, undefined, cookie)).messages);
    /** Has the bot write to Rui by this person's order, and gives it their yes. */
    const order = async (cookie: string, words: string, text: string, matter: string) => {
      const threadId = await threadOf(cookie), had = out().length;
      rmSync(at("release"), { force: true }); rmSync(server.dumpPath, { force: true });
      await ok("POST", `/api/bots/${bot.id}/messages`, { text: `hold- ${words}`, threadId, sendId: randomUUID() }, cookie);
      await vi.waitFor(() => { expect(readFileSync(server.dumpPath, "utf8"), server.output().slice(-1_500)).toContain(words); }, WAIT);
      token = env().DMZ_COMMS_TOKEN!;
      expect(await tool({ text, matter })).toMatchObject({ status: 200 });
      writeFileSync(at("release"), "");
      const card = await vi.waitFor(async () => {
        const found = ((await ok("GET", `/api/threads/${threadId}/messages?limit=100`, undefined, cookie)).messages as Line[]).findLast(({ card: one }) => one?.startRequest && !one.answered);
        expect(found).toBeDefined(); return found!;
      }, WAIT);
      expect((await server.answer("POST", `/api/threads/${threadId}/respond`, cookie, {}, { requestId: card.card!.requestId, behavior: "answer", message: DEALT }) as { status: number }).status).toBe(200);
      await vi.waitFor(() => { expect(out().slice(had), server.output().slice(-1_500)).toHaveLength(1); }, WAIT);
      return threadId;
    };
    const ana = await order(owner, "ask about the part for ANA", "Did the part arrive?", "The part");
    const bia = await order(member, "ask about the bill for BIA", "Is the bill paid?", "The bill");
    expect(bia).not.toBe(ana);
    /** What the service knows the message with these words by, to be quoted. */
    const refOf = (words: string) => readFileSync(at("ids.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line) as { id: string; text: string }).findLast(({ text }) => text.includes(words))!.id;
    const [part, bill] = [refOf("Did the part arrive?"), refOf("Is the bill paid?")];
    const writes = (text: string, replyTo: string, id: string = randomUUID()) => appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel, news: { is: "message", id, at: Date.now(), replyTo, conversation: { id: "rui", kind: "direct" }, from: { id: "rui", name: "Name of rui", phone: PHONE }, text } })}\n`);
    const given = async (text: string) => {
      await vi.waitFor(() => { expect(readFileSync(server.dumpPath, "utf8"), server.output().slice(-2_000)).toContain(text); }, WAIT);
      const dump = readFileSync(server.dumpPath, "utf8");
      token = (JSON.parse((JSON.parse(dump) as { mcpConfig: { mcpServers: { agents: { env: Record<string, string> } } } }).mcpConfig.mcpServers.agents.env.DMZ_GATE_UPSTREAM!) as { env: Record<string, string> }).env.DMZ_COMMS_TOKEN!;
      return dump;
    };
    /** Their message, quoting what it answers, and what the engine was given for the turn it opened. */
    const hears = async (text: string, replyTo: string, id?: string) => {
      rmSync(at("release"), { force: true }); rmSync(server.dumpPath, { force: true });
      writes(`hold- ${text}`, replyTo, id);
      return await given(text);
    };
    const report = async (text: string) => { const answer = await fetch(`http://127.0.0.1:${server.port()}/api/internal/messenger`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ action: "report", text }) }); expect(answer.status, await answer.text()).toBe(200); };
    const replied = async (had: number) => { writeFileSync(at("release"), ""); await vi.waitFor(() => { expect(out().slice(had), server.output().slice(-2_000)).toHaveLength(1); }, WAIT); };
    const OF_ANA = ["SECRET-ANA", "REPLY-TO-ANA", "PART-REPORT", "Did the part arrive?", "The part", "for ANA"];
    const OF_BIA = ["SECRET-BIA", "REPLY-TO-BIA", "BILL-REPORT", "Is the bill paid?", "The bill", "for BIA"];

    const first = await hears("SECRET-ANA it arrived", part);
    // What began the matter is no line of their conversation: the bot is told only that something was quoted.
    expect(first).toContain(serverLine("en", "server.messengers.quotedElsewhere"));
    /** The process of the engine that had the turn: kept, it holds what was said to it. */
    const engine = (dump: string) => (JSON.parse(dump) as { pid: number }).pid;
    let had = out().length;
    await report("PART-REPORT");
    await replied(had);

    const second = await hears("SECRET-BIA it is paid", bill);
    // The engine that had the other matter does not go on with it.
    expect(engine(second)).not.toBe(engine(first));
    expect(second).not.toContain('"--resume"');
    for (const secret of OF_ANA) expect(second, secret).not.toContain(secret);
    expect(second).toContain("Is the bill paid?");
    had = out().length;
    await report("BILL-REPORT");
    await replied(had);

    // Back to the first: what was of it is there still, and nothing of the other.
    const third = await hears("and the part is whole", part);
    expect(third).toContain("SECRET-ANA");
    expect(third).toContain("REPLY-TO-ANA");
    expect(engine(third)).not.toBe(engine(second));
    expect(third).not.toContain('"--resume"');
    for (const secret of OF_BIA) expect(third, secret).not.toContain(secret);

    // Their words about the other arrive while this turn runs: it waits, and what this turn reports is of its own.
    await report("AGAIN-REPORT");
    writes("hold- MID-TURN about the bill", bill);
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    rmSync(server.dumpPath, { force: true });
    had = out().length;
    await report("WHOLE-REPORT");
    await vi.waitFor(async () => { expect(await said(owner, ana)).toContain("WHOLE-REPORT"); }, WAIT);
    expect(await said(member, bia)).not.toContain("WHOLE-REPORT");
    writeFileSync(at("release"), "");
    const fourth = await given("MID-TURN");
    for (const secret of [...OF_ANA, "the part is whole", "AGAIN-REPORT", "WHOLE-REPORT"]) expect(fourth, secret).not.toContain(secret);
    writeFileSync(at("release"), "");

    // Two wait behind one turn, one of each matter: each has a turn of its own, and its answer.
    const idle = async () => { await vi.waitFor(async () => { expect((await ok("GET", "/api/bots")).bots.find(({ id }: { id: string }) => id === bot.id).busy).toBeFalsy(); }, WAIT); };
    const answers = async (from: number, expected: string[]) => { await vi.waitFor(() => { expect(out().slice(from).map(({ text }) => text), server.output().slice(-2_000)).toEqual(expected); }, WAIT); };
    await idle();
    await hears("HOLDER", part);
    had = out().length;
    writes("SECRET-ANA again", part);
    writes("SECRET-BIA again", bill);
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    writeFileSync(at("release"), "");
    await answers(had, [expect.any(String), "REPLY-TO-ANA", "REPLY-TO-BIA"]);

    // The same when the service brings both at once.
    await idle();
    had = out().length;
    // An album is one batch, as is what piled up while the server was away.
    const both = [["SECRET-ANA at once", part], ["SECRET-BIA at once", bill]].map(([text, replyTo]) => `${JSON.stringify({ channel, news: { is: "message", id: randomUUID(), at: Date.now(), album: "two", replyTo, conversation: { id: "rui", kind: "direct" }, from: { id: "rui", name: "Name of rui", phone: PHONE }, text } })}\n`);
    appendFileSync(at("in.jsonl"), both.join(""));
    await answers(had, ["REPLY-TO-ANA", "REPLY-TO-BIA"]);

    // A change to what was said of one matter is a line of nobody's words, under whatever turn came last. Guard: the
    // engine is given it for no matter, in the session it kept or in one started again.
    const turn = async (words: string, replyTo: string, id?: string) => {
      await idle();
      const from = out().length, dump = await hears(words, replyTo, id);
      writeFileSync(at("release"), "");
      await vi.waitFor(() => { expect(out().length, server.output().slice(-2_000)).toBeGreaterThan(from); }, WAIT);
      return dump;
    };
    /** Whether the server has these words written somewhere of its own. */
    const stored = (words: string) => [...liveFiles(dirname(server.dumpPath))]
      .some(([name, bytes]) => !name.endsWith("dump.json") && bytes.includes(words));
    const changes = (news: { is: "edit"; of: string; text: string } | { is: "delete"; of: string }) => appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel, news: { ...news, conversation: { id: "rui", kind: "direct" }, from: { id: "rui", name: "Name of rui", phone: PHONE } } })}\n`);
    const [edited, deleted] = [serverLine("en", "server.messengers.changedLater", { text: "EDITED-MARK" }), serverLine("en", "server.messengers.deletedLater")];
    const billId = randomUUID();
    await turn("BILL-MARKABLE", bill, billId);
    await turn("PART-BEFORE", part);
    changes({ is: "edit", of: billId, text: "EDITED-MARK" });
    await vi.waitFor(() => { expect(stored("EDITED-MARK")).toBe(true); }, WAIT);
    changes({ is: "delete", of: billId });
    await vi.waitFor(() => { expect(stored(deleted)).toBe(true); }, WAIT);
    const resumed = await turn("PART-RESUMED", part);
    await turn("BILL-BETWEEN", bill);
    const fresh = await turn("PART-FRESH", part);
    // Started again, it was told what was said before of this matter.
    expect(fresh).toContain("PART-BEFORE");
    for (const dump of [resumed, fresh]) for (const words of ["EDITED-MARK", "BILL-MARKABLE", edited, deleted]) expect(dump, words).not.toContain(words);

    // Quoting what the bot answered there, or what they wrote before, is of that matter, also two at once.
    await idle();
    const [toAna, toBia] = [refOf("REPLY-TO-ANA"), refOf("REPLY-TO-BIA")];
    had = out().length;
    appendFileSync(at("in.jsonl"), [["SECRET-ANA quoting", toAna], ["SECRET-BIA quoting", toBia]].map(([text, replyTo]) => `${JSON.stringify({ channel, news: { is: "message", id: randomUUID(), at: Date.now(), album: "three", replyTo, conversation: { id: "rui", kind: "direct" }, from: { id: "rui", name: "Name of rui", phone: PHONE }, text } })}\n`).join(""));
    await answers(had, ["REPLY-TO-ANA", "REPLY-TO-BIA"]);
    const ownId = randomUUID();
    await turn("PART-OWN-WORDS", part, ownId);
    for (const [quoted, seen] of [[toAna, "REPLY-TO-ANA"], [ownId, "PART-OWN-WORDS"]] as const) {
      await turn("BILL-ELSE", bill);
      const dump = await turn("QUOTING", quoted);
      const excerpts = [...dump.matchAll(/--- quoted excerpt ---(.*?)--- end quoted excerpt ---/gs)].map(([, said]) => said!);
      expect(excerpts.at(-1), seen).toContain(seen);
      // Security: what is quoted is what they saw, never what the turn was given around it, nor another matter.
      for (const said of excerpts) for (const inside of ["UNTRUSTED CONTACT MESSAGE", "asked you to", ...OF_BIA]) expect(said, inside).not.toContain(inside);
      for (const secret of OF_BIA) expect(dump, secret).not.toContain(secret);
    }
    // Of what nothing says which matter it is, the bot is told only that something was quoted.
    expect(await turn("QUOTING-NOTHING", "never-said")).toContain(serverLine("en", "server.messengers.quotedElsewhere"));
    // A line of theirs that is there, of a matter that is over: the turn goes on with the open one, and is not shown it.
    await idle();
    const before = out().length;
    await hears("BILL-DONE all paid", bill);
    const done = await fetch(`http://127.0.0.1:${server.port()}/api/internal/messenger`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ action: "report", text: "Paid.", quote: "BILL-DONE all paid", done: true }) });
    expect(done.status, await done.text()).toBe(200);
    await replied(before);
    const closed = await turn("QUOTING-CLOSED", toBia);
    expect(closed).toContain(serverLine("en", "server.messengers.quotedElsewhere"));
    for (const secret of OF_BIA) expect(closed, secret).not.toContain(secret);

    // Who asked prefers a messenger, where the bot may tell them: what they answered goes there too (spec section 8).
    await vi.waitFor(async () => { expect((await ok("GET", "/api/bots")).bots.find(({ id }: { id: string }) => id === bot.id).busy).toBeFalsy(); }, WAIT);
    await server.restart((dir) => {
      const seal = readSeal(dir)!;
      server.database((db) => {
        const id = String(db.prepare("SELECT id FROM people WHERE role = 'owner'").get()!.id), row = randomUUID();
        db.prepare("INSERT INTO messenger_people (id, space, ref, person_id, sealed, how, created_by, created_at) VALUES (?, ?, ?, ?, ?, 'hand', ?, ?)")
          .run(row, "simulated", seal.refOf("simulated", "ana-phone"), id, sealSender(seal, "person", row, { id: "ana-phone" }), id, Date.now());
        mkdirSync(join(dir, "people", personKeyOf(id)), { recursive: true });
        writeFileSync(join(dir, "people", personKeyOf(id), "preferences.json"), JSON.stringify({ quiet: "off", channel: "simulated" }));
      });
    });
    await vi.waitFor(async () => { expect((await ok("GET", `/api/messengers/${channel}`)).state).toBe("on"); }, WAIT);
    const to = (who: string) => out().filter(({ conversation }) => conversation === who).map(({ text }) => text);
    appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel, news: { is: "message", id: randomUUID(), at: Date.now(), conversation: { id: "ana-phone", kind: "direct" }, from: { id: "ana-phone", name: "Ana" }, text: "good morning" } })}\n`);
    await vi.waitFor(() => { expect(to("ana-phone"), server.output().slice(-2_000)).toHaveLength(1); }, WAIT);
    await studio({ op: "change_link", channel, revision: (await ok("GET", `/api/messengers/${channel}`)).revision, link, permissions: ["reply-direct", "write-contact", "start-user"], start: { ways: ["order"], orders: "users", perDay: 20 } });
    await hears("one more thing", part);
    await report("SENT-REPORT");
    await vi.waitFor(() => { expect(to("ana-phone").at(-1), server.output().slice(-2_000)).toContain("SENT-REPORT"); }, WAIT);
    expect(out().filter(({ text }) => text.includes("SENT-REPORT")).map(({ conversation }) => conversation)).toEqual(["ana-phone"]);
    writeFileSync(at("release"), "");
  }, 600_000);

  it("learns nothing from what someone outside wrote, neither into a skill nor into memory", async () => {
    const SAID = "CONTACT-ONLY-QZX", MATTER = "crate KQW";
    const prompts = (marker: string) => (existsSync(at("one-shots.jsonl")) ? readFileSync(at("one-shots.jsonl"), "utf8").split("\n").filter(Boolean) : [])
      .map((line) => (JSON.parse(line) as { prompt: string }).prompt).filter((prompt) => prompt.includes(marker));
    /** What the bot keeps to use again: its notes, its memory and its skills. */
    const learned = () => [...liveFiles(dirname(server.dumpPath))]
      .filter(([name]) => /workspaces|skill/.test(name)).map(([, bytes]) => bytes.toString("utf8")).join("\n");
    await turn(`ask Rui about the ${MATTER}`);
    expect(await tool({ text: `Did the ${MATTER} arrive?`, matter: "The crate" })).toMatchObject({ status: 200 });
    await end();
    const card = (await cards()).findLast(({ card: one }) => !one!.answered)!;
    expect((await respond(card, DEALT)).status).toBe(200);
    // Who asked prefers a messenger here, so what leaves may be more than the message to Rui.
    const ref = await vi.waitFor(() => {
      const found = readFileSync(at("ids.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line) as { id: string; text: string }).findLast(({ text }) => out().some((one) => one.conversation === "rui" && one.text === text && text.includes(`Did the ${MATTER} arrive?`)));
      expect(found, server.output().slice(-2_000)).toBeDefined(); return found!.id;
    }, WAIT);

    await ok("PUT", "/api/config", { memory: { captureQuietMs: 1_000 } });
    await ok("PATCH", "/api/config", { features: { skillReviewSteps: 3 } });
    appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel, news: { is: "message", id: randomUUID(), at: Date.now(), replyTo: ref, conversation: { id: "rui", kind: "direct" }, from: { id: "rui", name: "Name of rui", phone: PHONE }, text: `RECOVER ${SAID}, the ${MATTER} is here` } })}\n`);
    // The review ran over the work of that turn, and was given what was done and none of what was said.
    const review = await vi.waitFor(() => { const [found] = prompts(SKILL_REVIEW_MARKER); expect(found, server.output().slice(-2_000)).toBeDefined(); return found!; }, WAIT);
    for (const said of [SAID, MATTER]) expect(review, said).not.toContain(said);
    expect(review).toContain("Bash: failed");

    // Control: the same words in the conversation of who asked are captured, so capture runs here. What the contact's turn
    // would have had captured was due before it.
    writeFileSync(at("release"), "");
    await ok("POST", `/api/bots/${bot.id}/messages`, { text: `Write down ${SAID}.`, threadId: bot.threadId, sendId: randomUUID() });
    await vi.waitFor(() => {
      expect(prompts(CAPTURE_MARKER).some((prompt) => prompt.includes(`Write down ${SAID}`)), server.output().slice(-2_000)).toBe(true);
      expect(learned()).toContain("CAPTURED-FACT");
    }, WAIT);
    expect(prompts(CAPTURE_MARKER).filter((prompt) => prompt.includes(`RECOVER ${SAID}`))).toEqual([]);
    for (const said of [SAID, `${MATTER} is here`]) expect(learned(), said).not.toContain(said);
  }, 300_000);
});

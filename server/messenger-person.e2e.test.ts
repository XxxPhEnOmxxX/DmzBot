// A linked person talks with their own DmzBot by a messenger, on a real server with a fake engine and the simulated
// service (testing/simulated-messenger-hooks.mjs): one conversation, and each answer where its question came from.
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createOrg } from "./identity/org.ts";
import { createMessengers } from "./identity/messengers.ts";
import { readSeal } from "./messengers/seal.ts";
import { sealSender } from "./messengers/sender.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";
import { personKeyOf } from "./person-key.ts";

type Line = { role: string; kind: string; text?: string; turnSucceeded?: boolean; tool?: { name: string } };
const WAIT = { timeout: 40_000, interval: 150 }, TOKEN = "invitationTokenOf22chr";

describe("a person's conversation by a messenger", () => {
  let folder: string, unlinked: string, server: IdentityServer, ana: string, before: string, linked: string, guest: string, bot: { id: string; threadId: string }, channel: string;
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

  const ownBot = async (who: string) => ((await server.answer("GET", "/api/bots", who)).body.bots as Array<typeof bot & { defaultBot?: object }>).find((one) => one.defaultBot)!;
  /** What the engine is given for the first line someone writes to their own DmzBot on the web, less what no two people share. */
  const webTurn = async (who: string): Promise<string> => {
    const { id, threadId } = await ownBot(who);
    expect((await server.answer("POST", `/api/bots/${id}/messages`, who, {}, { text: "same-turn as ever", threadId })).status).toBeLessThan(300);
    await vi.waitFor(async () => {
      expect(readFileSync(server.dumpPath, "utf8")).toContain("same-turn");
      const { messages } = (await server.answer("GET", `/api/threads/${threadId}/messages?limit=20`, who)).body as { messages: Line[] };
      expect(messages.some(({ role, kind, turnSucceeded }) => role === "bot" && kind === "text" && turnSucceeded)).toBe(true);
    }, WAIT);
    const { argv, prompt, systemPrompt, mcpConfig } = JSON.parse(readFileSync(server.dumpPath, "utf8")) as Record<string, unknown>;
    expect([systemPrompt, mcpConfig].every(Boolean)).toBe(true);
    return JSON.stringify({ argv, prompt, systemPrompt, mcpConfig }, null, 1).replaceAll(threadId, "<thread>").replaceAll(`127.0.0.1:${server.port()}`, "<server>")
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "<id>").replace(/("DMZ_(?:COMMS_TOKEN|MCP_TOKEN_\w+)": ")[^"]+/g, "$1<token>").replace(/person\d/gi, "<person>").replace(/\bp_[\w-]{22}/g, "<key>").replace(/(Current time when this message was sent: )[^\\]+/g, "$1<clock>").replace(/dmz-claude-\w+/g, "<launch>")
      .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "<time>").replaceAll("\\n", "\n");
  };

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "dmz-messenger-e2e-"));
    writeFileSync(at("replies.json"), JSON.stringify({ "good morning": "Morning, Ana.", "from the desk": "Seen on the web.", "hold-far": "Held far.", "hold-web": "Held web.", "look at this": "Looked.", "while away": "Back.", "still there": "Always." }));
    writeFileSync(at("calls.json"), JSON.stringify({ "hold-": [{ name: "Bash", input: { command: "sleep" }, hold: true }] }));
    server = await startIdentityServer({
      NODE_OPTIONS: `--import=${new URL("./testing/simulated-messenger-hooks.mjs", import.meta.url).href}`, DMZ_TEST_SIMULATED_MESSENGER: folder,
      FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_MARKER_REPLIES: at("replies.json"), FAKE_CLAUDE_TOOL_CALLS_FILE: at("calls.json"), FAKE_CLAUDE_RELEASE: at("release"),
    });
    server.ownerCookie();
    ana = server.cookieFor(["bots.create", "connectors.manage", "bots.manage", "bots.trust"]);
    [before, linked] = [server.cookieFor(["bots.create", "bots.manage"]), server.cookieFor(["bots.create", "bots.manage"])];
    guest = server.cookieFor(["bots.create", "bots.manage"]);
    bot = await ownBot(ana);
    unlinked = await webTurn(before);
    await server.restart((dataDir) => server.database((db) => {
      const idOf = (n: number) => String(db.prepare("SELECT id FROM people WHERE email = ?").get(`person${n}@example.test`)!.id), id = idOf(1), seal = readSeal(dataDir)!;
      const messengers = createMessengers(db, createOrg(db).read);
      messengers.judgeWith({ bot: () => null, ownBotOf: () => bot.id, gaps: () => ({}) });
      const made = messengers.add(id, { kind: "simulated", name: "Office", place: { at: "company" }, default: { own: true } });
      channel = messengers.change(id, made.id, made.revision, { on: true }).id;
      for (const [person, phone] of [[id, "ana-phone"], [idOf(3), "linked-phone"]] as const) {
        const row = randomUUID();
        db.prepare("INSERT INTO messenger_people (id, space, ref, person_id, sealed, how, created_by, created_at) VALUES (?, ?, ?, ?, ?, 'hand', ?, ?)")
          .run(row, "simulated", seal.refOf("simulated", phone), person, sealSender(seal, "person", row, { id: phone }), id, Date.now());
      }
      // As if mailed: this server sends no e-mail.
      db.prepare("INSERT INTO messenger_codes (id, kind, person_id, channel, code_ref, created_by, created_at, expires_at) VALUES ('invite-1', 'invite', ?, ?, ?, ?, ?, ?)")
        .run(idOf(4), channel, seal.refOf(`code/${channel}`, TOKEN), id, Date.now(), Date.now() + 3_600_000);
    }));
  }, 240_000);
  afterAll(async () => { await server?.stop(); rmSync(folder, { recursive: true, force: true }); });

  it("changes nothing of a turn asked for on the web", async () => {
    expect(await webTurn(linked)).toBe(unlinked);
  }, 90_000);

  it("is the one she has on the web, and answered where she wrote", async () => {
    writes("good morning");
    await vi.waitFor(() => { expect(out(), server.output().slice(-2_000)).toEqual(["Morning, Ana."]); }, WAIT);
    expect(await said("good morning")).toBe(1);
    await web("from the desk");
    await vi.waitFor(async () => { expect((await lines()).some(({ text }) => text === "Seen on the web.")).toBe(true); }, WAIT);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(out()).toEqual(["Morning, Ana."]);
  }, 90_000);

  it("is answered while the bot has twenty pieces of work open", async () => {
    const works = await Promise.all(Array.from({ length: 20 }, async () => ((await server.answer("POST", `/api/bots/${bot.id}/tasks`, ana, {}, {})).body.task as { threadId: string }).threadId));
    for (const threadId of works) expect((await server.answer("POST", `/api/bots/${bot.id}/messages`, ana, {}, { text: "hold-work", threadId })).status).toBeLessThan(300);
    const open = async () => ((await server.answer("GET", "/api/bots", ana)).body.bots as Array<{ id: string; tasks: Array<{ threadId: string; busy?: boolean; queued?: unknown }> }>)
      .find(({ id }) => id === bot.id)!.tasks.filter(({ threadId, busy }) => works.includes(threadId) && busy).length;
    await vi.waitFor(async () => { expect(await open()).toBeGreaterThan(0); }, WAIT);
    writes("still there");
    await vi.waitFor(() => { expect(out().at(-1)).toBe("Always."); }, WAIT);
    expect(await open(), "none of the work had to end for it").toBeGreaterThan(0);
    expect(out().filter((text) => text !== "Always.")).toEqual(["Morning, Ana."]);
    for (const threadId of works) await server.answer("POST", `/api/bots/${bot.id}/interrupt`, ana, {}, { threadId });
    await vi.waitFor(async () => { expect(await open()).toBe(0); }, WAIT);
  }, 240_000);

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

  it("starts for who opened an invitation only once they say yes on the web, with the password again", async () => {
    const writesAs = (text: string, more: object = {}) => writes(text, { from: { id: "guest-phone", name: "Gui", phone: "+5511900001234" }, ...more }, "guest-phone");
    const mine = async () => (await server.answer("GET", "/api/me/messengers", guest)).body as { linked: unknown[]; codes: Array<{ id: string }> };
    writesAs(`DmzBot: ${TOKEN}`);
    await vi.waitFor(() => { expect(out("guest-phone"), server.output().slice(-2_000)).toHaveLength(1); }, WAIT);
    writesAs("good morning");
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    expect(out("guest-phone"), "one fixed notice, and no turn").toHaveLength(1);
    const { linked: none, codes } = await mine();
    expect([none, codes]).toEqual([[], [expect.objectContaining({ id: "invite-1", how: "invite", from: { name: "Gui", phoneEnd: "1234" } })]]);
    const yes = () => server.answer("POST", "/api/me/messengers/codes/invite-1/confirm", guest, {}, {});
    server.database((db) => { db.prepare("UPDATE sessions SET reauth_at = NULL WHERE person_id = (SELECT id FROM people WHERE email = 'person4@example.test')").run(); });
    expect(await yes()).toMatchObject({ status: 401, body: { code: "reauth_required" } });
    server.database((db) => { db.prepare("UPDATE sessions SET reauth_at = ? WHERE person_id = (SELECT id FROM people WHERE email = 'person4@example.test')").run(Date.now()); });
    expect((await yes()).status).toBe(200);
    expect(await mine()).toMatchObject({ linked: [{ how: "invite", name: "Gui" }], codes: [] });
    writesAs("good morning");
    await vi.waitFor(() => { expect(out("guest-phone").at(-1)).toBe("Morning, Ana."); }, WAIT);
  }, 90_000);

  it("is answered once, by the messenger, when another AI takes over the message its own could not", async () => {
    const had = out().length;
    await server.restart((dataDir) => {
      const cli = (name: string) => fileURLToPath(new URL(`./testing/${name}`, import.meta.url)), config = JSON.parse(readFileSync(join(dataDir, "config.json"), "utf8")) as Record<string, unknown>;
      writeFileSync(join(dataDir, "config.json"), JSON.stringify({ ...config, instances: {
        claude: { driver: "claudeAgent", config: { cli: cli("fake-claude-cli.ts") } },
        codex: { driver: "codex", displayName: "Limited", config: { cli: cli("fake-codex-app-server.ts") }, environment: { FAKE_CODEX_MODE: "usage-limit" } },
      } }));
    });
    const owner = server.ownerCookie(), models: Record<string, string> = {};
    await vi.waitFor(async () => {
      const { instances } = (await server.answer("GET", "/api/instances", owner)).body as { instances: Array<{ instanceId: string; models: { default: string; options: unknown[] } }> };
      for (const { instanceId, models: { default: model, options } } of instances) if (options.length) models[instanceId] = model;
      expect(models).toMatchObject({ claude: expect.any(String), codex: expect.any(String) });
    }, WAIT);
    const chosen = await server.answer("PATCH", `/api/bots/${bot.id}`, ana, {}, { threadId: bot.threadId, modelSelection: { instanceId: "codex", model: models.codex }, fallback: [{ instanceId: "claude", model: models.claude }] });
    expect(chosen.status, JSON.stringify(chosen.body)).toBe(200);
    writes("hold-far, whoever can");
    // Sent again as a line of its own, so it is there twice; the turn that holds is the other AI's.
    await vi.waitFor(async () => { expect(await said("whoever can"), server.output().slice(-2_000)).toBe(2); expect((await asTurn("team-memory")).status).not.toBe(401); }, WAIT);
    expect(await asTurn("team-memory"), "sent again, it may do no more than it could").toMatchObject({ status: 403, body: { permission: "bots.manage" } });
    writeFileSync(at("release"), "");
    await vi.waitFor(() => { expect(out().at(-1)).toBe("Held far."); }, WAIT);
    rmSync(at("release"));
    expect(out().slice(had), "no word of a failure that was not one").toEqual(["Held far."]);
  }, 180_000);

  it("answers nobody linked before, once the channel is connected with another account, until they say yes on the web", async () => {
    const be = (account: string) => { appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel, be: account })}\n`); };
    const writesAs = (text: string) => writes(text, { from: { id: "guest-phone", name: "Gui", phone: "+5511900001234" } }, "guest-phone");
    const connectAs = async (account: string) => {
      const revision = async () => ((await server.answer("GET", `/api/messengers/${channel}`, ana)).body as { revision: number }).revision;
      be(account);
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect((await server.answer("POST", `/api/messengers/${channel}/disconnect`, ana, {}, { revision: await revision() })).status).toBe(200);
      expect((await server.answer("POST", `/api/messengers/${channel}/connect`, ana, {}, { revision: await revision(), fields: {} })).status).toBe(200);
    };
    const mine = async () => (await server.answer("GET", "/api/me/messengers", guest)).body as { linked: unknown[]; codes: Array<{ id: string; how: string }> };
    const changes = () => server.database((db) => db.prepare("SELECT * FROM audit WHERE event = 'agents.messenger-account-changed'").all().map((row) => JSON.stringify(row)));
    await connectAs("+5511977770001");
    let had = out("guest-phone").length;
    writesAs("good morning");
    await vi.waitFor(() => { expect(out("guest-phone").slice(had), server.output().slice(-2_000)).toEqual(["Morning, Ana."]); }, WAIT);
    expect(changes(), "the first account it tells of is no change").toEqual([]);

    await connectAs("+5511977770002");
    had = out("guest-phone").length;
    writesAs("good morning");
    await vi.waitFor(() => { expect(out("guest-phone").slice(had)).toEqual([expect.stringContaining("another account")]); }, WAIT);
    writesAs("good morning");
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    expect(out("guest-phone").slice(had), "told once, and no turn").toHaveLength(1);
    const { linked, codes: [asked, ...rest] } = await mine();
    expect([linked.length, asked!.how, rest]).toEqual([1, "again", []]);
    expect(changes()).toEqual([expect.stringContaining("Office")]);
    expect(changes().join(), "whose number it is").not.toContain("77770");
    expect((await server.answer("POST", `/api/me/messengers/codes/${asked!.id}/confirm`, ana, {}, {})).status, "someone else's yes").toBeGreaterThanOrEqual(400);
    expect((await server.answer("POST", `/api/me/messengers/codes/${asked!.id}/confirm`, guest, {}, {})).status).toBe(200);
    writesAs("good morning");
    await vi.waitFor(() => { expect(out("guest-phone").slice(had + 1)).toEqual(["Morning, Ana."]); }, WAIT);
  }, 150_000);

  it("names a person by their key to who sees them, and answers one out of sight as one that does not exist", async () => {
    const ids = server.database((db) => [3, 4].map((n) => String(db.prepare("SELECT id FROM people WHERE email = ?").get(`person${n}@example.test`)!.id)));
    const [linkedKey, guestKey] = ids.map(personKeyOf), nobody = `p_${"x".repeat(22)}`, owner = server.ownerCookie();
    const invite = async (who: string, person: string) => { const { status, body } = await server.answer("POST", `/api/messengers/${channel}/invites`, who, {}, { person }); return { status, body }; };
    const undo = async (who: string, person: string) => { const { status, body } = await server.answer("DELETE", `/api/messengers/${channel}/people/${person}`, who); return { status, body }; };
    // Ana runs the channel and shares no group with them.
    expect(await invite(ana, linkedKey!)).toEqual(await invite(ana, nobody));
    expect(await undo(ana, guestKey!)).toEqual(await undo(ana, nobody));
    const [byKey, byId] = [await invite(owner, linkedKey!), await invite(owner, ids[0]!)];
    expect(byKey).toEqual(byId);
    expect(byKey).not.toEqual(await invite(owner, nobody));
    expect((await undo(owner, guestKey!)).status).toBe(200);
  }, 90_000);
});

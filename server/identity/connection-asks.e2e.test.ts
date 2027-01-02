// A bot asks for what nobody connected to it (2026-12-27-89), on a real server with a fake engine that holds its turn
// open: the request connects nothing, only who may connect it says yes, on the web and in their own session, and the
// words the bot wrote go with their conversation.
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Bot = { id: string; threadId: string; connections?: string[]; tasks?: { threadId: string; busy?: boolean }[] };
type Message = { connectionAsk?: { botId: string; item: string } };
type View = { state: string; may: boolean; mark?: string; lines: { kind: string; text: string }[] };

describe("a bot asking to have something connected", () => {
  let server: IdentityServer;
  let owner: string, ana: string, rita: string, desk: string, dataDir: string;
  const dir = mkdtempSync(join(tmpdir(), "dmz-connection-asks-"));
  const gate = join(dir, "finish");
  const dump = join(dir, "spawn.json");
  // Only a dump with its final name: one still being written is spawn.json.<pid>.<pid>.tmp.
  const dumps = () => readdirSync(dir).filter((name) => /^spawn\.json\.\d+$/.test(name)).map((name) => join(dir, name))
    .sort((a, b) => statSync(a).mtimeMs - statSync(b).mtimeMs).map((file) => readFileSync(file, "utf8"));
  const ok = async (cookie: string, method: string, path: string, body: unknown = {}) => {
    const answer = await server.answer(method, path, cookie, {}, body);
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
    return answer.body;
  };
  const botOf = async (id: string) => ((await ok(owner, "GET", "/api/bots")).bots as Bot[]).find((bot) => bot.id === id)!;
  const card = (item: string) => `/api/bots/${desk}/connection-requests/${item}`;
  const view = async (cookie: string, item: string) => (await ok(cookie, "GET", card(item))) as unknown as View;
  const kept = () => readFileSync(join(dataDir, "connection-requests.json"), "utf8");

  /** The turn of `threadId` is over, as whoever owns the conversation sees it: nobody else is shown it at all. */
  const quiet = (cookie: string, threadId: string) => vi.waitFor(async () => {
    const { bots } = (await ok(cookie, "GET", "/api/bots")) as { bots: Bot[] };
    expect(bots.find((bot) => bot.id === desk)!.tasks?.find((task) => task.threadId === threadId)).toMatchObject({ busy: false });
  }, { timeout: 40_000, interval: 200 });

  /** `cookie` says `text` to the bot in a new conversation; the bot, in that turn, asks for `item`. */
  async function asksThrough(cookie: string, text: string, item: string, reason: string) {
    rmSync(gate, { force: true });
    const threadId = ((await ok(cookie, "POST", `/api/bots/${desk}/tasks`, { title: text })) as { task: { threadId: string } }).task.threadId;
    await ok(cookie, "POST", `/api/bots/${desk}/messages`, { threadId, text, sendId: `send-${text.replaceAll(/\W/g, "-")}-0001` });
    let env: Record<string, string> | undefined;
    await vi.waitFor(() => {
      const raw = dumps().findLast((one) => one.includes(text));
      expect(raw, `no engine was given "${text}"`).toBeDefined();
      env = (JSON.parse(raw!) as { mcpConfig: { mcpServers: { agents: { env: Record<string, string> } } } }).mcpConfig.mcpServers.agents.env;
    }, { timeout: 40_000, interval: 100 });
    const res = await fetch(`${env!.DMZ_HARNESS_URL}/api/internal/connection-requests`, { method: "POST", headers: { authorization: `Bearer ${env!.DMZ_COMMS_TOKEN}`, "content-type": "application/json" }, body: JSON.stringify({ item, reason }) });
    const body = (await res.json()) as { text?: string; error?: string };
    // The turn's own bearer is nobody's yes.
    const forced = await fetch(`${env!.DMZ_HARNESS_URL}${card(item)}`, { method: "POST", headers: { authorization: `Bearer ${env!.DMZ_COMMS_TOKEN}`, "content-type": "application/json" }, body: JSON.stringify({ answer: "connect" }) });
    expect(forced.status).toBeGreaterThanOrEqual(400);
    writeFileSync(gate, "");
    await quiet(cookie, threadId);
    return { threadId, status: res.status, said: body.text ?? body.error ?? "" };
  }

  beforeAll(async () => {
    server = await startIdentityServer({ FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate });
    owner = server.ownerCookie();
    const wrapper = join(dir, "claude-per-process.mjs");
    writeFileSync(wrapper, [
      "#!/usr/bin/env node",
      `process.env.FAKE_CLAUDE_DUMP = ${JSON.stringify(dump)} + "." + process.pid;`,
      `await import(${JSON.stringify(pathToFileURL(join(process.cwd(), "server/testing/fake-claude-cli.ts")).href)});`,
    ].join("\n"), { mode: 0o700 });
    await ok(owner, "PATCH", "/api/instances/claude", { cli: wrapper });
    ana = server.cookieFor([]);
    rita = server.cookieFor(["bots.manage"]);
    desk = ((await ok(owner, "POST", "/api/bots", { name: "Desk" })).bot as { id: string }).id;
    await ok(owner, "PUT", `/api/bots/${desk}/access`, { everyone: "chat", people: {} });
    await server.restart((folder) => { dataDir = folder; });
  }, 240_000);
  afterAll(async () => { writeFileSync(gate, ""); await server?.stop(); rmSync(dir, { recursive: true, force: true }); });

  it("connects nothing by asking, and takes the yes only of who may, to what was shown, as they stand then", async () => {
    const asked = await asksThrough(ana, "Make me a cover.", "images", "a cover for <script>the report</script>");
    expect([asked.status, asked.said]).toEqual([200, expect.stringContaining("The person here can't connect it")]);
    expect((await botOf(desk)).connections ?? []).not.toContain("images");
    const messages = (await ok(ana, "GET", `/api/threads/${asked.threadId}/messages`)).messages as Message[];
    expect(messages.filter((message) => message.connectionAsk)).toHaveLength(1);

    // Who may not: no button, and a yes made by hand changes nothing.
    expect(await view(ana, "images")).toMatchObject({ state: "open", may: false });
    expect((await server.answer("POST", card("images"), ana, {}, { answer: "connect", mark: "made-up" })).status).toBe(403);
    // Who may is told once, without the bot's words, and sees them on the card.
    const told = async () => ((await ok(owner, "GET", "/api/inbox")).rows as { text: string; unread?: boolean }[]).filter((row) => row.text.includes("Images and video"));
    await vi.waitFor(async () => expect(await told()).toHaveLength(1), { timeout: 30_000, interval: 250 });
    expect((await told())[0]).toMatchObject({ text: "Desk asked to have this connected, and you can do it: Images and video.", unread: true });
    const shown = await view(rita, "images");
    expect(shown).toMatchObject({ state: "open", may: true });
    expect(shown.lines.find((line) => line.kind === "reason")!.text).toContain("<script>the report</script>");

    // Not what was shown.
    const other = await server.answer("POST", card("images"), rita, {}, { answer: "connect", mark: "not-it" });
    expect([other.status, (other.body.view as View).mark]).toEqual([409, shown.mark]);
    // The permission goes before the yes arrives.
    const profile = ((await ok(owner, "GET", "/api/identity/profiles")).profiles as { id: string; name: string; updatedAt: number }[]).find((one) => one.id === server.profileOf(rita))!;
    await ok(owner, "PATCH", `/api/identity/profiles/${profile.id}`, { name: profile.name, requiresCode: false, permissions: [], updatedAt: profile.updatedAt });
    expect((await server.answer("POST", card("images"), rita, {}, { answer: "connect", mark: shown.mark })).status).toBeGreaterThanOrEqual(403);
    expect((await botOf(desk)).connections ?? []).not.toContain("images");

    const mine = await view(owner, "images");
    expect(await ok(owner, "POST", card("images"), { answer: "connect", mark: mine.mark })).toMatchObject({ state: "connected" });
    expect((await botOf(desk)).connections).toContain("images");
    expect(await view(ana, "images")).toMatchObject({ state: "connected", lines: [] });
    await vi.waitFor(async () => expect((await told()).filter((row) => row.unread)).toEqual([]), { timeout: 30_000, interval: 250 });
  }, 180_000);

  it("takes the bot's words out with the conversation they were written in, and keeps the request", async () => {
    const asked = await asksThrough(ana, "Open this page.", "browser", "PLANTED-REASON to open it");
    expect(asked.status).toBe(200);
    expect(kept()).toContain("PLANTED-REASON");
    await ok(ana, "DELETE", `/api/bots/${desk}/tasks/${asked.threadId}`);
    expect(kept()).not.toContain("PLANTED-REASON");
    expect(kept()).not.toContain(asked.threadId);
    expect(await view(owner, "browser")).toMatchObject({ state: "open" });
  }, 120_000);

  it("with no voice service, says so instead of asking for voice to be connected", async () => {
    const asked = await asksThrough(ana, "Answer me in a voice note.", "voice", "to answer aloud");
    expect([asked.status, asked.said]).toEqual([200, expect.stringMatching(/no voice service.*can't set it up/u)]);
    const messages = (await ok(ana, "GET", `/api/threads/${asked.threadId}/messages`)).messages as Message[];
    expect(messages.filter((message) => message.connectionAsk)).toEqual([]);
    expect(await view(owner, "voice")).toMatchObject({ state: "closed" });
  }, 120_000);
});

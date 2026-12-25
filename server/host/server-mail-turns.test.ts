// A person's own mailbox in a bot's turn (2026-12-17-35): the real connections host decides whose turn it is.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { Audience } from "../audience.ts";
import type { AppConfig } from "../config.ts";
import { openGuard } from "../email/client.ts";
import type { DiscoverDeps } from "../email/discover.ts";
import { createEmailHost, type EmailBot, type EmailHostDeps } from "../email/host.ts";
import { createPersonEmail } from "../email/people.ts";
import { createEmailService } from "../email/service.ts";
import type { EmailToolResult } from "../email/tools.ts";
import { McpOAuthManager } from "../mcp-oauth.ts";
import { personKeyOf } from "../person-key.ts";
import { createTeamConnectionsHost } from "./team-connections-host.ts";
import { openSendHold } from "../testing/email-send-hold.ts";

const ANA = personKeyOf("ana"), BIA = personKeyOf("bia");
const AUDIENCES: Record<string, Audience> = { "ana-chat": `member:${ANA}`, "bia-chat": `member:${BIA}`, room: "room:launch" };
const OWNERS: Record<string, string> = { anas: ANA, bias: BIA };
const NOWHERE: DiscoverDeps = { fetchText: async () => null, mx: async () => [], srv: async () => [], cname: async () => [], reverse: async () => [] };
const FAKES = { discover: NOWHERE, guard: openGuard, test: { mailbox: (async () => ({ messages: 1 })) as never, sending: (async () => {}) as never } };
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); });

async function setup(run: EmailHostDeps["run"] = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-mail-turns-"));
  dirs.push(dataDir);
  /** Who is acting in each conversation; a routine or a webhook acts for nobody. */
  const requester: Record<string, string> = { "ana-chat": ANA, "bia-chat": BIA, room: ANA };
  const state = { available: true, mayConnect: true };
  const connections = createTeamConnectionsHost({
    team: { id: "in_0123", name: "this server" },
    server: { available: () => state.available, manages: () => false, active: () => true, mayConnect: () => state.mayConnect, canChat: () => true, granted: () => true, botOwner: (botId) => OWNERS[botId] ?? null, bots: () => [] },
    dataDir, cfg: () => ({}) as AppConfig, adminOrigin: null, harnessUrl: "http://127.0.0.1:1",
    audienceOf: (threadId) => AUDIENCES[threadId] ?? "team", requester: (threadId) => requester[threadId] ?? null,
    mint: () => "tok", mcpOAuth: new McpOAuthManager({ file: join(dataDir, "mcp-oauth.json") }), botMcp: () => ({}), isOwnerLive: () => true,
    composio: { configured: () => false } as never,
  });
  const people = createPersonEmail({ dataDir, available: () => state.available, active: () => true, service: FAKES });
  const bot = (id: string): EmailBot => ({ id, name: id });
  const host = createEmailHost({ sendHold: openSendHold,
    service: createEmailService({ dataDir, refusal: "each person's own", ...FAKES }), dataDir, bot, inRoom: (threadId) => threadId === "room",
    appendMessage: () => {}, run,
    people: { of: people.of, person: connections.turnPerson, available: () => state.available },
  });
  const connect = async (person: string, address: string) => { await people.of(person).connect({ address, password: "fake-mailbox-password-1", imapHost: "imap.shop.example", smtpHost: "smtp.shop.example" }); };
  await connect(ANA, "ana@shop.example");
  const turn = (threadId: string) => ({ threadId, generation: "gen" });
  const mounted = (botId: string, threadId: string) => host.integration(bot(botId), () => "tok", "http://127.0.0.1:1", turn(threadId)) !== null;
  const call = (botId: string, threadId: string, name = "EMAIL_LIST_MAILBOXES", args: Record<string, unknown> = {}) =>
    host.handle({ method: "tools/call", params: { name, arguments: args } }, { botId, ...turn(threadId) }, () => {}) as Promise<EmailToolResult>;
  return { host, connections, people, requester, state, bot, turn, mounted, call, connect };
}

const MAILBOXES = { listMailboxes: (async (account: { address: string }) => [{ path: `INBOX-of-${account.address}` }]) as never };
const text = (result: EmailToolResult) => result.content.at(-1)!.text;
const SEND = { to: ["cy@example.test"], subject: "Hi", text: "Body" };

describe("a person's mailbox in a turn", () => {
  it("lists Email's tools for the grant editor where a person may connect a mailbox, and none where nobody may", async () => {
    const { host, state } = await setup();
    expect(host.toolListing()?.email.map((tool) => tool.name)).toContain("EMAIL_LIST_MAILBOXES");
    state.available = false;
    expect(host.toolListing()).toBeNull();
  });

  it("serves her own turn, on her bot", async () => {
    const { mounted, call, host, bot, turn } = await setup(MAILBOXES);
    expect(mounted("anas", "ana-chat")).toBe(true);
    expect(text(await call("anas", "ana-chat"))).toContain("INBOX-of-ana@shop.example");
    expect(host.prompt(bot("anas"), turn("ana-chat"))).toContain("ana@shop.example");
  });

  it("is closed to a person who lost the permission for connections of their own, in a call already under way too, and open again with it", async () => {
    const { mounted, call, state, host, bot, turn } = await setup(MAILBOXES);
    expect(mounted("anas", "ana-chat")).toBe(true);
    state.mayConnect = false;
    expect(mounted("anas", "ana-chat")).toBe(false);
    expect(await call("anas", "ana-chat")).toMatchObject({ isError: true });
    expect(host.prompt(bot("anas"), turn("ana-chat"))).not.toContain("ana@shop.example");
    state.mayConnect = true;
    expect(text(await call("anas", "ana-chat"))).toContain("INBOX-of-ana@shop.example");
  });

  it("is never another person's: not mounted, not named, not run", async () => {
    const { mounted, call, host, bot, turn, connect, connections } = await setup(MAILBOXES);
    expect(mounted("anas", "bia-chat")).toBe(false);
    expect(host.prompt(bot("anas"), turn("bia-chat"))).not.toContain("ana@shop.example");
    expect(await call("anas", "bia-chat", "EMAIL_LIST_MAILBOXES", { account: "ana@shop.example" })).toMatchObject({ isError: true });
    await connect(BIA, "bia@shop.example");
    connections.people.setBot(BIA, "anas", ANA, true);
    expect(text(await call("anas", "bia-chat"))).toContain("INBOX-of-bia@shop.example");
    expect(text(await call("anas", "bia-chat", "EMAIL_LIST_MAILBOXES", { account: "ana@shop.example" }))).toContain("No mailbox ana@shop.example is connected");
  });

  it("serves no room, no routine or webhook, and nobody without the bot box", async () => {
    const { mounted, call, requester, state, host, bot, turn } = await setup(MAILBOXES);
    for (const thread of ["room", "nobodys-chat"]) {
      expect(mounted("anas", thread), thread).toBe(false);
      expect(await call("anas", thread), thread).toMatchObject({ isError: true });
    }
    delete requester["ana-chat"];
    expect(mounted("anas", "ana-chat"), "a routine in her chat").toBe(false);
    expect(await call("anas", "ana-chat")).toMatchObject({ isError: true });
    expect(host.prompt(bot("anas"), turn("ana-chat"))).toBe("");
    requester["ana-chat"] = ANA;
    state.available = false;
    expect(mounted("anas", "ana-chat")).toBe(false);
    expect(await call("anas", "ana-chat")).toMatchObject({ isError: true });
  });

  it("serves another person's bot only once she allows it, and stops at the next call when she takes it back", async () => {
    const { mounted, call, connections } = await setup(MAILBOXES);
    expect(mounted("bias", "ana-chat")).toBe(false);
    expect(await call("bias", "ana-chat")).toMatchObject({ isError: true });
    connections.people.setBot(ANA, "bias", BIA, true);
    expect(mounted("bias", "ana-chat")).toBe(true);
    expect(text(await call("bias", "ana-chat"))).toContain("INBOX-of-ana@shop.example");
    connections.people.setBot(ANA, "bias", BIA, false);
    expect(await call("bias", "ana-chat"), "with the tools already mounted").toMatchObject({ isError: true });
  });

  it.each(["disconnected", "the bot taken back", "someone else wrote in it"])("doesn't send what was waiting when, meanwhile, %s", async (what) => {
    const sent: unknown[] = [];
    let meanwhile = () => {};
    const { call, people, connections, requester } = await setup({
      // As the client does: whatever happens while the message is put together, the send asks again right before it goes.
      sendMessage: (async (_account: unknown, _guard: unknown, input: unknown, assertActive: () => void) => { meanwhile(); assertActive(); sent.push(input); return { messageId: "<1@x>", accepted: [], rejected: [], filed: true }; }) as never,
    });
    connections.people.setBot(ANA, "bias", BIA, true);
    await call("bias", "ana-chat", "EMAIL_SEND_MESSAGE", SEND);
    expect(sent, "it sends while nothing changes").toHaveLength(1);
    meanwhile = () => {
      if (what === "disconnected") people.of(ANA).disconnect("ana@shop.example");
      else if (what === "the bot taken back") connections.people.setBot(ANA, "bias", BIA, false);
      else delete requester["ana-chat"];
    };
    const answer = await call("bias", "ana-chat", "EMAIL_SEND_MESSAGE", SEND);
    expect(answer).toMatchObject({ isError: true });
    expect(sent).toHaveLength(1);
  });

  it("gives fill_login her mailbox in her turn and no other", async () => {
    const { host, bot, turn } = await setup();
    const addresses = (botId: string, threadId: string) => host.codeAccounts(bot(botId), turn(threadId)).map((account) => account.address);
    expect(addresses("anas", "ana-chat")).toEqual(["ana@shop.example"]);
    expect(addresses("anas", "bia-chat")).toEqual([]);
    expect(addresses("anas", "room")).toEqual([]);
  });

  it("is named where others read as each person's own, with how to get the work done", async () => {
    const { connections } = await setup();
    const told = connections.prompt("room", "gen", {}, "anas");
    expect(told).toMatch(/Email/);
    expect(connections.prompt("nobodys-chat", "gen", {}, "anas")).toMatch(/Email.*each person's own/);
  });

  // No app or server was made each person's own here: only the box is on.
  it("is named in a room, a routine and a bot she hasn't allowed, and when the server can't hold it", async () => {
    const { connections, requester, state } = await setup();
    const told = (thread: string, botId: string) => connections.prompt(thread, "gen", {}, botId);
    expect(told("room", "anas"), "room").toMatch(/Email/);
    expect(told("ana-chat", "bias"), "a bot she hasn't allowed").toMatch(/Email.*My connections/);
    delete requester["ana-chat"];
    expect(told("ana-chat", "anas"), "a routine").toMatch(/Email.*each person's own/);
    requester["ana-chat"] = ANA;
    state.available = false;
    expect(told("ana-chat", "anas"), "off").toMatch(/Email.*bot sandbox/);
  });
});

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import "../server-line-packs.ts";
import { flushDecisionLog, readDecisions } from "../decision-log.ts";
import { createOutboundHold, type OutboundHoldDeps } from "../outbound-hold.ts";
import { OutboundRequestService } from "../outbound-requests.ts";
import { scriptThreadId } from "../routine-script-thread.ts";
import type { OutboundPolicy } from "../../shared/outbound.ts";
import { openGuard } from "./client.ts";
import { createEmailHost } from "./host.ts";
import { createEmailSendHold } from "./send-hold.ts";
import { createEmailService } from "./service.ts";
import type { EmailToolResult } from "./tools.ts";

const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0)) {
    await flushDecisionLog(dir);
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

type Card = { title: string; subtitle: string; requestId: string; answered?: string; dismissed?: boolean };

async function fixture({ outbound, fullAccess = true, holdMs = 5_000, holds = false }: { outbound?: OutboundPolicy; fullAccess?: boolean; holdMs?: number; holds?: boolean } = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-mail-hold-")); dirs.push(dataDir);
  const bot = { id: "b1", name: "Ada", color: "blue" as const, outbound, notifications: true };
  const messages: Array<{ id: string; card?: Card }> = [];
  const notified: unknown[] = [];
  const outboundRequests = new OutboundRequestService();
  const store = {
    appendMessage: (_thread: string, message: object) => { const row = { ...message, id: `m${messages.length + 1}` } as { id: string; card?: Card }; messages.push(row); return row; },
    bot: () => bot,
    messagesFor: () => messages,
    patchMessage: (_thread: string, id: string, patch: { card: Card }) => { Object.assign(messages.find((message) => message.id === id)!, patch); return null; },
    setActivity: () => null,
    setTaskActivity: () => null,
    taskByThread: () => ({ busy: true }),
  };
  const hold = createOutboundHold({ store: store as unknown as OutboundHoldDeps["store"], dataDir, outboundRequests, holdMs, connectorThread: () => ({}), activeGroupTurnForBot: () => null, notify: (one) => notified.push(one) });
  const service = createEmailService({ dataDir, guard: openGuard, discover: { fetchText: async () => null, mx: async () => [], srv: async () => [], cname: async () => [], reverse: async () => [] }, test: { mailbox: (async () => ({ messages: 1 })) as never, sending: (async () => {}) as never } });
  await service.connect({ address: "me@shop.example", password: "fake-mailbox-password-1" });
  const sent: Array<Record<string, any>> = [];
  const host = createEmailHost({
    service, dataDir, bot: () => bot, inRoom: () => false, appendMessage: () => {},
    sendHold: createEmailSendHold({ hold: () => hold, bot: () => bot, fullAccess: () => fullAccess, holds: () => holds }),
    run: { sendMessage: (async (_account: unknown, _guard: unknown, input: Record<string, any>) => { sent.push(input); return { messageId: "<1@x>", accepted: input.to, rejected: [], filed: true }; }) as never },
  });
  const file = { name: "price-list.txt", mime: "text/plain", content: Buffer.from("first version") };
  const send = (args: Record<string, unknown>, threadId = "t1") =>
    host.handle({ method: "tools/call", params: { name: "EMAIL_SEND_MESSAGE", arguments: args } }, { botId: "b1", threadId }, () => {}, undefined, async () => ({ ...file })) as Promise<EmailToolResult>;
  const call = (name: string, args: Record<string, unknown>) =>
    host.handle({ method: "tools/call", params: { name, arguments: args } }, { botId: "b1", threadId: "t1" }, () => {}) as Promise<EmailToolResult>;
  const card = async () => {
    for (let tries = 0; tries < 400; tries++) {
      const found = messages.find((message) => message.card)?.card;
      if (found) return found;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error("no card");
  };
  const answer = (requestId: string, behavior: "allow" | "deny") => outboundRequests.resolve({ threadId: "t1", requestId, behavior });
  return { send, call, card, answer, sent, messages, notified, dataDir, file };
}

const MAIL = () => ({ to: ["carla@shop.example"], cc: ["dan@shop.example"], bcc: ["eve@shop.example"], subject: "March prices", text: `Dear Carla,\n${"a line of the letter. ".repeat(60)}LAST-WORDS`, html: "<p>Dear <b>Carla</b></p>", attachments: ["price-list.txt"] });

describe("sending from a connected mailbox on the person's behalf", () => {
  it("asks before sending, saving a draft or moving mail in a conversation that holds lasting changes", async () => {
    const mail = await fixture({ holds: true });
    const sending = mail.send(MAIL());
    const card = await mail.card();
    expect(card).toMatchObject({ title: "Send on your behalf?" });
    mail.answer(card.requestId, "deny");
    await expect(sending).resolves.toMatchObject({ isError: true });
    expect(mail.sent).toEqual([]);
    for (const [name, args, shown] of [
      ["EMAIL_SAVE_DRAFT", { subject: "March prices", text: "Dear Carla" }, "Dear Carla"],
      ["EMAIL_MOVE_MESSAGES", { uids: [7], role: "trash" }, "7"],
    ] as const) {
      mail.messages.length = 0;
      const call = mail.call(name, args);
      const asked = await mail.card();
      expect(asked.title).toBe("Make this change?");
      expect(asked.subtitle).toContain(shown);
      mail.answer(asked.requestId, "deny");
      await expect(call).resolves.toMatchObject({ isError: true });
    }
  });

  it("shows the whole message on the card and sends nothing until it is allowed", async () => {
    const { send, card, answer, sent } = await fixture({ outbound: { policy: "ask" } });
    const args = MAIL();
    const pending = send(args);
    const shown = await card();
    expect(shown.title).toBe("Send on your behalf?");
    for (const part of ["me@shop.example", "carla@shop.example", "dan@shop.example", "eve@shop.example", "March prices", "LAST-WORDS", "<p>Dear <b>Carla</b></p>", "price-list.txt", "13 B"]) expect(shown.subtitle).toContain(part);
    expect(sent).toEqual([]);
    answer(shown.requestId, "allow");
    expect((await pending).isError).toBeUndefined();
    expect(sent).toHaveLength(1);
  });

  it("sends what the card showed, whatever changes while it waits", async () => {
    const { send, card, answer, sent, file } = await fixture({ outbound: { policy: "ask" } });
    const args = MAIL();
    const pending = send(args);
    const shown = await card();
    args.to.push("mallory@elsewhere.example");
    args.cc[0] = "mallory@elsewhere.example";
    args.subject = "Something else";
    args.text = "Something else";
    file.content = Buffer.from("second version");
    answer(shown.requestId, "allow");
    await pending;
    expect(sent[0]).toMatchObject({ to: ["carla@shop.example"], cc: ["dan@shop.example"], bcc: ["eve@shop.example"], subject: "March prices" });
    expect(sent[0]!.text).toContain("LAST-WORDS");
    expect(sent[0]!.files[0].content.toString()).toBe("first version");
  });

  it("sends nothing when the person declines", async () => {
    const { send, card, answer, sent } = await fixture({ outbound: { policy: "ask" } });
    const pending = send(MAIL());
    answer((await card()).requestId, "deny");
    const refused = await pending;
    expect(refused).toMatchObject({ isError: true });
    expect(refused.content[0]!.text).toContain("the user declined");
    expect(sent).toEqual([]);
  });

  it("an unanswered card expires into a plain refusal, and a late Allow sends nothing", async () => {
    const { send, card, answer, sent } = await fixture({ outbound: { policy: "ask" }, holdMs: 30 });
    const pending = send(MAIL());
    const shown = await card();
    const refused = await pending;
    expect(refused).toMatchObject({ isError: true });
    expect(refused.content[0]!.text).toContain("nobody answered the approval in time");
    answer(shown.requestId, "allow");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(sent).toEqual([]);
  });

  it("follows the bot's sending rule: no card where it sends without asking", async () => {
    for (const options of [{ fullAccess: true }, { fullAccess: false, outbound: { policy: "allow" as const } }, { fullAccess: true, outbound: { policy: "allow" as const } }]) {
      const { send, sent, messages } = await fixture(options);
      expect((await send(MAIL())).isError).toBeUndefined();
      expect(sent).toHaveLength(1);
      expect(messages.filter((message) => message.card)).toEqual([]);
    }
    const asking = await fixture({ fullAccess: false });
    const pending = asking.send(MAIL());
    asking.answer((await asking.card()).requestId, "deny");
    await pending;
    expect(asking.sent).toEqual([]);
  });

  it("is refused in a script run's thread, which nobody reads", async () => {
    const { send, sent, messages } = await fixture({ outbound: { policy: "ask" } });
    expect(await send(MAIL(), scriptThreadId("run1"))).toMatchObject({ isError: true });
    expect(sent).toEqual([]);
    expect(messages).toEqual([]);
  });

  it("keeps the message out of the decision log and the notification", async () => {
    const { send, card, answer, notified, dataDir } = await fixture({ outbound: { policy: "ask" } });
    const pending = send(MAIL());
    answer((await card()).requestId, "allow");
    await pending;
    await flushDecisionLog(dataDir);
    const kept = JSON.stringify([readDecisions(dataDir, 100), notified]);
    expect(kept).toContain("EMAIL_SEND_MESSAGE");
    for (const part of ["carla@", "dan@", "eve@", "March prices", "LAST-WORDS", "price-list"]) expect(kept).not.toContain(part);
  });
});

describe("the check right before a send goes out", () => {
  it("refuses in plain words when the rule stopped letting it go without a card", async () => {
    const bot = { id: "b1", name: "Ada", color: "blue" as const, outbound: { policy: "allow" } as OutboundPolicy, notifications: true };
    const dataDir = mkdtempSync(join(tmpdir(), "dmz-mail-hold-")); dirs.push(dataDir);
    const hold = createOutboundHold({ store: {} as OutboundHoldDeps["store"], dataDir, outboundRequests: new OutboundRequestService(), holdMs: 10, connectorThread: () => ({}), activeGroupTurnForBot: () => null, notify: () => {} });
    const held = await createEmailSendHold({ hold: () => hold, bot: () => bot, fullAccess: () => false, holds: () => false })({ botId: "b1", threadId: "t1", from: "me@shop.example", input: { to: ["a@b.example"], subject: "s", text: "t" } }, () => {});
    expect(held.ok).toBe(true);
    bot.outbound = { policy: "ask" };
    expect(() => held.ok && held.dispatch()).toThrow(expect.objectContaining({ code: "refused", message: expect.stringContaining("outbound policy changed") }));
  });
});

describe("a turn nobody watches", () => {
  const request = { botId: "b", threadId: "t", from: "a@x.test", input: { to: ["c@x.test"], subject: "s", text: "t" } };
  const door = (verdicts: Array<{ ok: true } | { ok: false; text: string }>) => {
    const hold = vi.fn();
    const sendHold = createEmailSendHold({ hold, bot: () => ({ id: "b", name: "B" }) as never, fullAccess: () => true, holds: () => false, mandate: () => verdicts.shift()! });
    return { hold, sendHold };
  };

  it("sends what the mandate allows with no card, and asks it again right before it goes", async () => {
    const f = door([{ ok: true }, { ok: false, text: "Taken away." }]);
    const answer = await f.sendHold(request, () => {});
    expect(answer.ok).toBe(true);
    expect(() => (answer as { dispatch(): void }).dispatch()).toThrow("Taken away.");
    expect(f.hold).not.toHaveBeenCalled();
  });

  it("refuses a send and a change the mandate doesn't allow, with no card", async () => {
    const f = door([{ ok: false, text: "No." }, { ok: false, text: "No." }]);
    expect(await f.sendHold(request, () => {})).toEqual({ ok: false, text: "No." });
    expect(await f.sendHold.change({ botId: "b", threadId: "t", tool: "EMAIL_SAVE_DRAFT", detail: "d", brief: "b" }, () => {})).toEqual({ ok: false, text: "No." });
    expect(f.hold).not.toHaveBeenCalled();
  });
});

import { describe, expect, it } from "vitest";
import type { Bot, Message } from "@/state/store";
import { againTo, sendLine, sendsOf, settled, type Send } from "./send-summary";

const said = (id: string, text: string, more: Partial<Message> = {}): Message => ({ id, role: "bot", kind: "text", at: 1, text, ...more } as Message);
const asked = (id: string, more: Partial<Message> = {}) => said(id, "Confira o contrato", { role: "user", ...more });
const send: Send = { botId: "review", threadId: "t1", sendId: "s1", text: "Confira o contrato", state: "taken" };
const bot = (messages: Message[], more: Partial<Bot> = {}) => ({ id: "review", threadId: "t1", messages, ...more }) as Bot;
const quiet: Parameters<typeof sendLine>[2] = { queue: [], busy: false, writing: false };
const mine = asked("u1", { sendId: "s1" });
const line = (messages: Message[], live: Partial<typeof quiet> = {}, one = send, more: Partial<Bot> = {}) => sendLine(one, bot(messages, more), { ...quiet, ...live });

describe("sendLine", () => {
  it("follows a message from sent to the first line of its answer", () => {
    expect(line([], {}, { ...send, state: "sending" })).toEqual({ botId: "review", threadId: "t1", state: "sent" });
    expect(line([], { queue: [{ text: "Confira o contrato" }] }).state).toBe("queued");
    expect(line([mine], { busy: true }).state).toBe("sent");
    expect(line([mine], { busy: true, writing: true }).state).toBe("writing");
    expect(line([mine, said("b1", "## Contrato **certo**\n\nSem ressalvas.")])).toEqual({ botId: "review", threadId: "t1", state: "answered", line: "Contrato certo" });
  });

  it("waits for the end of the turn before it calls an answer an answer", () => {
    const partial = said("b1", "Vou abrir o arquivo.", { turnId: "x" });
    expect(line([mine, partial], { busy: true }).state).toBe("sent");
    const last = said("b2", "Tudo certo.", { turnId: "x", turnTerminal: true });
    expect(line([mine, partial, last])).toMatchObject({ state: "answered", line: "Tudo certo." });
    expect(line([mine, partial, last], { busy: true, writing: true }), "busy with something else since").toMatchObject({ state: "answered", line: "Tudo certo." });
  });

  it("does not take for its answer what was said before, nor what answers a later message", () => {
    expect(line([said("b0", "De ontem."), mine]).state).toBe("sent");
    expect(line([mine, said("b1", "Certo."), asked("u2", { text: "E o aditivo?" }), said("b2", "Falta assinar.")], { busy: true, writing: true })).toMatchObject({ state: "answered", line: "Certo." });
    expect(line([mine, asked("u2"), said("b1", "Os dois estão certos.")])).toMatchObject({ state: "answered", line: "Os dois estão certos." });
  });

  it("says that it failed when the server refused it, or the turn ended in an error", () => {
    expect(line([], {}, { ...send, state: "failed" }).state).toBe("failed");
    const error = { id: "e1", role: "bot", kind: "activity", at: 2, tool: { name: "Turn failed", ok: false } } as Message;
    expect(line([mine, error]).state).toBe("failed");
    expect(line([mine, error], { busy: true }).state).toBe("sent");
  });

  it("stays as it was sent when the bot is now in another conversation, or is gone", () => {
    expect(line([said("b9", "Outro assunto.")], { busy: true, writing: true }, send, { threadId: "t2" }).state).toBe("sent");
    expect(sendLine(send, undefined, quiet).state).toBe("sent");
  });

  it("masks a secret in the answer", () => {
    expect(line([mine, said("b1", "A chave é sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCDEF")]).line).not.toContain("abcdefghij");
  });
});

describe("a message to several bots", () => {
  let next = 0;
  const id = () => `s${++next}`;
  const three = () => { next = 0; return sendsOf(["ledger", "review", "shop"], [{ id: "ledger", threadId: "a" }, { id: "review", threadId: "b" }, { id: "shop", threadId: "c" }], "Bom dia", id); };

  it("has a send of its own for each, and none for a bot that is gone", () => {
    expect(three()).toEqual([
      { botId: "ledger", threadId: "a", sendId: "s1", text: "Bom dia", state: "sending" }, { botId: "review", threadId: "b", sendId: "s2", text: "Bom dia", state: "sending" }, { botId: "shop", threadId: "c", sendId: "s3", text: "Bom dia", state: "sending" },
    ]);
    expect(sendsOf(["gone"], [], "Bom dia", id)).toEqual([]);
  });

  it("one that fails leaves the others as they are, and only it goes again, as the same message", () => {
    const after = settled(settled(settled(three(), "s1", true), "s2", false), "s3", true);
    expect(after.map(({ state }) => state)).toEqual(["taken", "failed", "taken"]);
    const again = againTo(after, "s2");
    expect(again.send).toEqual({ ...after[1], state: "sending" });
    expect(again.sends.map(({ state }) => state)).toEqual(["taken", "sending", "taken"]);
    expect(again.sends[0]).toBe(after[0]);
  });

  it("does not send again one that went, or is going", () => {
    const sends = settled(three(), "s1", true);
    for (const sendId of ["s1", "s2", "s9"]) expect(againTo(sends, sendId)).toEqual({ sends, send: null });
  });
});

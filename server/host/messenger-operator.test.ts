import { beforeEach, describe, expect, it } from "vitest";

import { messengerSendId } from "../messenger-lines.ts";
import type { OutItem } from "../messengers/outbox.ts";
import { personKeyOf } from "../person-key.ts";
import type { Message } from "../store.ts";
import { createMessengerOperator, createOperatorStart } from "./messenger-operator.ts";

const LIA = personKeyOf("lia"), KEY = "a".repeat(43), LATER = "b".repeat(43);
const line = (id: string, more: Partial<Message>): Message => ({ id, at: 0, role: "user", kind: "text", text: id, ...more }) as Message;
const far = (key = KEY, more: Partial<Message> = {}) => line(`m-${key[0]}`, { sendId: messengerSendId(key), ...more });
const said = (id: string, more: Partial<Message> = {}) => line(id, { relayed: true, operator: "person", sender: { name: "Rui *Reis*", id: "p_rui" }, ...more });
let path: Message[], out: OutItem[], contact: boolean, group: string | null, left: { is: "going" | "sent" } | { is: "failed"; why: "asked" | "blocked" | "blocked-by-them" } | null;
const { wrote, outOf } = createMessengerOperator({
  store: { activePath: () => path }, conversationOf: (key) => (key === KEY || key === LATER ? "talk" : null), personId: (key) => (key === LIA ? "lia" : null), contact: () => contact, groupOf: () => group,
  language: () => "en", leftAs: () => left, enqueue: (item) => { out.push(item); return "id"; },
});
beforeEach(() => { path = []; out = []; contact = true; group = null; left = null; });

describe("what an operator writes in a line they took", () => {
  it("goes where the last message came from, as an answer to it, under their own name", () => {
    path = [far(), line("answer", { role: "bot" }), far(LATER), said("one"), said("two")];
    wrote("sales", "t", path[4]!);
    expect(out).toEqual([{ conversation: "talk", purpose: "reply", bot: "sales", answering: LATER, signed: "Rui Reis", text: "two", from: { thread: "t", message: "two" } }]);
  });

  it("is told to be a person's also when they have no name here", () => {
    path = [far(), said("one", { sender: { name: "", id: "p_rui" } })];
    wrote("sales", "t", path[1]!);
    expect(out[0]!.signed).toBe("Someone from the team");
  });

  it("goes to someone linked as to them", () => {
    contact = false;
    path = [far(KEY, { sender: { name: "Lia", id: LIA } }), said("one")];
    wrote("sales", "t", path[1]!);
    expect(out).toMatchObject([{ person: "lia", conversation: "talk" }]);
  });

  it("stays on the web when they wrote there last, when who they are is not known, and with nothing of theirs", () => {
    for (const before of [[far(), line("web", { sendId: "web-1", sender: { name: "Lia", id: LIA } })], [far(KEY, { sender: { name: "X", id: "p_gone" } })], [far("c".repeat(43))], []]) {
      path = [...before, said("one")];
      wrote("sales", "t", path.at(-1)!);
    }
    contact = false;
    path = [far(), said("one")];
    wrote("sales", "t", path[1]!);
    expect(out).toEqual([]);
  });
});

describe("what an operator writes in a group they took", () => {
  it("goes to the group, signed, whoever called last, and to nobody in particular", () => {
    contact = false; group = "site";
    path = [far("c".repeat(43)), said("one")];
    wrote("sales", "t", path[1]!);
    expect(out).toEqual([{ conversation: "site", purpose: "reply", bot: "sales", answering: "c".repeat(43), signed: "Rui Reis", text: "one", from: { thread: "t", message: "one" } }]);
    path = [said("two")];
    wrote("sales", "t", path[0]!);
    expect(out[1]).toMatchObject({ conversation: "site", answering: null });
    expect(outOf("t", said("three", { sendId: "operator-1234567890123456", at: Date.now() }))).toEqual({ is: "failed", why: "not-sent" });
  });
});

describe("whether what an operator wrote to them left", () => {
  const reply = (id: string, more: Partial<Message> = {}) => said(id, { sendId: "operator-1234567890123456", at: Date.now(), ...more });

  it("is what became of it on its way out, for all that goes out", () => {
    path = [far(), reply("one"), said("guided")];
    for (const now of [{ is: "going" }, { is: "sent" }, ...(["asked", "blocked", "blocked-by-them"] as const).map((why) => ({ is: "failed", why }) as const)] as const) {
      left = now;
      expect([outOf("t", path[1]!), outOf("t", path[2]!)]).toEqual([now, now]);
    }
    expect(outOf("t", path[0]!), "nor what is not an operator's").toBeNull();
  });

  it("is said too of what never was on its way, and why: they read it on the web, or cannot be reached", () => {
    path = [far(), line("web", { sendId: "web-1", sender: { name: "Lia", id: LIA } }), reply("one")];
    expect(outOf("t", path[2]!)).toEqual({ is: "web" });
    path = [far(KEY, { sender: { name: "X", id: "p_gone" } }), reply("one")];
    expect(outOf("t", path[1]!)).toEqual({ is: "failed", why: "nowhere" });
    path = [reply("one")];
    expect(outOf("t", path[0]!)).toEqual({ is: "failed", why: "nowhere" });
    path = [far(), reply("one"), line("web", { sendId: "web-1", sender: { name: "Lia", id: LIA } })];
    expect(outOf("t", path[1]!), "by what was there when it was written").toEqual({ is: "failed", why: "not-sent" });
  });

  it("is said of the bot's own answer too, once it was on its way out", () => {
    path = [far(), line("answer", { role: "bot" })];
    expect(outOf("t", path[1]!), "never sent by a channel").toBeNull();
    for (const now of [{ is: "going" }, { is: "sent" }, { is: "failed", why: "blocked" }] as const) {
      left = now;
      expect(outOf("t", path[1]!)).toEqual(now);
    }
  });

  it("is not said of what guided the bot, nor once it is no longer remembered", () => {
    path = [far(), said("guided", { at: Date.now() }), reply("old", { at: Date.now() - 31 * 86_400_000 })];
    expect([outOf("t", path[1]!), outOf("t", path[2]!)]).toEqual([null, null]);
  });
});

describe("what an operator writes first", () => {
  const asked = (may: { go: boolean; why?: string; at?: number }, leave: object = { ok: true, link: { id: "l", permissions: ["write-contact"] } }) => {
    const opened: string[] = [];
    const db = { prepare: (sql: string) => ({ get: () => (sql.includes("FROM conversations") ? { id: "talk" } : { id: "lia" }), all: () => [] }) };
    const begin = createOperatorStart({
      store: { db } as never, gate: { mayLeave: () => leave as never }, blocks: { standing: () => ({ asked: null, admin: false }) }, enqueue: () => "out", language: () => "en",
      limits: { mayStart: () => may as never }, start: () => ({ ok: true, id: "s" }), contactThread: () => { opened.push("opened"); return "t"; },
    });
    return { result: begin({ bot: "sales", source: "c", ref: KEY }, "rui"), opened };
  };

  it("holds the channel's rule and limits, and opens no session where it is refused", () => {
    const soon = Date.now() + 3_600_000;
    expect(asked({ go: true })).toMatchObject({ result: { ok: true, thread: "t" }, opened: ["opened"] });
    expect(asked({ go: false, why: "day-limit", at: soon }).result, "it waits its turn").toMatchObject({ ok: true });
    for (const may of [{ go: false, why: "day-limit", at: soon + 2 * 86_400_000 }, { go: false, why: "insisting" }]) expect(asked(may)).toEqual({ result: { ok: false, why: "limit" }, opened: [] });
    expect(asked({ go: true }, { ok: false, why: "blocked" })).toEqual({ result: { ok: false, why: "blocked" }, opened: [] });
    expect(asked({ go: true }, { ok: true, link: { id: "l", permissions: ["reply-direct"] } })).toEqual({ result: { ok: false, why: "not-allowed" }, opened: [] });
  });
});

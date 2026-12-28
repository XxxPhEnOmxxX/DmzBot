import { beforeEach, describe, expect, it } from "vitest";

import { messengerSendId } from "../messenger-lines.ts";
import type { OutItem } from "../messengers/outbox.ts";
import { personKeyOf } from "../person-key.ts";
import type { Message } from "../store.ts";
import { createMessengerOperator } from "./messenger-operator.ts";

const LIA = personKeyOf("lia"), KEY = "a".repeat(43), LATER = "b".repeat(43);
const line = (id: string, more: Partial<Message>): Message => ({ id, at: 0, role: "user", kind: "text", text: id, ...more }) as Message;
const far = (key = KEY, more: Partial<Message> = {}) => line(`m-${key[0]}`, { sendId: messengerSendId(key), ...more });
const said = (id: string, more: Partial<Message> = {}) => line(id, { relayed: true, operator: "person", sender: { name: "Rui *Reis*", id: "p_rui" }, ...more });
let path: Message[], out: OutItem[], contact: boolean;
const wrote = createMessengerOperator({
  store: { activePath: () => path }, conversationOf: (key) => (key === KEY || key === LATER ? "talk" : null), personId: (key) => (key === LIA ? "lia" : null), contact: () => contact,
  language: () => "en", enqueue: (item) => { out.push(item); return "id"; },
});
beforeEach(() => { path = []; out = []; contact = true; });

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

// The conversation's side of what was promised (2026-12-27-81, P12): which messages a turn is, the line with Undo, and
// whose click takes it back.
import { expect, it, vi } from "vitest";

import type { Demand } from "../../shared/demands.ts";
import type { Message } from "../store.ts";
import "../server-line-packs.ts";
import { createCommitmentsHost, spokenTurn } from "./commitments-host.ts";

const ANA = `p_${"a".repeat(22)}`, RUI = `p_${"r".repeat(22)}`, FRIDAY = Date.parse("2027-01-22T23:59:00-03:00");
const user = (text: string, at: number, more: Partial<Message> = {}): Message => ({ id: `u${at}`, role: "user", kind: "text", text, at, sender: { id: ANA, name: "Ana" }, ...more }) as Message;
const bot = (text: string, at: number, turnId: string, more: Partial<Message> = {}): Message => ({ id: `b${at}`, role: "bot", kind: "text", text, at, turnId, ...more }) as Message;

it("reads the turn as it was kept: what they wrote since the bot last spoke, and its answer", () => {
  const rows = [user("before", 1), bot("old", 2, "e1"), user("I will send it", 3), user("by Friday", 4), bot("Working", 5, "e2"), bot("Noted", 6, "e2"), user("later", 7)];
  expect(spokenTurn(rows, "e2")).toEqual({ person: ANA, said: "I will send it\n\nby Friday", replied: "Working\n\nNoted", at: 3, repliedAt: 6 });
  expect(spokenTurn(rows, "none")).toBeNull();
  expect(spokenTurn([bot("Hello", 1, "e1")], "e1"), "nobody wrote").toMatchObject({ person: null, said: "" });
});

it("knows no person in words that two wrote, a bot sent or a program brought", () => {
  for (const other of [{ sender: { id: RUI, name: "Rui" } }, { peerAsk: { botId: "b", name: "B" } }, { via: "api" }, { relayed: true }, { sender: undefined }] as Partial<Message>[]) {
    expect(spokenTurn([user("mine", 1), user("theirs", 2, other), bot("Ok", 3, "e1")], "e1")!.person, JSON.stringify(other)).toBeNull();
  }
});

function fixture() {
  const rows: Message[] = [], demand = { id: "d1", person: ANA, owner: "kiwi", title: "Send the sheet", quote: "I will send it", dueAt: FRIDAY, status: "waiting", version: 1 } as Demand;
  let current: Demand | undefined = demand;
  const life = { demands: { get: () => current }, write: { change: vi.fn((_one: Demand, patch: Partial<Demand>) => (current = { ...demand, ...patch })) } };
  const host = createCommitmentsHost({
    life: () => life as never, privateTo: () => ANA, zone: () => "America/Sao_Paulo", language: () => "pt-br",
    store: {
      messagesFor: () => rows, activePath: () => rows,
      appendMessage: (_thread, message) => { const made = { ...message, id: `m${rows.length}`, at: 1 } as Message; rows.push(made); return made; },
      patchMessage: (_thread, id, patch) => { Object.assign(rows.find((row) => row.id === id)!, patch); return undefined as never; },
    },
  });
  return { host, rows, demand, set: (next: Demand | undefined) => { current = next; } };
}

it("takes as promised only what that person typed, as a statement, in their own private conversation", () => {
  const { host, rows } = fixture();
  rows.push(user("I will send the sheet", 1), user("I will pay, if I can", 2), user("I will call", 3, { sender: { id: RUI, name: "Rui" } }), user("> I will write", 4), bot("I will check", 5, "e1"));
  const kept = ["I will send the sheet", "I will pay", "I will call", "I will write", "I will check"].map((words) => host.promised("t", ANA, words));
  expect(kept).toEqual([true, false, false, false, false]);
  expect(host.wordsOf("t", ANA, 2).map((text) => text.trim())).toEqual(["I will pay, if I can", "\uFFFC"]);
  expect(host.promised("t", RUI, "I will call"), "a guest in Ana's conversation").toBe(false);
});

it("shows one line with what was noted, its day and their words, already applied", () => {
  const { host, rows, demand } = fixture();
  host.show("t", demand);
  expect(rows).toMatchObject([{ role: "bot", kind: "options", card: { title: "Anotado para você: Send the sheet", subtitle: "", options: [], answered: "allow", autoApplied: true,
    commitment: { demand: "d1", what: "Send the sheet", quote: "I will send it", due: "2027-01-22" } } }]);
});

it("takes it back once, for that person alone, and says when it changed since", () => {
  const { host, rows, demand, set } = fixture();
  host.show("t", demand);
  const requestId = rows[0]!.card!.requestId!;
  expect(host.undo("t", requestId, RUI)).toMatchObject({ claimed: true, state: "invalid", status: 403 });
  expect(rows[0]!.card!.undone).toBeUndefined();
  expect(host.undo("t", requestId, ANA)).toEqual({ claimed: true, state: "undone" });
  expect(rows[0]!.card!.undone).toBe(true);
  expect(host.undo("t", requestId, ANA)).toEqual({ claimed: true, state: "already_undone" });
  expect(host.undo("t", "other", ANA)).toEqual({ claimed: false });
  rows[0]!.card = { ...rows[0]!.card!, undone: undefined };
  set({ ...demand, status: "done" });
  expect(host.undo("t", requestId, ANA)).toMatchObject({ claimed: true, state: "invalid", status: 409, stale: true });
});

it("wants them only in a private conversation with the single line on", () => {
  const of = (life: unknown, person: string | null) => createCommitmentsHost({ life: () => life as never, privateTo: () => person, zone: () => "UTC", language: () => "en", store: {} as never }).wanted("t");
  expect([of({}, ANA), of(undefined, ANA), of({}, null)]).toEqual([true, false, false]);
});

it("keeps a failure away from the memory being read", () => {
  const failed = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const host = createCommitmentsHost({ life: () => { throw new TypeError("secret words"); }, privateTo: () => ANA, zone: () => "UTC", language: () => "en", store: { activePath: () => [user("I will send it", 1), bot("Ok", 2, "e1")] } as never });
    expect(() => host.noticed("t", ["e1"], [{ by: "person", quote: "I will send it", what: "Send" }])).not.toThrow();
    expect(failed.mock.calls).toEqual([["demands: what was promised was not kept (TypeError)"]]);
  } finally { failed.mockRestore(); }
});

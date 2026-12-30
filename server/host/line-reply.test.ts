// What whoever took a line writes to who it is with, by its own route (2026-12-27-84, P15).
import { beforeEach, expect, it } from "vitest";

import type { Message } from "../store.ts";
import type { Line } from "../work-lines/lines.ts";
import { createLineReply, type LineReplyDeps } from "./line-reply.ts";

const LINE: Line = { id: "l-1", bot: "kiwi", origin: "contact", source: "c-1", ref: "k", label: null, createdAt: 1 }, ONE = "a".repeat(20), TWO = "b".repeat(20);
let rows: Record<string, Message[]>, keeper: string | null, may: "operator" | null, recorded: boolean, open: string[], out: string[], told: string[], left: Set<string>, acts: number, barred: "asked" | "blocked" | null;
beforeEach(() => { rows = { t: [], old: [] }; keeper = "p-1"; may = "operator"; recorded = true; open = ["t"]; out = []; told = []; left = new Set(); acts = 0; barred = null; });
const reply = createLineReply({
  line: (id) => (id === LINE.id ? LINE : null), sessions: () => ["old", "t"], open: () => open,
  access: { allows: () => may, reachLine: () => ({ ok: recorded }) }, takenBy: () => (keeper === null ? null : { person: keeper, at: 1 }),
  store: {
    bot: () => ({ id: "kiwi" }), messagesFor: (thread: string) => rows[thread]!,
    appendMessage: (thread: string, row: object) => { const message = { id: `m-${rows[thread]!.length + 1}`, at: Date.now(), ...row } as Message; rows[thread]!.push(message); return message; },
  } as unknown as LineReplyDeps["store"],
  personName: () => "Rui", outside: (_bot, _thread, { id }) => { out.push(id); left.add(id); }, isOut: (_thread, message) => left.has(message),
  barred: () => barred, wrote: (_bot, thread) => { told.push(thread); }, acted: () => { acts++; },
});

it("goes out once under the writer's name, stays in the conversation as theirs, and is there for the bot to read", () => {
  expect(reply("p-1", LINE.id, " On Monday. ", ONE)).toMatchObject({ ok: true, repeated: false, thread: "t", message: { id: "m-1", text: "On Monday." } });
  expect(rows.t).toEqual([expect.objectContaining({ role: "user", kind: "text", text: "On Monday.", relayed: true, operator: "person", sender: { name: "Rui", id: "p-1" } })]);
  expect([out, told, acts]).toEqual([["m-1"], ["t"], 1]);
});

it("is not said twice when it is sent again, also once the line was given back or its session ended", () => {
  reply("p-1", LINE.id, "On Monday.", ONE);
  expect(reply("p-1", LINE.id, "On Monday.", ONE)).toMatchObject({ ok: true, repeated: true, message: { id: "m-1" } });
  keeper = null; open = [];
  expect(reply("p-1", LINE.id, "On Monday.", ONE)).toMatchObject({ ok: true, repeated: true });
  expect([rows.t!.length, out, acts]).toEqual([1, ["m-1"], 1]);
  keeper = "p-1"; open = ["t"];
  expect(reply("p-1", LINE.id, "On Tuesday.", ONE), "the same id with other words").toEqual({ ok: false, why: "conflict" });
  expect(reply("p-1", LINE.id, "On Monday.", TWO), "the same words, said again on purpose").toMatchObject({ ok: true, repeated: false });
});

it("goes out on the second try when the server stopped between keeping it and sending it, and never after the line was given back", () => {
  reply("p-1", LINE.id, "On Monday.", ONE);
  left.clear(); keeper = null;
  reply("p-1", LINE.id, "On Monday.", ONE);
  expect(out).toEqual(["m-1"]);
  keeper = "p-1";
  reply("p-1", LINE.id, "On Monday.", ONE);
  expect(out).toEqual(["m-1", "m-1"]);
  left.clear();
  rows.t![0]!.at = Date.now() - 2 * 86_400_000;
  reply("p-1", LINE.id, "On Monday.", ONE);
  expect(out, "what is no longer remembered as sent is not sent again").toHaveLength(2);
});

it("does not take one person's id for another's", () => {
  reply("p-1", LINE.id, "On Monday.", ONE);
  keeper = "p-2";
  expect(reply("p-2", LINE.id, "Mine.", ONE)).toMatchObject({ ok: true, repeated: false });
});

it("is refused to who did not take the line, and tells who no longer operates the bot nothing", () => {
  keeper = null;
  expect(reply("p-1", LINE.id, "x", ONE)).toEqual({ ok: false, why: "not-taken" });
  keeper = "p-2";
  expect(reply("p-1", LINE.id, "x", ONE)).toEqual({ ok: false, why: "taken", by: "p-2" });
  keeper = "p-1"; open = [];
  expect(reply("p-1", LINE.id, "x", ONE)).toEqual({ ok: false, why: "no-session" });
  for (const [why, sessions] of [["asked", ["t"]], ["blocked", ["t"]], ["asked", []]] as const) {
    barred = why; open = [...sessions];
    expect(reply("p-1", LINE.id, "x", ONE), "and nothing is kept").toEqual({ ok: false, why });
  }
  barred = null; open = ["t"]; recorded = false;
  expect(reply("p-1", LINE.id, "x", ONE), "what could not go on record did not happen").toEqual({ ok: false, why: "missing" });
  recorded = true; may = null;
  expect(reply("p-1", LINE.id, "x", ONE)).toEqual({ ok: false, why: "missing" });
  expect(reply("p-1", "l-9", "x", ONE)).toEqual({ ok: false, why: "missing" });
  expect([rows.t, out]).toEqual([[], []]);
});

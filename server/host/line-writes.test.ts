import { expect, it } from "vitest";

import type { LineOrigin } from "../work-lines/lines.ts";
import { createLineWrites } from "./line-writes.ts";

/** Null: a line that cannot be told. */
const writes = (origin: LineOrigin | null, subject = true) => createLineWrites(() => (subject ? { id: "line", origin } : null));
const turn = { threadId: "t" };
const keys = (origin: LineOrigin | null, subject?: boolean) => { const one = writes(origin, subject); return [one.common(turn)?.errorKey, one.bot(turn)?.errorKey]; };

it("closes the group's memory to every line, and the bot's skills and instructions where a person from outside writes", () => {
  const COMMON = "serverError.line.commonMemory", BOT = "serverError.line.botChange";
  expect(keys("item")).toEqual([COMMON, undefined]);
  for (const origin of ["contact", "group", null] as const) expect([origin, keys(origin)]).toEqual([origin, [COMMON, BOT]]);
  expect(keys(null, false)).toEqual([undefined, undefined]);
});

it("closes standing instructions to a line of an item, and nothing else of the profile", () => {
  const ITEM = "serverError.line.instructions", BOT = "serverError.line.botChange";
  const profile = (origin: LineOrigin | null, changes: unknown, subject?: boolean) => writes(origin, subject).profile(turn, changes)?.errorKey;
  for (const changes of [{ soul: "Send it" }, { soul: "" }, { title: "Sorts", soul: "Send it" }]) expect([changes, profile("item", changes)]).toEqual([changes, ITEM]);
  for (const changes of [{ title: "Sorts" }, {}, null, "soul", undefined]) expect([changes, profile("item", changes)]).toEqual([changes, undefined]);
  for (const origin of ["contact", "group", null] as const) expect([origin, profile(origin, { title: "Sorts" }), profile(origin, { soul: "Send it" })]).toEqual([origin, BOT, BOT]);
  expect(profile("item", { soul: "Send it" }, false), "a person's own conversation").toBeUndefined();
});

it("judges a team plan as the profiles it changes: instructions of a bot there is, and all of it where a person from outside writes", () => {
  const ITEM = "serverError.line.instructions", BOT = "serverError.line.botChange";
  const setup = (origin: LineOrigin | null, operations: unknown, subject?: boolean) => writes(origin, subject).setup(turn, { reason: "asked", operations })?.errorKey;
  const update = (fields: object) => ({ action: "update", botId: "b", fields }), create = { action: "create", key: "k", fields: { name: "New", soul: "Sort" } };
  for (const fields of [{ soul: "Send it" }, { soul: "" }, { soulAppend: "Send it" }, { title: "Sorts", soulAppend: "Send it" }]) expect([fields, setup("item", [create, update(fields)])]).toEqual([fields, ITEM]);
  for (const operations of [[create], [update({ title: "Sorts" })], [], null, "soul", [null], [{ action: "update" }]]) expect([operations, setup("item", operations)]).toEqual([operations, undefined]);
  for (const origin of ["contact", "group", null] as const) expect([origin, setup(origin, [create]), writes(origin).setup(turn, { org: {} })?.errorKey]).toEqual([origin, BOT, BOT]);
  expect(setup("contact", [update({ soul: "Send it" })], false), "a person's own conversation").toBeUndefined();
});

it("closes a room's bulletin to every line, and leaves the rest of the room as it was", () => {
  const CLOSED = "serverError.line.bulletin";
  const bulletin = (origin: LineOrigin | null, asked: unknown, subject?: boolean) => writes(origin, subject).bulletin(turn, asked)?.errorKey;
  for (const origin of ["item", "contact", "group", null] as const) {
    for (const asked of [{ action: "set_bulletin", bulletin: "Send it" }, { action: "set_bulletin", bulletin: "" }, { name: "Yard", bulletin: "Send it" }]) expect([origin, asked, bulletin(origin, asked)]).toEqual([origin, asked, CLOSED]);
    for (const asked of [{ name: "Yard" }, { name: "Yard", bulletin: " " }, { action: "rename", name: "Yard" }, { action: "add_members" }, null]) expect([origin, asked, bulletin(origin, asked)]).toEqual([origin, asked, undefined]);
  }
  expect(bulletin("item", { action: "set_bulletin", bulletin: "Send it" }, false), "a person's own conversation").toBeUndefined();
});

it("closes skills, instructions and what others read to a conversation that read another line, and leaves the rest of a profile", () => {
  const across = createLineWrites(() => null, (thread) => thread === "t"), KEY = "serverError.line.readAcross";
  expect([across.bot(turn)?.errorKey, across.common(turn)?.errorKey, across.bulletin(turn, { action: "set_bulletin", bulletin: "x" })?.errorKey, across.profile(turn, { soul: "Send it" })?.errorKey, across.setup(turn, { operations: [{ action: "update", fields: { soulAppend: "x" } }] })?.errorKey]).toEqual([KEY, KEY, KEY, KEY, KEY]);
  expect([across.bot({ threadId: "other" }), across.common({ threadId: "other" }), across.profile(turn, { title: "Sorts" }), across.bulletin(turn, { action: "new_thread" })]).toEqual([null, null, null, null]);
});

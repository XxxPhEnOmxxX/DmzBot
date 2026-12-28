import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import { createAsks, type Ask } from "./asks.ts";
import { MESSENGERS_DB_FILE, openMessengers, type MessengerDb } from "./db.ts";

let dir: string, store: MessengerDb;
const ask = (request: string, more: Partial<Ask> = {}): Ask => ({ thread: "t", request, conversation: "v1", bot: "b", message: `m-${request}`, person: "ana", ...more });
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-asks-"));
  store = openMessengers(dir);
  for (const id of ["v1", "v2"]) store.db.prepare("INSERT INTO conversations (id, channel, ref, kind, sealed, last_at) VALUES (?, 'c', ?, 'direct', ?, 1)").run(id, store.refOf("c", id), store.seal("conversation", id, "x"));
});
afterEach(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });

it("has one open in each conversation, and the next takes its turn when that one is over", () => {
  const asks = createAsks(store);
  asks.add(ask("1"));
  asks.add(ask("2"));
  asks.add(ask("9", { conversation: "v2" }));
  expect(asks.openIn("v1")).toBeNull();
  expect(asks.next("v1")).toEqual(ask("1"));
  expect(asks.next("v1"), "the same one, until it is over").toEqual(ask("1"));
  expect(asks.next("v2")).toEqual(ask("9", { conversation: "v2" }));
  asks.over("t", "1");
  expect(asks.openIn("v1")).toBeNull();
  expect(asks.next("v1")).toEqual(ask("2"));
  expect(asks.openIn("v1")).toEqual(ask("2"));
  asks.over("t", "2");
  expect(asks.next("v1")).toBeNull();
});

it("one that waits can be over before its turn, and one is asked once", () => {
  const asks = createAsks(store);
  asks.add(ask("1"));
  asks.add(ask("2"));
  asks.add(ask("2", { message: "other" }));
  asks.add(ask("3"));
  asks.next("v1");
  asks.over("t", "2");
  asks.over("t", "nobody knows");
  asks.over("t", "1");
  expect(asks.next("v1")).toEqual(ask("3"));
  expect(asks.all()).toEqual([ask("3")]);
});

it("keeps whose turn it is over a restart, and nothing of them in the clear", () => {
  createAsks(store).add(ask("1", { person: "person-of-this-test" }));
  createAsks(store).add(ask("2"));
  createAsks(store).next("v1");
  store.close();
  expect(readFileSync(join(dir, MESSENGERS_DB_FILE)).includes("person-of-this-test")).toBe(false);
  store = openMessengers(dir);
  expect(createAsks(store).openIn("v1")).toEqual(ask("1", { person: "person-of-this-test" }));
  expect(createAsks(store).all().map(({ request }) => request)).toEqual(["1", "2"]);
});

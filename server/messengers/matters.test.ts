import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import { openMessengers } from "./db.ts";
import { createMatters } from "./matters.ts";

let dir: string, store: ReturnType<typeof openMessengers>;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-matters-")); store = openMessengers(dir);
  for (const [id, owner] of [["v", null], ["w", "sales"]] as const) store.db.prepare("INSERT INTO conversations (id, channel, ref, kind, sealed, owner) VALUES (?, 'c', ?, 'direct', x'00', ?)").run(id, store.refOf("c", id), owner);
});
afterEach(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });

const PART = { conversation: "v", bot: "orders", person: "p_ana", thread: "t", title: "The part" };

it("is found again by who opened it, there, by its title, while it is open", () => {
  const matters = createMatters(store), id = matters.open(PART);
  expect(matters.find({ ...PART, title: " the  PART " })).toBe(id);
  for (const other of [{ person: "p_bia" }, { bot: "sales" }, { conversation: "w" }, { title: "Another" }]) expect(matters.find({ ...PART, ...other })).toBeNull();
  store.db.prepare("UPDATE matters SET closed_at = 1").run();
  expect(matters.find(PART)).toBeNull();
});

it("keeps its title sealed, and is gone when its start did not begin", () => {
  const matters = createMatters(store), id = matters.open(PART);
  expect(Buffer.from(store.db.prepare("SELECT sealed FROM matters").get()!.sealed as Uint8Array).includes("The part")).toBe(false);
  matters.drop(id);
  expect(store.db.prepare("SELECT 1 FROM matters").get()).toBeUndefined();
});

it("gives the conversation to the bot that writes only when no bot has it", () => {
  const matters = createMatters(store), owner = (id: string) => store.db.prepare("SELECT owner FROM conversations WHERE id = ?").get(id)!.owner;
  matters.began("v", "orders"); matters.began("w", "orders");
  expect([owner("v"), owner("w")]).toEqual(["orders", "sales"]);
});

it("knows who is told of what became of a message, also after a restart", () => {
  const matters = createMatters(store), id = matters.open(PART);
  store.db.prepare("INSERT INTO starts (id, channel, link, matter, way, by, out, fresh, at) VALUES ('s', 'c', 'l', ?, 'order', 'p_ana', 'out-1', 1, 1)").run(id);
  expect(createMatters(store).ofMessage("out-1")).toEqual({ thread: "t", person: "p_ana" });
  expect(matters.ofMessage("out-2")).toBeNull();
});

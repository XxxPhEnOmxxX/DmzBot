// Of a connection that takes part in no group, nothing of one reaches disk, a hook or the log (2026-12-29-34). Of one
// that does, what the 96 has kept is kept as before.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import { createBlocks } from "./blocks.ts";
import { openMessengers, type MessengerDb } from "./db.ts";
import type { Incoming, MessengerAbilities } from "./driver.ts";
import type { Standing } from "./group-intake.ts";
import { createIntake } from "./intake.ts";

const GROUP = { id: "g", kind: "group" as const, name: "Site" }, ANA = { id: "ana", name: "Ana" };
const SAID: Incoming = { is: "message", id: "m1", at: 1_000, conversation: GROUP, from: ANA, text: "@bot hi", forwarded: false, mentioned: true, ownNumber: false };
const ALL: Incoming[] = [
  SAID,
  { is: "joined", conversation: GROUP, at: 1_001, bot: true } as unknown as Incoming,
  { is: "joined", conversation: GROUP, at: 1_002, from: ANA } as unknown as Incoming,
  { is: "group", conversation: GROUP, name: "Site two" } as unknown as Incoming,
  { is: "moved", conversation: GROUP, to: "g2" } as unknown as Incoming,
  { is: "left", conversation: GROUP } as unknown as Incoming,
];
let dir: string, store: MessengerDb, standing: Standing, asked: string[], logged: string[];
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "dmz-nogroups-")); store = openMessengers(dir); asked = []; logged = []; });
afterEach(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });

const open = (groups: MessengerAbilities["groups"]) => createIntake({
  store, blocks: createBlocks(store, () => "org/one"), service: () => ({ space: "one", can: { groups } }), personOf: () => null,
  attends: () => ({ refuse: "no-bot" }), brought: () => null, waitsForYes: () => false, askAgain: () => null, ended: async () => {}, deliver: async () => {}, notice: () => {},
  log: (line) => { logged.push(line); },
  // Every hook of the groups is written down by its name, whichever it is.
  groups: new Proxy({ standing: () => standing }, { has: () => true, get: (own, name) => (name === "standing" ? own.standing : (...given: unknown[]) => { asked.push(String(name)); return name === "busy" || name === "taken" ? false : given.length ? undefined : null; }) }) as never,
});
const rows = () => Object.fromEntries(["conversations", "group_ids", "group_members", "inbox", "outbox"].map((table) => [table, Number(store.db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n)]));

it.each(["active", "pending", "out"] as const)("leaves nothing of a group it takes no part in, also of one that is %s", async (is) => {
  standing = is === "active" ? { is, mode: "called", bots: ["orders"], readsSince: 1 } : { is };
  const intake = open("none");
  for (const news of ALL) await intake.receive("c", news);
  intake.close();
  expect(rows()).toEqual({ conversations: 0, group_ids: 0, group_members: 0, inbox: 0, outbox: 0 });
  expect([asked, logged]).toEqual([[], []]);
});

it("keeps what is said in a group that was let in, where it takes part in them", async () => {
  standing = { is: "active", mode: "called", bots: ["orders"], readsSince: 1 };
  const intake = open("existing");
  await intake.receive("c", SAID);
  expect(rows()).toMatchObject({ conversations: 1, group_ids: 1, group_members: 1, inbox: 1 });
  intake.close();
});

it("keeps of one nobody decided on that it is there, and asks, with nothing of what is said", async () => {
  standing = { is: "pending" };
  const intake = open("existing");
  await intake.receive("c", SAID);
  intake.close();
  expect(rows()).toMatchObject({ conversations: 1, inbox: 0 });
  expect(asked).toContain("pending");
});

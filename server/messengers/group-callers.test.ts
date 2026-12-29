import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import { MESSENGERS_DB_FILE, openMessengers, type MessengerDb } from "./db.ts";
import { createGroupCallers } from "./group-callers.ts";

const DAY = 24 * 60 * 60_000, K = ["a", "b", "c"].map((letter) => letter.repeat(43)) as [string, string, string];
let dir: string, store: MessengerDb, clock: number;
const callers = () => createGroupCallers(store, () => clock);
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-callers-")); store = openMessengers(dir); clock = 1_000 * DAY;
  store.db.prepare("INSERT INTO conversations (id, channel, ref, kind, sealed, last_at) VALUES ('sales', 'office', ?, 'group', x'00', 1)").run(store.refOf("c", "sales"));
});
afterEach(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });

it("keeps whose each turn was and what it answers, also after the server stopped", () => {
  callers().keep(K[0], { conversation: "sales", reach: { person: "ana" }, quotes: "msg-4471" });
  callers().keep(K[1], { conversation: "sales", reach: { outsider: true } });
  callers().keep(K[2], { conversation: "sales", reach: { nobody: true } });
  store.close(); store = openMessengers(dir);
  expect(K.map((key) => callers().of(key))).toEqual([
    { conversation: "sales", reach: { person: "ana" }, quotes: "msg-4471" }, { conversation: "sales", reach: { outsider: true } }, { conversation: "sales", reach: { nobody: true } },
  ]);
  expect(callers().of("d".repeat(43))).toBeNull();
  expect(readFileSync(join(dir, MESSENGERS_DB_FILE)).includes("msg-4471"), "the service's id is sealed").toBe(false);
});

it("knows the turns whose end nobody is told", () => {
  callers().keep(K[0], { conversation: "sales", reach: { nobody: true }, silent: true });
  callers().keep(K[1], { conversation: "sales", reach: { nobody: true } });
  store.close(); store = openMessengers(dir);
  expect([callers().of(K[0]), callers().of(K[1])]).toEqual([{ conversation: "sales", reach: { nobody: true }, silent: true }, { conversation: "sales", reach: { nobody: true } }]);
});

it("has no conversation to answer in for a turn whose end nobody is told, though its message came by one", () => {
  callers().keep(K[0], { conversation: "sales", reach: { nobody: true }, silent: true });
  callers().keep(K[1], { conversation: "sales", reach: { nobody: true } });
  expect([callers().answeredIn(K[0], "sales"), callers().answeredIn(K[1], null), callers().answeredIn(K[2], "direct"), callers().answeredIn(K[2], null)]).toEqual([null, "sales", "direct", null]);
});

it("says the same of a turn that comes again as the first time", () => {
  callers().keep(K[0], { conversation: "sales", reach: { outsider: true } });
  callers().keep(K[0], { conversation: "sales", reach: { person: "ana" } });
  expect(callers().of(K[0])!.reach).toEqual({ outsider: true });
});

it("forgets them after a week, and with their group", () => {
  callers().keep(K[0], { conversation: "sales", reach: { person: "ana" } });
  clock += 7 * DAY + 1;
  callers().keep(K[1], { conversation: "sales", reach: { person: "ana" } });
  expect([callers().of(K[0]), callers().of(K[1])]).toMatchObject([null, {}]);
  store.db.exec("DELETE FROM conversations");
  expect(callers().of(K[1])).toBeNull();
});

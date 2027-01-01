import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import { createPendingOrders, PENDING_ORDERS_FILE } from "./messenger-order-pending.ts";

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "dmz-pending-orders-")); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });
const asked = (request: string, bot = "b") => ({ request, thread: "t", bot, person: "p" });
const file = () => readFileSync(join(dir, PENDING_ORDERS_FILE), "utf8");

it("keeps what had no outcome across a restart, and only until it is done", () => {
  const first = createPendingOrders(dir);
  first.begin(asked("r1"));
  first.begin(asked("r2"));
  first.done("r1");
  expect(createPendingOrders(dir).all()).toEqual([asked("r2")]);
});

it("forgets it with the contact and with the bot", () => {
  const pending = createPendingOrders(dir);
  pending.begin(asked("r1"));
  pending.at("r1", { conversation: "talk", contact: "k" });
  pending.begin(asked("r2", "other"));
  pending.begin(asked("r3"));
  pending.dropContact("k");
  expect(createPendingOrders(dir).all().map(({ request }) => request)).toEqual(["r2", "r3"]);
  pending.dropBot("other");
  expect(createPendingOrders(dir).all().map(({ request }) => request)).toEqual(["r3"]);
  expect(file()).not.toContain("talk");
});

it("names the contact of a conversation by itself, as it begins and once there is one", () => {
  const pending = createPendingOrders(dir, (conversation) => (conversation === "talk" ? "k" : null));
  pending.begin({ ...asked("r1"), conversation: "talk" });
  pending.begin(asked("r2"));
  pending.at("r2", { conversation: "talk" });
  pending.begin({ ...asked("r3"), conversation: "nobody" });
  expect(pending.all().map(({ contact }) => contact)).toEqual(["k", "k", undefined]);
});

it("starts empty from a file that cannot be read", () => {
  writeFileSync(join(dir, PENDING_ORDERS_FILE), "{ not json");
  expect(createPendingOrders(dir).all()).toEqual([]);
});

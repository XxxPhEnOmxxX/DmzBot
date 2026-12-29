import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBlocks } from "./blocks.ts";
import { openMessengers } from "./db.ts";
import type { Incoming } from "./driver.ts";
import { createIntake, type Received } from "./intake.ts";
import { createOwners } from "./owner.ts";
import { goBy, stillClock } from "./testing/clock.ts";

const ends: (() => void)[] = [];
beforeEach(() => { stillClock(1_800_000_000_000); });
afterEach(() => { for (const end of ends.splice(0)) end(); vi.useRealTimers(); });

let ids = 0;
const message = (text: string): Incoming => ({ is: "message", id: `m${++ids}`, at: Date.now(), conversation: { id: "v", kind: "direct" }, from: { id: "id-rui", name: "Rui" }, text, forwarded: false, mentioned: false, ownNumber: false });

/** Rui wrote once, and `orders` has the conversation. */
async function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "dmz-owner-")), delivered: Received[] = [], ended = vi.fn(async () => {}), untold = vi.fn(), brought = vi.fn(() => null);
  let store = openMessengers(dir);
  const make = () => createIntake({
    store, blocks: createBlocks(store, () => "org/one"), service: () => ({ space: "one" }), personOf: () => null, brought, waitsForYes: () => false, askAgain: () => null, ended, untold, notice() {},
    attends: ({ owner }) => ({ bot: owner ?? "orders", link: "l", by: owner ? "owner" : "default", as: "contact" }), deliver: async (item) => { delivered.push(item); },
  });
  let intake = make(), owners = createOwners(store);
  ends.push(() => { intake.close(); store.close(); rmSync(dir, { recursive: true, force: true }); });
  const receive = async (text: string) => { await intake.receive("c", message(text)); await goBy(); };
  await receive("where is my order?");
  const { conversation, messages: [first] } = delivered[0]!, passed = [{ key: first!.key, what: "message", by: "orders", text: "where is my order?", summary: "They bought a crate." }] as const;
  return {
    dir, conversation, passed, delivered, ended, untold, brought, receive, store: () => store, finished: (text: string, failed?: boolean) => owners.finished(conversation, first!.key, "orders", text, failed),
    move: (from: string, to: string, more: Partial<Parameters<typeof owners.move>[0]> = {}) => owners.move({ conversation, from, to, by: "bot", passed, ...more }),
    owner: () => store.db.prepare("SELECT owner FROM conversations").get()!.owner,
    async wake() { intake.wake(conversation); await goBy(); },
    async restart() { intake.close(); store.close(); store = openMessengers(dir); intake = make(); owners = createOwners(store); intake.resume(); await goBy(); },
  };
}

describe("who has a conversation", () => {
  it("changes once, when two pass it on at the same time", async () => {
    const { move, owner } = await fixture();
    expect([move("orders", "shipping"), move("orders", "billing")]).toEqual(["moved", "not-owner"]);
    expect(owner()).toBe("shipping");
  });

  it("is given the message that asked for it, sealed while it waits, and no wish or code is read in it again", async () => {
    const { move, wake, delivered, dir, passed, brought, store } = await fixture();
    move("orders", "shipping");
    store().db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    expect(readFileSync(join(dir, "messengers.db")).toString("latin1")).not.toMatch(/where is my order|bought a crate/);
    await wake();
    expect(delivered).toHaveLength(2);
    const [{ messages: [old], who }, { messages: [now], ...item }] = delivered as [Received, Received], { key, ...words } = passed[0];
    expect(item).toMatchObject({ bot: "shipping", by: "owner", who, name: "Rui" });
    expect(now).toEqual({ key: expect.stringMatching(/^[\w-]{43}$/), at: old!.at, forwarded: false, missed: false, passed: words });
    expect(now!.key).not.toBe(key);
    const receivedAt = (ref: string) => store().db.prepare("SELECT received_at FROM inbox WHERE ref = ?").get(ref)!.received_at;
    expect(receivedAt(now!.key)).toBe(receivedAt(key));
    expect(brought).toHaveBeenCalledTimes(1);
  });

  it("gets it after a stop between the two, once", async () => {
    const { move, restart, delivered } = await fixture();
    move("orders", "shipping");
    await restart();
    await restart();
    expect(delivered.map(({ bot }) => bot)).toEqual(["orders", "shipping"]);
  });

  it("gets it before what they wrote since", async () => {
    const { move, receive, delivered } = await fixture();
    move("orders", "shipping");
    await receive("and the other one?");
    expect(delivered.slice(1).map(({ bot, messages }) => [bot, messages[0]!.passed?.what ?? messages[0]!.text])).toEqual([["shipping", "message"], ["shipping", "and the other one?"]]);
  });

  it("does not go round between bots with nobody writing: the third is refused, and a new message starts over", async () => {
    const { move, wake, receive, owner } = await fixture();
    expect(move("orders", "shipping")).toBe("moved");
    await wake();
    expect(move("shipping", "orders")).toBe("moved");
    await wake();
    expect(move("orders", "shipping")).toBe("back-and-forth");
    expect(owner()).toBe("orders");
    expect(move("orders", "shipping", { by: "person" })).toBe("moved");
    await wake();
    expect(move("shipping", "orders", { passed: undefined })).toBe("back-and-forth");
    await vi.advanceTimersByTimeAsync(1);
    await receive("hello?");
    expect(move("shipping", "orders", { passed: undefined })).toBe("moved");
  });

  it("counts the times they passed it on past a restart, so a loop does not start again with it", async () => {
    const { move, wake, restart, receive } = await fixture();
    move("orders", "shipping");
    await wake();
    move("shipping", "orders");
    await wake();
    await restart();
    expect(move("orders", "shipping")).toBe("back-and-forth");
    await vi.advanceTimersByTimeAsync(1);
    await receive("hello?");
    expect(move("orders", "shipping", { passed: undefined })).toBe("moved");
  });

  it("changes nothing when what goes with it is not known", async () => {
    const { move, owner } = await fixture();
    expect(() => move("orders", "shipping", { passed: [{ key: "gone", what: "message", by: "orders", text: "?" }] })).toThrow();
    expect(owner()).toBe("orders");
  });
});

describe("what a bot finished after it passed the conversation on", () => {
  it("goes to whoever has it by then", async () => {
    const { move, wake, finished, delivered } = await fixture();
    move("orders", "shipping", { passed: undefined });
    move("shipping", "billing", { passed: undefined });
    finished("The crate weighs 40 kg.");
    await wake();
    expect(delivered.at(-1)).toMatchObject({ bot: "billing", messages: [{ passed: { what: "result", by: "orders", text: "The crate weighs 40 kg." } }] });
  });

  it("goes to them too when it failed, with nothing to tell but that", async () => {
    const { move, wake, finished, delivered } = await fixture();
    move("orders", "shipping", { passed: undefined });
    finished("", true);
    await wake();
    expect(delivered.at(-1)).toMatchObject({ bot: "shipping", messages: [{ passed: { what: "result", by: "orders", text: "", failed: true } }] });
  });

  it("goes to them once when it failed, past a restart, and what is finished after it still goes", async () => {
    const { move, restart, wake, finished, delivered } = await fixture();
    move("orders", "shipping", { passed: undefined });
    expect(finished("", true)).toBe(true);
    await wake();
    await restart();
    expect(finished("", true)).toBe(false);
    await wake();
    expect(delivered).toHaveLength(2);
    expect([finished("It weighs 40 kg."), finished("It weighs 40 kg.")], "two pieces of work may end alike").toEqual([true, true]);
  });

  it("goes to them when the server stopped halfway through keeping it", async () => {
    const { move, restart, wake, finished, delivered, store } = await fixture();
    move("orders", "shipping", { passed: undefined });
    store().db.exec("CREATE TRIGGER stops BEFORE UPDATE OF sealed ON inbox BEGIN SELECT RAISE(ABORT, 'stopped'); END");
    expect(() => finished("", true)).toThrow("stopped");
    store().db.exec("DROP TRIGGER stops");
    await restart();
    expect(finished("", true)).toBe(true);
    await wake();
    expect(delivered.at(-1)).toMatchObject({ bot: "shipping", messages: [{ passed: { failed: true } }] });
  });

  it.each(["asked", "admin"] as const)("goes to nobody once they are blocked (%s), and that is said", async (why) => {
    const { move, wake, finished, delivered, untold, store } = await fixture();
    move("orders", "shipping", { passed: undefined });
    createBlocks(store(), () => "org/one").block("c", String(store().db.prepare("SELECT id FROM contacts").get()!.id), why, null);
    finished("The crate weighs 40 kg.");
    await wake();
    expect(delivered).toHaveLength(1);
    expect(untold.mock.calls).toEqual([["orders", "c"]]);
  });
});

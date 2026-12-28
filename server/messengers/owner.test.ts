import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { openMessengers } from "./db.ts";
import type { Incoming } from "./driver.ts";
import { createIntake, type Received } from "./intake.ts";
import { createOwners } from "./owner.ts";

const ends: (() => void)[] = [];
beforeEach(() => { vi.useFakeTimers({ now: 1_800_000_000_000 }); });
afterEach(() => { for (const end of ends.splice(0)) end(); vi.useRealTimers(); });

let ids = 0;
const message = (text: string): Incoming => ({ is: "message", id: `m${++ids}`, at: Date.now(), conversation: { id: "v", kind: "direct" }, from: { id: "id-rui", name: "Rui" }, text, forwarded: false, mentioned: false, ownNumber: false });

/** Rui wrote once, and `orders` has the conversation. */
async function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "dmz-owner-")), delivered: Received[] = [], ended = vi.fn(async () => {}), brought = vi.fn(() => null);
  let store = openMessengers(dir);
  const make = () => createIntake({
    store, service: () => ({ space: "one" }), personOf: () => null, brought, waitsForYes: () => false, ended, notice() {},
    attends: ({ owner }) => ({ bot: owner ?? "orders", link: "l", by: owner ? "owner" : "default", as: "contact" }), deliver: async (item) => { delivered.push(item); },
  });
  let intake = make(), owners = createOwners(store);
  ends.push(() => { intake.close(); store.close(); rmSync(dir, { recursive: true, force: true }); });
  const receive = async (text: string) => { await intake.receive("c", message(text)); await vi.advanceTimersByTimeAsync(0); };
  await receive("where is my order?");
  const { conversation, messages: [first] } = delivered[0]!, passed = { key: first!.key, thread: "t1", line: "line-1" };
  return {
    dir, conversation, passed, delivered, ended, brought, receive,
    move: (from: string, to: string, more: Partial<Parameters<typeof owners.move>[0]> = {}) => owners.move({ conversation, from, to, by: "bot", passed, ...more }),
    owner: () => store.db.prepare("SELECT owner FROM conversations").get()!.owner,
    async wake() { intake.wake(conversation); await vi.advanceTimersByTimeAsync(0); },
    async restart() { intake.close(); store.close(); store = openMessengers(dir); intake = make(); owners = createOwners(store); intake.resume(); await vi.advanceTimersByTimeAsync(0); },
  };
}

describe("who has a conversation", () => {
  it("changes once, when two pass it on at the same time", async () => {
    const { move, owner } = await fixture();
    expect([move("orders", "shipping"), move("orders", "billing")]).toEqual(["moved", "not-owner"]);
    expect(owner()).toBe("shipping");
  });

  it("is given the message that asked for it, by where the web has it and with no word of it here", async () => {
    const { move, wake, delivered, dir, passed, brought, ended } = await fixture();
    move("orders", "shipping");
    await wake();
    expect(delivered).toHaveLength(2);
    expect(delivered[1]).toMatchObject({ bot: "shipping", by: "owner", who: delivered[0]!.who, name: "Rui", messages: [{ key: passed.key, passed: { thread: "t1", line: "line-1", turn: expect.any(String) } }] });
    expect(delivered[1]!.messages[0]!.text).toBeUndefined();
    expect(readFileSync(join(dir, "messengers.db")).toString("latin1")).not.toContain("line-1");
    // It was read as a code, an invitation or a wish when it came.
    expect([brought.mock.calls.length, ended.mock.calls.length]).toEqual([1, 0]);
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
    expect(delivered.slice(1).map(({ bot, messages }) => [bot, messages[0]!.passed?.line ?? messages[0]!.text])).toEqual([["shipping", "line-1"], ["shipping", "and the other one?"]]);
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
    await receive("hello?");
    expect(move("shipping", "orders", { passed: undefined })).toBe("moved");
  });

  it("changes nothing while its message is still being handed over", async () => {
    const { move, owner } = await fixture();
    move("orders", "shipping");
    expect(() => move("shipping", "orders")).toThrow();
    expect(owner()).toBe("shipping");
  });
});

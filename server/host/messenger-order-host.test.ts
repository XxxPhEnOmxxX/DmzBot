import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { openMessengers } from "../messengers/db.ts";
import { sealSender } from "../messengers/sender.ts";
import { serverLine } from "../server-lines.ts";
import type { Message } from "../store.ts";
import { contactByNumber, createOrderHost, type OrderHostDeps } from "./messenger-order-host.ts";
import { createPendingOrders } from "./messenger-order-pending.ts";

const ends: (() => void)[] = [];
afterEach(() => { for (const end of ends.splice(0)) end(); });

/** The order as the server mounts it, with a yes it stopped on. `keeps`: whether who asked edits or operates the bot. */
function stopped(keeps: boolean): string[] {
  const dir = mkdtempSync(join(tmpdir(), "dmz-order-host-")), db = openMessengers(dir);
  ends.push(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  createPendingOrders(dir).begin({ request: "messenger-start-1", thread: "t", bot: "orders", person: "p_ana" });
  const lines = [{ id: "m1", role: "bot", kind: "options", card: { requestId: "messenger-start-1", startRequest: { name: "Rui" } } } as unknown as Message];
  createOrderHost({
    db, dataDir: dir, keeps: (person: string, bot: string) => keeps && person === "p_ana" && bot === "orders", language: () => "en",
    store: { messagesFor: () => lines, appendMessage: (_thread: string, message: Message) => { lines.push(message); return message; }, patchMessage: () => lines[0]! },
    blocks: { onWish: () => {} }, onOutcome: () => {},
  } as unknown as OrderHostDeps).recover();
  return lines.slice(1).map(({ tool }) => tool!.name);
}

describe("who asked, told as the server is back", () => {
  it.each([[true, "orderUnsure"], [false, "orderUnsureBlind"]] as const)("is sent to check the conversation only if they edit or operate the bot: %s", (keeps, key) => {
    expect(stopped(keeps)).toEqual([`notice: ${serverLine("en", `server.messengers.${key}`, { name: "Rui" })}`]);
  });
});

describe("whom a card to a number is for, among who already talks with the bot", () => {
  it.each([["+5511987654321", "551187654321"], ["551187654321", "+55 11 98765-4321"], ["5215512345678", "+52 55 1234 5678"]])("is who the service told of as %s when ordered as %s", (told, ordered) => {
    const dir = mkdtempSync(join(tmpdir(), "dmz-order-host-")), store = openMessengers(dir);
    ends.push(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
    store.db.prepare("INSERT INTO contacts (id, channel, ref, sealed, first_at, last_at) VALUES ('k', 'c', ?, ?, 1, 1)").run(store.refOf("space", "lia"), sealSender(store, "contact", "k", { id: "lia", name: "Lia", phone: told }));
    store.db.prepare("INSERT INTO conversations (id, channel, ref, kind, contact, sealed, last_at) VALUES ('v', 'c', ?, 'direct', 'k', x'00', 1)").run(store.refOf("space", "lia"));
    expect(contactByNumber(store, "c", "orders", ordered)).toBe("k");
    expect(contactByNumber(store, "c", "orders", "+5511911112222")).toBeNull();
  });
});

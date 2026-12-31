import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { openMessengers } from "../messengers/db.ts";
import { sealSender } from "../messengers/sender.ts";
import { contactByNumber } from "./messenger-order-host.ts";

const ends: (() => void)[] = [];
afterEach(() => { for (const end of ends.splice(0)) end(); });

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

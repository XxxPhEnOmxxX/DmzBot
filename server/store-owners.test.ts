import { rmSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";

import { botOwner, nameFromEmail } from "../shared/bot-owner.ts";
import { DATA_DIR } from "./config.ts";
import type { ModelSelection } from "./contracts.ts";
import { setCreatedBy, setReportsTo } from "./bot-owners.ts";
import { Store } from "./store.ts";

const selection = (): ModelSelection => ({ instanceId: "claude", model: "claude-sonnet-5" });
const ADA = "ada@acme.test", BOB = "bob@acme.test";

describe("a Team Cloud bot's owner", () => {
  beforeEach(() => rmSync(DATA_DIR, { recursive: true, force: true }));

  it("is whoever it reports to, else whoever created it, else nobody", () => {
    expect(botOwner({ createdBy: " Ada@Acme.test " })).toBe(ADA);
    expect(botOwner({ createdBy: ADA, reportsTo: BOB })).toBe(BOB);
    expect(botOwner({})).toBeNull();
    expect(nameFromEmail("marie-claire.dupont@acme.test")).toBe("Marie Claire Dupont");
  });

  it("hands bots over and back to their creator, together", () => {
    const store = new Store(selection);
    const fox = store.createBot({ name: "Fox", section: "Product A", createdBy: ADA });
    const owl = store.createBot({ name: "Owl", section: "Product A", createdBy: ADA });
    const changed = setReportsTo(store, [fox.id, owl.id], " Bob@Acme.test ");
    expect(changed.ok).toBe(true);
    expect([store.bot(fox.id), store.bot(owl.id)].map((bot) => botOwner(bot!))).toEqual([BOB, BOB]);
    expect(setReportsTo(store, [fox.id], null).ok).toBe(true);
    expect(store.bot(fox.id)?.reportsTo).toBeUndefined();
    expect(new Store(selection).bot(fox.id)).not.toHaveProperty("reportsTo");
    expect(botOwner(store.bot(fox.id)!)).toBe(ADA);
    expect(setReportsTo(store, ["missing"], BOB)).toEqual({ ok: false, reason: "unavailable" });
    setCreatedBy(store, fox.id, BOB);
    expect(store.bot(fox.id)?.createdBy).toBe(ADA);
  });
});

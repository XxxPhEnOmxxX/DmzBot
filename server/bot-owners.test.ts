import { describe, expect, it } from "vitest";

import type { BotAccess } from "../shared/bot-access.ts";
import { forgetMember, setReportsTo } from "./bot-owners.ts";
import { memberLevel } from "./bot-visibility.ts";
import { personKeyOf } from "./person-key.ts";
import type { BotRecord } from "./store.ts";

const BOB = "bob@acme.test";

function storeOf(bots: Array<Partial<BotRecord> & { id: string }>) {
  const list = bots as BotRecord[];
  return {
    get bots() { return list; },
    bot: (id: string) => list.find((bot) => bot.id === id) ?? null,
    patchBot: (id: string, patch: Partial<BotRecord>) => { const bot = list.find((one) => one.id === id)!; Object.assign(bot, patch); return bot; },
  };
}

describe("setReportsTo", () => {
  const ANA = personKeyOf("ana"), DIEGO = personKeyOf("diego"), MIA = personKeyOf("mia");

  it("shows a bot made for named people alone to its new owner, and keeps it for who had it", () => {
    const store = storeOf([{ id: "payroll", createdBy: ANA, visibility: { people: [ANA, MIA] } }, { id: "hidden", visibility: "admins" }, { id: "open", createdBy: ANA }]);
    expect(setReportsTo(store, ["payroll", "hidden", "open"], DIEGO).ok).toBe(true);
    const levels = (id: string) => [ANA, DIEGO, MIA].map((person) => memberLevel(store.bot(id)!, { person }));
    expect(levels("payroll")).toEqual(["edit", "edit", "chat"]);
    expect(levels("hidden")).toEqual(["none", "edit", "none"]);
    expect([store.bot("open")!.access, store.bot("open")!.visibility, ...levels("open")]).toEqual([undefined, undefined, "chat", "edit", "chat"]);
  });
});

describe("forgetMember", () => {
  it("takes a member who left off every bot's sharing and Looked after by, and their bots fall to the Admins", () => {
    const store = storeOf([
      { id: "ledger", reportsTo: BOB, createdBy: "olive@acme.test", access: { everyone: "none", people: { [BOB]: "chat", "ben@acme.test": "chat" } }, visibility: { people: [BOB, "ben@acme.test"] } },
      { id: "made", createdBy: BOB },
      { id: "listed", visibility: { people: [BOB, "@acme.test"] } },
      { id: "scout", createdBy: "olive@acme.test", reportsTo: "ada@acme.test" },
      { id: "dmzbot", defaultBot: { person: BOB }, reportsTo: BOB },
    ]);
    const shared: Array<[string, BotAccess]> = [];
    const handedBack = forgetMember(store, "Bob@Acme.test", (bot, access) => { shared.push([bot.id, access]); store.patchBot(bot.id, { access }); });
    expect(handedBack.map((bot) => bot.id)).toEqual(["ledger", "made"]);
    expect(store.bot("ledger")).toMatchObject({ reportsTo: undefined, createdBy: undefined });
    expect(store.bot("made")?.createdBy).toBeUndefined();
    expect(store.bot("scout")).toMatchObject({ reportsTo: "ada@acme.test", createdBy: "olive@acme.test" });
    expect(store.bot("dmzbot")?.reportsTo).toBe(BOB);
    expect(shared).toEqual([
      ["ledger", { everyone: "none", people: { "ben@acme.test": "chat" } }],
      ["listed", { everyone: "none", people: { "@acme.test": "chat" } }],
    ]);
  });

  it("uncrowns a Chief that would be a second one in its department once nobody owns it", () => {
    const store = storeOf([
      { id: "dept-chief", section: "Sales", chiefOfStaff: true },
      { id: "bobs-chief", section: "Sales", chiefOfStaff: true, reportsTo: BOB },
    ]);
    forgetMember(store, BOB, () => {});
    expect(store.bot("bobs-chief")).toMatchObject({ chiefOfStaff: false, reportsTo: undefined });
    expect(store.bot("dept-chief")?.chiefOfStaff).toBe(true);
  });
});

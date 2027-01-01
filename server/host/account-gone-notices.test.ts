// G13: a bot limited to accounts of a company app that are all gone is said to its owner, once, until it has one again.
import { describe, expect, it } from "vitest";

import type { BotRecord } from "../store.ts";
import { createAccountGoneNotices, type AccountGoneDeps } from "./account-gone-notices.ts";

const bot = (over: Partial<BotRecord> = {}) => ({ id: "b1", name: "Dex", createdBy: "ana", connectorScopes: { apps: { gmail: "write" }, accounts: { gmail: ["ca_1"] } }, ...over }) as BotRecord;
const have = (...ids: string[]) => ({ gmail: { accounts: ids.map((id) => ({ id })) } });

function setup(over: Partial<AccountGoneDeps> = {}) {
  const bots = [bot()], told: { to: string; about: string; title: string; text: string }[] = [], open = new Map<string, Set<string>>();
  const deps: AccountGoneDeps = {
    bots: () => bots, ownerOf: (one) => one.createdBy ?? null, responsiblesOf: () => ["rita"], managers: () => ["adm"], may: () => true, personApps: () => [], language: () => "en",
    inbox: () => ({
      ongoing: (prefix) => [...open].filter(([about]) => about.startsWith(prefix)).flatMap(([about, who]) => [...who].map((person) => ({ about, person }))),
      tellOnce: (to, about, delivery) => { open.set(about, new Set([...open.get(about) ?? [], to])); told.push({ to, about, title: delivery.title, text: delivery.text }); return {} as never; },
      over: (about, person) => { open.get(about)?.delete(person!); if (!open.get(about)?.size) open.delete(about); },
    }),
    ...over,
  };
  return { notices: createAccountGoneNotices(deps), bots, told, open };
}

describe("an account the bot is limited to that is gone", () => {
  it("is told once to the owner, with the app and the bot and no account in it", () => {
    const { notices, told } = setup();
    notices.read(have("ca_1"));
    expect(told).toEqual([]);
    notices.read(have("ca_2"));
    notices.read(have("ca_2"));
    expect(told).toEqual([{ to: "ana", about: "account-gone:b1:gmail", title: "Dex can't use Gmail", text: "The Gmail account Dex was limited to is gone or was signed in again. In Dex's apps, pick the account it may use." }]);
  });

  it("is told when the app has no account left at all", () => {
    const { notices, told } = setup();
    notices.read({});
    expect(told).toHaveLength(1);
  });

  it("is over once the bot is given another account, or the account is back", () => {
    const first = setup();
    first.notices.read(have("ca_2"));
    first.bots[0] = bot({ connectorScopes: { apps: { gmail: "write" }, accounts: { gmail: ["ca_2"] } } });
    first.notices.changed();
    expect([...first.open.keys()]).toEqual([]);
    const back = setup();
    back.notices.read(have());
    back.notices.read(have("ca_1"));
    expect([...back.open.keys()]).toEqual([]);
  });

  it("is over when the limit, the app or the bot goes", () => {
    for (const next of [bot({ connectorScopes: { apps: { gmail: "write" } } }), bot({ connectorScopes: { apps: {}, accounts: { gmail: ["ca_1"] } } }), null]) {
      const { notices, bots, open } = setup();
      notices.read(have("ca_2"));
      if (next) bots[0] = next; else bots.length = 0;
      notices.changed();
      expect([...open.keys()]).toEqual([]);
    }
  });

  it("says nothing while one of several accounts is left, of a limit nobody picked for, or of each person's own app", () => {
    const several = setup();
    several.bots[0] = bot({ connectorScopes: { apps: { gmail: "write" }, accounts: { gmail: ["ca_1", "ca_2"] } } });
    several.notices.read(have("ca_2"));
    const none = setup();
    none.bots[0] = bot({ connectorScopes: { apps: { gmail: "write" }, accounts: { gmail: [] } } });
    none.notices.read(have("ca_2"));
    const own = setup({ personApps: () => ["gmail"] });
    own.notices.read(have("ca_2"));
    expect([...several.told, ...none.told, ...own.told]).toEqual([]);
  });

  it("says nothing from a change of a bot before the accounts were ever read, so a restart tells nothing again", () => {
    const { notices, told, open } = setup();
    open.set("account-gone:b1:gmail", new Set(["ana"]));
    notices.changed();
    expect([told.length, open.size]).toEqual([0, 1]);
    notices.read(have("ca_2"));
    expect(told).toEqual([]);
  });

  it("is taken from who may no longer change the bot's apps, and told to who answers for it now", () => {
    const lost = new Set<string>(), { notices, told, open } = setup({ may: (person) => !lost.has(person) });
    notices.read(have("ca_2"));
    lost.add("ana");
    notices.read(have("ca_2"));
    notices.read(have("ca_2"));
    expect([told.map((one) => one.to), [...open.get("account-gone:b1:gmail")!]]).toEqual([["ana", "rita"], ["rita"]]);
  });

  it("is taken only from the one of several who lost the way", () => {
    const { notices, open } = setup({ may: (person) => person !== "ana" });
    open.set("account-gone:b1:gmail", new Set(["ana", "rita"]));
    notices.read(have("ca_2"));
    expect([...open.get("account-gone:b1:gmail")!]).toEqual(["rita"]);
  });

  it("goes only to who may change the bot's apps: its owner, else who answers for it", () => {
    const owner = setup({ may: (person) => person !== "ana" });
    owner.notices.read(have("ca_2"));
    expect(owner.told.map((one) => one.to)).toEqual(["rita"]);
    const nobody = setup({ may: () => false });
    nobody.notices.read(have("ca_2"));
    expect(nobody.told).toEqual([]);
    const ownerless = setup({ may: (person) => person === "adm" });
    ownerless.bots[0] = bot({ createdBy: undefined });
    ownerless.notices.read(have("ca_2"));
    expect(ownerless.told.map((one) => one.to)).toEqual(["adm"]);
    // A person's own DmzBot is nobody else's to hear of.
    const personal = setup({ may: (person) => person !== "ana", ownerOf: () => "ana" });
    personal.bots[0] = bot({ defaultBot: { person: "ana" } } as Partial<BotRecord>);
    personal.notices.read(have("ca_2"));
    expect(personal.told).toEqual([]);
  });
});

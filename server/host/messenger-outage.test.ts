import "../server-line-packs.ts";
import { afterEach, describe, expect, it } from "vitest";

import type { Outage } from "../messengers/supervisor.ts";
import { personKeyOf } from "../person-key.ts";
import { BEN, CLEO, teamInbox } from "../testing/team-inbox-fixture.ts";
import { createMessengerOutage } from "./messenger-outage.ts";

const ends: (() => void)[] = [];
afterEach(() => { for (const end of ends.splice(0)) end(); });

function fixture() {
  const f = teamInbox({ server: true });
  ends.push(f.close);
  const names: Record<string, string> = { one: "Sales", two: "Support" }, people: Record<string, string[]> = { one: [BEN.email], two: [BEN.email, CLEO.email] };
  const outage = createMessengerOutage({
    inbox: () => f.team.inbox, language: (person) => (person === personKeyOf(CLEO.email) ? "pt-br" : "en"),
    channels: { channel: (id) => (names[id] ? { name: names[id] } : null), toTell: (id) => people[id] ?? [] },
  });
  const told = (who: { email: string }) => (f.team.inbox.view(personKeyOf(who.email))?.rows ?? []).map(({ tab, text }) => ({ tab, text })).reverse();
  return { ...f, outage, told, names };
}

describe("the notice that a channel is out", () => {
  it("reaches who has to look, once, by the name of the channel and in their own language", () => {
    const f = fixture();
    f.outage.out("two", "down");
    f.outage.out("two", "down");
    expect(f.told(BEN)).toEqual([{ tab: "info", text: expect.stringMatching(/Support.*ten minutes/) }]);
    expect(f.told(CLEO)).toEqual([{ tab: "info", text: expect.stringMatching(/Support.*dez minutos/) }]);
    expect(f.notified.map(({ kind, title }) => ({ kind, title }))).toEqual([{ kind: "incident", title: "Channel Support is out" }, { kind: "incident", title: "O canal Support está fora" }]);
  });

  it("says what each refusal asks of them, in place of the notice that it was out", () => {
    const f = fixture(), whys: Outage[] = ["down", "banned", "signed-out", "credentials", "in-use", "limited", "unpaid"];
    for (const why of whys) f.outage.out("one", why);
    const told = f.told(BEN);
    expect(told.map(({ tab }) => tab)).toEqual(["done", "done", "done", "done", "done", "done", "info"]);
    expect(new Set(told.map(({ text }) => text)).size).toBe(7);
    expect(f.notified.at(-1)!.title, "it still answers").toBe("Channel Sales is limited");
    expect(told.at(-2)!.text).toMatch(/still answered/);
    expect(told.at(-1)!.text, "nothing gets there until it is paid").toMatch(/payment/);
  });

  it("carries the channel wherever connecting it again is what the notice asks", () => {
    const f = fixture(), whys: Outage[] = ["down", "banned", "signed-out", "credentials", "in-use", "limited", "unpaid"];
    for (const why of whys) f.outage.out("one", why);
    const rows = f.team.inbox.view(personKeyOf(BEN.email))!.rows.toReversed();
    expect(rows.map(({ channel }) => channel)).toEqual(["one", "one", "one", "one", "one", undefined, undefined]);
  });

  it("ends by itself when the channel is back, and only that channel's", () => {
    const f = fixture();
    f.outage.out("one", "banned");
    f.outage.out("two", "down");
    delete f.names.one;
    f.outage.over("one");
    expect(f.told(BEN).map(({ tab }) => tab)).toEqual(["done", "info"]);
  });

  it("says nothing of a channel that is gone", () => {
    const f = fixture();
    f.outage.out("nothing", "down");
    expect(f.notified).toEqual([]);
  });
});

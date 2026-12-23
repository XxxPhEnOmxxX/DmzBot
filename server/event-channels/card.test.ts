import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import { approvalTexts, CARD_KEYS, type CardNames, type ChannelCard, channelCard } from "./card.ts";
import { approvalCases, type ChannelRevision } from "./diff.ts";
import { applyEdits } from "./edits.ts";
import type { RequestedChange } from "./request-rows.ts";

const load = (name: string): FlowDocument => JSON.parse(readFileSync(new URL(`../testing/fixtures/event-flows/format-1/${name}.json`, import.meta.url), "utf8")) as FlowDocument;
const names: CardNames = { who: (one) => (one ? ("team" in one ? `team ${one.team}` : one.bots.join(", ")) : "nobody"), openToAll: (one) => one !== undefined && "bots" in one && one.bots.includes("open") };
const channel = { flow: load("contact-form"), slots: { sales: { bots: ["ana-bot"] }, press: { bots: ["open"] } } as ChannelRevision["slots"], log: true };
const keys = ({ title, says, asks }: ChannelCard) => [title, ...says, ...asks].map(({ key }) => key);

function changed(...edits: unknown[]): ChannelCard {
  const edited = applyEdits(channel, edits);
  if (!edited.ok) throw new Error(JSON.stringify(edited.problems));
  const { flow, slots, log } = edited, asks: RequestedChange = { change: { flow, slots, log } };
  return channelCard({ asks, lines: approvalCases({ ...channel, connected: true }, { to: { flow, slots, log, connected: true } }) }, channel, names);
}

describe("the card of a channel", () => {
  it("says who is woken, by what, with which fields, who reads it and the limits", () => {
    const card = channelCard({ asks: { turnOn: "on" }, lines: [{ case: "connect" }, { case: "personal", node: "call", option: "fields", name: "words" }] }, channel, names);
    expect(card.title).toEqual({ key: "eventChannel.card.title.on", values: { name: "Contact form" } });
    expect(card.says).toEqual([
      { key: "eventChannel.card.address" },
      { key: "eventChannel.card.wakesBy", values: { who: "ana-bot", field: "topic", value: "sales" } },
      { key: "eventChannel.card.readers", values: { who: "ana-bot" } },
      { key: "eventChannel.card.wakesBy", values: { who: "open", field: "topic", value: "press" } },
      { key: "eventChannel.card.readersAll", values: { who: "open" } },
      { key: "eventChannel.card.tells", values: { fields: "topic, words" } },
      { key: "eventChannel.card.limits", values: { perMinute: 5, perDay: 500 } },
    ]);
    expect(card.asks).toContainEqual({ key: "eventChannel.card.case.personal", values: { name: "words" } });
  });

  it("says that watching and collecting wake nobody", () => {
    expect(keys(channelCard({ asks: { turnOn: "watch" }, lines: [] }, channel, names))).toContain("eventChannel.card.watches");
    expect(keys(channelCard({ asks: { turnOn: "collect" }, lines: [{ case: "connect" }] }, channel, names))).toEqual(["eventChannel.card.title.collect", "eventChannel.card.address", "eventChannel.card.collects"]);
  });

  it("says what changes, from what to what", () => {
    expect(changed({ slot: "sales", to: { team: "north" } }).asks).toEqual([{ key: "eventChannel.card.case.destination.slot", values: { slot: "sales", before: "ana-bot", after: "team north" } }]);
    expect(changed({ set: "call", options: { perMinute: 9 } }).asks).toEqual([{ key: "eventChannel.card.case.changed", values: { node: "call", name: "", before: 5, after: 9 }, labels: { option: "eventChannel.nodes.wake.option.perMinute" } }]);
    expect(changed({ channel: { perDay: 900, log: false } }).asks).toEqual([{ key: "eventChannel.card.case.perDay", values: { before: 500, after: 900 } }, { key: "eventChannel.card.case.log" }]);
  });

  it("has every phrase in both languages, with the same values", () => {
    const [en, pt] = ["en", "pt-br"].map((name) => JSON.parse(readFileSync(new URL(`../../src/locales/${name}.json`, import.meta.url), "utf8")) as Record<string, string>);
    const holes = (phrase: string) => [...phrase.matchAll(/\{(\w+)\}/g)].map(([, name]) => name).sort();
    for (const key of CARD_KEYS) { expect(en![key], key).toBeTruthy(); expect(holes(pt![key]!), key).toEqual(holes(en![key]!)); }
    expect(approvalTexts([{ case: "loosen", node: "gone" }], channel, channel, names)[0]!.key).toBe("eventChannel.card.case.loosen");
  });
});

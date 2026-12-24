import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import type { ChannelLack } from "../../shared/event-channel-view.ts";
import { approvalTexts, type CardNames, type ChannelCard, channelCard } from "./card.ts";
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
  it("says how many notices a day each subject may take, also when the flow leaves it out", () => {
    const flow = load("work-orders"), more = { ...flow, nodes: flow.nodes.map((node) => (node.type === "subject" ? { ...node, perDay: 400 } : node)) };
    const limits = (of: FlowDocument) => channelCard({ asks: { turnOn: "on" }, lines: [] }, { ...channel, flow: of }, names).says.filter(({ key }) => key === "eventChannel.card.limitsSubject");
    expect(limits(flow)).toEqual([{ key: "eventChannel.card.limitsSubject", values: { perDay: 50 } }]);
    expect(limits(more)).toEqual([{ key: "eventChannel.card.limitsSubject", values: { perDay: 400 } }]);
    expect(limits(load("contact-form"))).toEqual([]);
  });

  it("says how many subjects may wait for a bot, and when its author hears of it, only where several bots share a slot", () => {
    const line = (slots: ChannelRevision["slots"], more: object = {}) => {
      const flow = load("contact-form"), nodes = flow.nodes.map((node) => (node.type === "wake" ? { ...node, ...more } : node));
      return channelCard({ asks: { turnOn: "on" }, lines: [] }, { ...channel, flow: { ...flow, nodes }, slots }, names).says.filter(({ key }) => key === "eventChannel.card.group").map(({ values }) => values);
    };
    expect(line(channel.slots)).toEqual([]);
    expect(line({ ...channel.slots, sales: { bots: ["a", "b"] } })).toEqual([{ maxWaiting: 100, minutes: 10 }]);
    expect(line({ sales: { team: "t" }, press: { team: "t" } }, { maxWaiting: 900, tellAfterMinutes: 60 })).toEqual([{ maxWaiting: 900, minutes: 60 }]);
  });

  it("says only who is woken now, and who comes in later without another yes", () => {
    const slots = { sales: { bots: ["ana", "off", "far"] }, press: { team: "t" } }, out = [{ code: "bot-off", slot: "sales", bot: "off" }, { code: "need-missing", slot: "sales", bot: "off", need: "x" }, { code: "bot-off", slot: "sales", bot: "far" }, { code: "bot-off", slot: "press", bot: "late" }] as const;
    const says = (leftOut: readonly ChannelLack[]) => channelCard({ asks: { turnOn: "on" }, lines: [] }, { ...channel, slots }, names, { leftOut }).says.filter(({ key }) => /wakes|later|readers/.test(key)).map(({ key, values }) => [key.replace("eventChannel.card.", ""), values!.who]);
    const all = names.who(slots.sales), team = names.who(slots.press);
    expect(says(out)).toEqual([["wakesBy", names.who({ bots: ["ana"] })], ["later", names.who({ bots: ["off", "far"] })], ["readers", all], ["wakesBy", team], ["later", names.who({ bots: ["late"] })], ["readers", team]]);
    expect(says([])).toEqual([["wakesBy", all], ["readers", all], ["wakesBy", team], ["readers", team]]);
  });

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

  it("says what a poll calls, as whom, and what its script uses", () => {
    const says = (call: Record<string, unknown>) => {
      const flow = load("poll-orders");
      (flow.nodes[0]!.poll as { call: unknown }).call = call;
      return channelCard({ asks: { turnOn: "on" }, lines: [] }, { flow, slots: { planner: { bots: ["a"] }, reader: { bots: ["reader-bot"] } }, log: true }, names).says;
    };
    expect(says({ kind: "app", app: "orders", tool: "ORDERS_LIST" })).toContainEqual({ key: "eventChannel.card.calls.app", values: { who: "reader-bot", app: "orders", tool: "ORDERS_LIST" } });
    expect(says({ kind: "mcp", server: "orders", tool: "list_orders" })).toContainEqual({ key: "eventChannel.card.calls.mcp", values: { who: "reader-bot", server: "orders", tool: "list_orders" } });
    expect(says({ kind: "http", url: "https://api.example.com/orders?limit=5" })).toContainEqual({ key: "eventChannel.card.calls.http", values: { address: "https://api.example.com" } });
    expect(says({ kind: "script", code: "await tools.shell('date'); return fetch('https://example.com');" })).toContainEqual({ key: "eventChannel.card.calls.script", values: { who: "reader-bot", uses: "fetch, shell" } });
  });

  it("says how many other channels a script waits for, and nothing of it for an address", () => {
    const says = (call: Record<string, unknown>) => {
      const flow = load("poll-orders");
      (flow.nodes[0]!.poll as { call: unknown }).call = call;
      return channelCard({ asks: { turnOn: "on" }, lines: [] }, { flow, slots: channel.slots, log: true }, names, { sharing: () => 12 }).says;
    };
    expect(says({ kind: "script", code: "return [];" })).toContainEqual({ key: "eventChannel.card.takesTurns", values: { count: 12 } });
    expect(says({ kind: "http", url: "https://api.example.com/orders" }).map(({ key }) => key)).not.toContain("eventChannel.card.takesTurns");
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

  it("says from what to what the limit of each subject goes when another step takes the place of the old one", () => {
    const flow = load("work-orders"), step = flow.nodes.find(({ id }) => id === "order")!;
    const before = { ...channel, flow: { ...flow, nodes: flow.nodes.map((node) => (node === step ? { ...step, perDay: 5 } : node)) } };
    const after = { ...channel, flow: { ...flow, nodes: flow.nodes.map((node) => (node === step ? { ...step, id: "order-2" } : node)), links: flow.links.map(([from, to]) => [from === "order" ? "order-2" : from, to === "order" ? "order-2" : to] as [string, string]) } };
    expect(approvalTexts([{ case: "loosen", node: "order-2", option: "perDay" }], before, after, names)).toEqual([
      { key: "eventChannel.card.case.changed", values: { node: "order-2", name: "", before: 5, after: 50 }, labels: { option: "eventChannel.nodes.subject.option.perDay" } },
    ]);
  });

  it("says what it can of a step that is gone", () => {
    expect(approvalTexts([{ case: "loosen", node: "gone" }], channel, channel, names)[0]!.key).toBe("eventChannel.card.case.loosen");
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import type { ChannelLack } from "../../shared/event-channel-view.ts";
import { approvalTexts, type CardNames, type ChannelCard, channelCard } from "./card.ts";
import { approvalCases, type ChannelRevision } from "./diff.ts";
import { applyEdits } from "./edits.ts";
import type { RequestedChange } from "./request-rows.ts";

const load = (name: string): FlowDocument => JSON.parse(readFileSync(new URL(`../testing/fixtures/event-flows/format-1/${name}.json`, import.meta.url), "utf8")) as FlowDocument;
const names: CardNames = { who: (one) => (one ? ("team" in one ? `team ${one.team}` : "bots" in one ? one.bots.join(", ") : `group ${one.unit}`) : "nobody"), openToAll: (one) => one !== undefined && "bots" in one && one.bots.includes("open") };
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
    expect(changed({ set: "call", options: { perMinute: 9 } }).asks).toEqual([{ key: "eventChannel.card.case.changed", values: { before: 5, after: 9 }, labels: { node: "eventChannel.nodes.wake", option: "eventChannel.nodes.wake.option.perMinute" } }]);
    expect(changed({ channel: { perDay: 900, log: false } }).asks).toEqual([{ key: "eventChannel.card.case.perDay", values: { before: 500, after: 900 } }, { key: "eventChannel.card.case.log" }]);
  });

  it("shows no empty before and after: a list says what changes in it, and the rest that it changes", () => {
    const flow = load("work-orders"), of = (options: object) => ({ ...channel, flow: { ...flow, nodes: flow.nodes.map((node) => (node.id === "call" ? { ...node, ...options } : node)) } }), wake = "eventChannel.nodes.wake";
    const line = (option: string, name?: string) => approvalTexts([{ case: "loosen", node: "call", option, ...(name ? { name } : {}) }], of({}), of({ by: "status" }), names)[0]!;
    expect(line("fields", "note")).toEqual({ key: "eventChannel.card.case.changed.name", values: { name: "note" }, labels: { node: wake, option: `${wake}.option.fields` } });
    expect(line("fields")).toMatchObject({ key: "eventChannel.card.case.changed.only", labels: { node: wake, option: `${wake}.option.fields` } });
    expect(line("by")).toMatchObject({ key: "eventChannel.card.case.changed", values: { before: "region", after: "status" } });
    expect(approvalTexts([{ case: "destination", node: "call", option: "by" }], of({ by: undefined }), of({}), names)[0]!.values).toEqual({ before: "–", after: "region" });
  });

  describe("names a destination as the screen does, never by its slot", () => {
    const flow = load("work-orders"), wake = "eventChannel.nodes.wake";
    /** The same channel with one destination, of no value. */
    const one = (options: object = {}) => ({ ...channel, slots: { bot: { bots: ["ana-bot"] } } as ChannelRevision["slots"], flow: { ...flow, nodes: flow.nodes.map((node) => (node.type === "wake" ? { ...node, by: undefined, to: [{ slot: "bot" }], ...options } : node)) } });

    it("by its step, or by the name a person gave it", () => {
      const swap = [{ case: "destination" as const, name: "bot" }], after = (from: ReturnType<typeof one>) => ({ ...from, slots: { bot: { bots: ["b"] } } });
      expect(approvalTexts(swap, one(), after(one()), names)).toEqual([{ key: "eventChannel.card.case.destination.slot", values: { before: "ana-bot", after: "b" }, labels: { slot: wake } }]);
      expect(approvalTexts(swap, one(), after(one({ name: "Call the team" })), names)).toEqual([{ key: "eventChannel.card.case.destination.slot", values: { slot: "Call the team", before: "ana-bot", after: "b" } }]);
    });

    it("by its value, when it has one, also once the step no longer names it", () => {
      const full = { ...channel, flow, slots: { "north-team": { bots: ["ana-bot"] } } as ChannelRevision["slots"] }, line = [{ case: "destination" as const, name: "north-team" }];
      expect(approvalTexts(line, full, { ...full, slots: {} }, names)[0]!.values).toMatchObject({ slot: "north" });
      expect(approvalTexts(line, full, { ...one(), slots: {} }, names)[0]!.values).toMatchObject({ slot: "north" });
    });

    it("by who is in it, when the step wakes another one", () => {
      const before = one(), after = { ...one({ to: [{ slot: "other" }] }), slots: { other: { bots: ["b"] } } };
      expect(approvalTexts([{ case: "destination", node: "call", option: "to", name: "other" }], before, after, names)).toEqual([
        { key: "eventChannel.card.case.changed.name", values: { name: "b" }, labels: { node: wake, option: `${wake}.option.to` } },
      ]);
      expect(approvalTexts([{ case: "destination", node: "call", option: "to", name: "north" }], before, { ...channel, flow }, names)[0]!.values).toMatchObject({ name: "north" });
    });

    it("and the step of any other line too", () => {
      expect(approvalTexts([{ case: "destination", node: "call" }], one(), one(), names)).toEqual([{ key: "eventChannel.card.case.destination", labels: { node: wake } }]);
      expect(approvalTexts([{ case: "loosen", node: "call" }], one(), one({ name: "Call the team" }), names)).toEqual([{ key: "eventChannel.card.case.loosen", values: { node: "Call the team" } }]);
    });
  });

  it("says a way out by the rules it has now, or by those it had", () => {
    const flow = load("work-orders"), now = { ...channel, flow }, gone = { ...channel, flow: { ...flow, nodes: flow.nodes.map((node) => (node.id === "rules" ? { ...node, name: "Triage", cases: [] } : node)) } };
    const rules = { way: [{ field: "status", is: "eventChannel.operators.in", value: "closed, canceled" }] };
    for (const which of ["loosen", "destination"] as const) {
      expect(approvalTexts([{ case: which, node: "rules", name: "done" }], now, now, names)).toEqual([{ key: `eventChannel.card.case.${which}.way`, labels: { node: "eventChannel.nodes.decide" }, rules }]);
      expect(approvalTexts([{ case: which, node: "rules", name: "done" }], now, gone, names)).toEqual([{ key: `eventChannel.card.case.${which}.way`, values: { node: "Triage" }, rules }]);
    }
    const option = "eventChannel.nodes.decide.option.cases";
    expect(approvalTexts([{ case: "loosen", node: "rules", option: "cases", name: "done" }], now, gone, names)).toEqual([{ key: "eventChannel.card.case.changed.name", values: { node: "Triage" }, labels: { option }, rules: { name: rules.way } }]);
    expect(approvalTexts([{ case: "loosen", node: "rules", option: "cases", name: "nowhere" }], now, now, names)).toEqual([{ key: "eventChannel.card.case.changed.only", labels: { node: "eventChannel.nodes.decide", option } }]);
    // A name nobody can say in words is left out of the phrase.
    expect(approvalTexts([{ case: "loosen", node: "rules", name: "nowhere" }], now, now, names)).toEqual([{ key: "eventChannel.card.case.loosen", labels: { node: "eventChannel.nodes.decide" } }]);
  });

  it("says from what to what the limit of each subject goes when another step takes the place of the old one", () => {
    const flow = load("work-orders"), step = flow.nodes.find(({ id }) => id === "order")!;
    const before = { ...channel, flow: { ...flow, nodes: flow.nodes.map((node) => (node === step ? { ...step, perDay: 5 } : node)) } };
    const after = { ...channel, flow: { ...flow, nodes: flow.nodes.map((node) => (node === step ? { ...step, id: "order-2" } : node)), links: flow.links.map(([from, to]) => [from === "order" ? "order-2" : from, to === "order" ? "order-2" : to] as [string, string]) } };
    expect(approvalTexts([{ case: "loosen", node: "order-2", option: "perDay" }], before, after, names)).toEqual([
      { key: "eventChannel.card.case.changed", values: { before: 5, after: 50 }, labels: { node: "eventChannel.nodes.subject", option: "eventChannel.nodes.subject.option.perDay" } },
    ]);
  });

  describe("with events from inside", () => {
    type Node = FlowDocument["nodes"][number] & Record<string, any>;
    const teams = { "north-team": { bots: ["ana-bot"] }, "south-team": { bots: ["ana-bot", "bia-bot"] } } as ChannelRevision["slots"];
    const inside = (edit: (node: (id: string) => Node) => void = () => {}) => {
      const flow = load("work-orders"), node = (id: string) => flow.nodes.find((one) => one.id === id) as Node;
      Object.assign(node("in"), { internal: { hand_over: { kind: "bot" }, finished: { kind: "bot" }, broke: { kind: "failed" }, quiet: { kind: "unanswered", afterMinutes: 60 } } });
      node("in").fields.region.path.hand_over = "region";
      node("in").fields.note.path.hand_over = "summary";
      edit(node);
      return { flow, slots: teams, log: true };
    };
    const turnedOn = (of: typeof channel, lines = approvalCases({ ...of, connected: false }, { to: { ...of, connected: true } })) => channelCard({ asks: { turnOn: "on" }, lines }, of, names);
    const ofInside = ({ says }: ChannelCard) => says.filter(({ key }) => /[iI]nside/.test(key));
    const RETURNS = { key: "eventChannel.card.inside", values: { types: "hand_over, finished", who: "ana-bot, bia-bot" } }, WITHDRAWN = { key: "eventChannel.card.insideQuestion", values: { minutes: 60 } };

    it("says what the bot may return and whom that wakes, when a question is withdrawn, and the limit", () => {
      const card = turnedOn(inside());
      expect(ofInside(card)).toEqual([RETURNS, WITHDRAWN, { key: "eventChannel.card.limitsInside", values: { perDay: 10 } }]);
      expect(card.asks).toContainEqual({ key: "eventChannel.card.case.personal", values: { name: "note" } });
      expect(ofInside(turnedOn(inside((node) => { node("order").internalPerDay = 3; }))).at(-1)!.values).toEqual({ perDay: 3 });
    });

    it("says only what there is", () => {
      expect(ofInside(turnedOn({ ...channel, flow: load("work-orders"), slots: teams }))).toEqual([]);
      const failed = inside((node) => { node("in").internal = { broke: { kind: "failed" } }; delete node("in").fields.region.path.hand_over; delete node("in").fields.note.path.hand_over; });
      expect(ofInside(turnedOn(failed)).map(({ key }) => key)).toEqual(["eventChannel.card.limitsInside"]);
    });

    it("says it of the channel as it will be, when it changes", () => {
      const change = (before: typeof channel, after: typeof channel) => channelCard({ asks: { change: after }, lines: approvalCases({ ...before, connected: true }, { to: { ...after, connected: true } }) }, before, names);
      const plain = { ...channel, flow: load("work-orders"), slots: teams }, option = "eventChannel.nodes.source.option.internal", node = "eventChannel.nodes.source";
      const added = change(plain, inside());
      expect(added.says).toEqual([RETURNS, WITHDRAWN]);
      for (const name of ["hand_over", "finished", "quiet"]) expect(added.asks).toContainEqual({ key: "eventChannel.card.case.changed.name", values: { name }, labels: { node, option } });
      expect(added.asks).toContainEqual({ key: "eventChannel.card.case.personal", values: { name: "note" } });
      expect(change(inside(), plain).says).toEqual([]);
      const sooner = change(inside(), inside((one) => { one("in").internal.quiet.afterMinutes = 30; }));
      expect([sooner.says[1], sooner.asks]).toEqual([{ ...WITHDRAWN, values: { minutes: 30 } }, [{ key: "eventChannel.card.case.changed.name", values: { name: "quiet" }, labels: { node, option } }]]);
    });

    it("says from what to what the limit goes, also when the flow left it out", () => {
      const line = [{ case: "loosen" as const, node: "order", option: "internalPerDay" }], more = inside((node) => { node("order").internalPerDay = 20; });
      expect(approvalTexts(line, inside(), more, names)[0]).toMatchObject({ key: "eventChannel.card.case.changed", values: { before: 10, after: 20 } });
      const other = { ...more, flow: { ...more.flow, nodes: more.flow.nodes.map((one) => (one.id === "order" ? { ...one, id: "order-2", internalPerDay: undefined } : one)) } };
      expect(approvalTexts([{ ...line[0]!, node: "order-2" }], inside((node) => { node("order").internalPerDay = 5; }), other, names)[0]).toMatchObject({ values: { before: 5, after: 10 } });
    });
  });

  it("says what it can of a step that is gone", () => {
    expect(approvalTexts([{ case: "loosen", node: "gone" }], channel, channel, names)[0]!.key).toBe("eventChannel.card.case.loosen");
  });
});

describe("deleting a channel's history", () => {
  it("says the data tables of its subjects go too, only while the server deletes them", () => {
    const said = () => approvalTexts([{ case: "delete", name: "history" }], channel, channel, names)[0]!.key;
    expect(said()).toBe("eventChannel.card.case.delete.history.tables");
    vi.stubEnv("DMZ_DATA_CLEANUP", "off");
    expect(said()).toBe("eventChannel.card.case.delete.history");
    vi.unstubAllEnvs();
  });
});

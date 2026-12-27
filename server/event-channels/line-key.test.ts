import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import { decide } from "./engine.ts";
import { optionProblems } from "./format.ts";
import { channelLists } from "./registry/index.ts";
import { openEventChannels } from "./store.ts";

const cleanups: Array<() => void> = [];
afterEach(() => { for (const clean of cleanups.splice(0).reverse()) clean(); });

describe("what a flow says of the lines of its subjects", () => {
  const wrong = (options: object) => optionProblems(channelLists, "nodes", "subject", { key: ["order"], ...options }).length > 0;

  it("takes a label of up to 40 letters, on one line", () => {
    expect([wrong({ label: "x".repeat(40) }), wrong({ label: "x".repeat(41) }), wrong({ label: " " }), wrong({ label: "a\nb" })]).toEqual([false, true, true, true]);
  });

  it("takes no field of the event as a label", () => {
    expect([wrong({ label: { field: "order" } }), wrong({ label: ["order"] })]).toEqual([true, true]);
  });

  it("knows no other value for the rest", () => {
    expect([wrong({ memory: "continuous", about: "contact", onBusy: "wait" }), wrong({ memory: "off" }), wrong({ about: "person" }), wrong({ onBusy: "drop" })]).toEqual([false, true, true, true]);
  });
});

describe("the key of a line", () => {
  function world(options: object) {
    const dir = mkdtempSync(join(tmpdir(), "dmz-line-key-")), channels = openEventChannels(dir);
    cleanups.push(() => { channels.close(); rmSync(dir, { recursive: true, force: true }); });
    const flow = JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument, node = flow.nodes.find(({ id }) => id === "order")!;
    Object.assign(node, options);
    const { id } = channels.create({ flow, slots: { "north-team": { bots: ["a"] } }, log: true, by: "p" });
    channels.newSecret(id, "secret");
    channels.setState(id, "on");
    channels.apply(id, (known) => decide(flow, { body: { event: "OrderChanged", eventId: "1", sentAt: "2026-12-22T12:00:00Z", order: { id: "mango", status: "new", assigneeId: null, region: "north", updatedAt: "2026-12-22T12:00:00Z" } }, header: () => undefined }, known));
    const [batch] = channels.due({ members: () => null, now: () => "free", paused: () => false }).ready.concat(channels.due().ready);
    return { channels, id, flow, node, subject: batch?.subject ?? null };
  }

  it("is the reference the channel made, with the words of the configuration and none of the event", () => {
    const { channels, id } = world({ label: "order", about: "group", memory: "continuous" }), ref = "r".repeat(43);
    expect(channels.lineKey(id, null)).toEqual({ origin: "item", source: id, ref: null });
    expect(channels.lineKey(id, ref)).toEqual({ origin: "group", source: id, ref, label: "order" });
  });

  it("follows the flow as it is now, also once the step the subject entered at has another name", () => {
    const { channels, id, flow, node } = world({ about: "contact" }), ref = "r".repeat(43);
    node.id = "renamed";
    for (const link of flow.links) for (const end of [0, 1]) if (link[end] === "order") link[end] = "renamed";
    channels.revise(id, 1, { flow, slots: { "north-team": { bots: ["a"] } }, log: true, by: "p" });
    expect(channels.lineKey(id, ref)).toMatchObject({ origin: "contact" });
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import { applyEdits } from "./edits.ts";

const before = { flow: JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument, slots: { "north-team": { bots: ["a"] } }, log: true };
const edited = (...edits: unknown[]) => { const result = applyEdits(before, edits); if (!result.ok) throw new Error(JSON.stringify(result.problems)); return result; };
const problems = (...edits: unknown[]) => { const result = applyEdits(before, edits); return result.ok ? [] : result.problems; };

describe("the edits of a channel", () => {
  it("takes no department: a slot is filled by bots or by a group (ADR 0033)", () => {
    expect(problems({ slot: "north-team", to: { team: "south" } }).length).toBeGreaterThan(0);
  });

  it("move a way out that is linked again", () => {
    const { flow } = edited({ link: ["rules.news", "mute"] });
    expect(flow.links.filter(([from]) => from === "rules.news")).toEqual([["rules.news", "mute"]]);
    expect(flow.links).toHaveLength(before.flow.links.length);
  });

  it("take a node's links with it", () => {
    const { flow } = edited({ remove: "gather" }, ...["opened", "news", "noted"].map((port) => ({ link: [`rules.${port}`, "call"] })));
    expect(flow.nodes.map(({ id }) => id)).not.toContain("gather");
    expect(flow.links.flat()).not.toContain("gather");
  });

  it("change the channel and its slots, and give a default back", () => {
    expect(edited({ channel: { name: "Orders", perDay: null, log: false } }, { slot: "north-team", to: null }, { slot: "south-team", to: { unit: "south" } }))
      .toMatchObject({ log: false, slots: { "south-team": { unit: "south" } }, flow: { name: "Orders" } });
    expect(edited({ channel: { perDay: null } }).flow).not.toHaveProperty("perDay");
    expect(edited({ slot: "north-team", to: null }).slots).toEqual({});
  });

  it("leave what was there as it was", () => {
    const copy = structuredClone(before);
    edited({ set: "call", options: { perMinute: 3 } }, { remove: "mute" }, { unlink: ["rules.done", "close"] }, { link: ["rules.done", "gather"] }, { remove: "close" });
    expect(before).toEqual(copy);
  });

  it("say what is wrong with each, by its place", () => {
    expect(problems({ move: "call" })).toMatchObject([{ message: expect.stringContaining("Edit 1") }]);
    expect(problems({ set: "call", options: { type: "state" } })).toMatchObject([{ node: "call" }]);
    expect(problems({ add: { id: "call", type: "state", set: "noted" } })).toMatchObject([{ node: "call" }]);
    expect(problems({ unlink: ["call", "in"] })).toMatchObject([{ node: "call" }]);
    expect(problems()).toHaveLength(1);
    expect(problems({ set: "call", options: { fields: ["nothing"] } })).toMatchObject([{ code: "unknown-field", node: "call" }]);
  });
});

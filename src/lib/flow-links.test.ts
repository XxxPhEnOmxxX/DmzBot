import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { channelCatalog } from "../../server/event-channels/catalog";
import { channelLists } from "../../server/event-channels/registry/index";
import { accepted } from "../../server/event-channels/testing/next-steps";
import { type FlowDocument, type FlowNode, waysOut } from "../../shared/event-channel";
import { addStep, handedOn, linkRefusal, newStepId, nextTypes, stepEntry } from "./flow-links";

const FLOWS = new URL("../../server/testing/fixtures/event-flows/format-1/", import.meta.url);
const flow = (name: string) => JSON.parse(readFileSync(new URL(name, FLOWS), "utf8")) as FlowDocument;
const catalog = channelCatalog();
const names = (one: FlowDocument, from: string) => nextTypes(catalog, one, from).map(({ name }) => name);

describe("what may follow a step", () => {
  it.each(readdirSync(FLOWS))("offers in %s just what the validator accepts", (name) => {
    const one = flow(name);
    const offered = one.nodes.flatMap((node) => {
      const way = waysOut(stepEntry(catalog, node)!.ways, node)?.[0];
      return names(one, way === undefined ? node.id : `${node.id}.${way}`).map((type) => `${node.id} > ${type}`);
    }).sort();
    expect(offered).toEqual(accepted(one, channelLists));
  });

  it("offers any but a first step after one that nothing leads to yet", () => {
    const one = flow("work-orders.json");
    one.nodes.push({ id: "loose", type: "decide", cases: [{ port: "a", when: [] }] } as FlowNode);
    expect(names(one, "loose.a")).toEqual(catalog.lists.nodes.filter(({ start }) => start === null).map(({ name }) => name));
  });

  it("knows what each step hands on", () => {
    expect([...handedOn(catalog, flow("work-orders.json")).get("gather")!]).toEqual(["gathered"]);
  });
});

describe("linking two steps that are there", () => {
  const orders = flow("work-orders.json"), form = flow("contact-form.json");
  it("takes one that fits, also when it moves a link", () => {
    expect(linkRefusal(catalog, orders, "rules.done", "gather")).toBeNull();
    expect(linkRefusal(catalog, orders, "rules.done", "close")).toBeNull();
  });
  it.each([
    ["ends", "close", "mute"], ["start", "rules.done", "in"], ["itself", "gather", "gather"], ["cycle", "rules.done", "order"], ["cannot-link", "gather", "close"],
  ])("says %s from %s to %s", (why, from, to) => {
    expect(linkRefusal(catalog, orders, from, to)).toBe(why);
  });
  it("says that a subject is missing", () => {
    form.nodes.push({ id: "gather", type: "wait", ms: 1000 });
    expect(linkRefusal(catalog, form, "in", "gather")).toBe("needs-subject");
  });
  it("looks past the step it links to", () => {
    const one = flow("contact-form.json");
    one.nodes.push({ id: "rules", type: "decide", cases: [{ port: "a", when: [] }] }, { id: "close", type: "state", set: "closed" });
    one.links = [["rules.a", "close"]];
    expect(linkRefusal(catalog, one, "in", "rules")).toBe("needs-subject");
  });
});

it("names a new step after its type, never as one that is there", () => {
  const one = flow("work-orders.json");
  expect(newStepId(one, "split")).toBe("split");
  one.nodes.push({ id: "split", type: "split" }, { id: "split-2", type: "split" });
  expect(newStepId(one, "split")).toBe("split-3");
});

describe("adding a step", () => {
  const one = flow("contact-form.json");
  it("goes between two that were linked, when what follows still fits", () => {
    expect(addStep(catalog, one, "in", "split")).toEqual([{ add: { id: "split", type: "split" } }, { link: ["in", "split"] }, { link: ["split", "call"] }]);
  });
  it("leaves the old one unlinked when it does not", () => {
    expect(addStep(catalog, flow("work-orders.json"), "rules.done", "wait")).toEqual([{ add: { id: "wait", type: "wait" } }, { link: ["rules.done", "wait"] }]);
  });
  it("begins a flow", () => {
    expect(addStep(catalog, { ...one, nodes: [], links: [] }, null, "source")).toEqual([{ add: { id: "source", type: "source" } }]);
  });
});

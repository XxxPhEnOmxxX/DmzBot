import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { Demand, DemandEventInput } from "../../shared/demands.ts";
import { openRuntimeStore, type RuntimeStore } from "../runtime/store.ts";
import { checkDemands } from "./invariants.ts";
import { openDemands, type DemandStore } from "./store.ts";

let runtime: RuntimeStore;
let store: DemandStore;
let first: Demand;
let second: Demand;
const event = (kind: DemandEventInput["kind"]): DemandEventInput => ({ kind, at: 1_000, by: { kind: "server" } });
const add = (title: string): Demand => store.insert({
  line: "line-1", owner: "clerk", unit: null, requester: { kind: "person", ref: "ana" }, origin: { kind: "person", source: "chat" },
  owes: "bot", person: null, title, need: "", label: "", status: "active", reason: null, urgent: false, dueAt: null,
  nextCheckAt: 5_000, asked: 0, askedAt: null, idleWakes: 0, quote: "", evidence: "",
}, event("opened"));

beforeEach(() => {
  runtime = openRuntimeStore(":memory:");
  store = openDemands(runtime);
  first = add("first");
  second = add("second");
});
afterEach(() => runtime.close());

describe("demand invariants", () => {
  it("finds nothing wrong in a sound store", () => {
    store.update(first.id, 1, { status: "waiting", owes: "outside" }, event("updated"));
    store.link(first.id, second.id, "depends", event("linked"));
    expect(checkDemands(store)).toEqual([]);
  });

  it("names an open demand nobody would check again", () => {
    runtime.db.prepare("UPDATE demands SET json = json_set(json, '$.nextCheckAt', NULL) WHERE id = ?").run(first.id);
    expect(checkDemands(store)).toEqual([expect.stringMatching(new RegExp(`${first.id}.*check date`))]);
  });

  it("names a change that left no history, and a history that disagrees with the demand", () => {
    runtime.db.prepare("UPDATE demands SET json = json_set(json, '$.version', 2) WHERE id = ?").run(first.id);
    runtime.db.prepare("UPDATE demand_events SET status = 'waiting' WHERE demand_id = ?").run(second.id);
    expect(checkDemands(store)).toEqual([expect.stringMatching(new RegExp(`${first.id}.*history`)),
      expect.stringMatching(new RegExp(`${second.id}.*waiting`))]);
  });

  it("names a cycle and a link to nothing", () => {
    store.link(first.id, second.id, "depends", event("linked"));
    runtime.db.prepare("INSERT INTO demand_links (from_id, to_id, kind) VALUES (?, ?, 'depends')").run(second.id, first.id);
    runtime.db.prepare("INSERT INTO demand_links (from_id, to_id, kind) VALUES (?, 'dgone22222', 'part')").run(first.id);
    const problems = checkDemands(store).join("\n");
    expect(problems).toMatch(/wait for each other in a cycle/);
    expect(problems).toMatch(/dgone22222/);
  });
});

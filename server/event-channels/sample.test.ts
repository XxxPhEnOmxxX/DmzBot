import { describe, expect, it } from "vitest";

import { joinSamples, MAX_SAMPLE_FIELDS, sampleOf } from "./sample.ts";

const field = (path: string, types: string[], more: object = {}) => ({ path, types, present: 1, of: 1, ...more });

describe("the sample of a body", () => {
  it("has names, types and presence, and no value", () => {
    const sample = sampleOf({ order: { id: 7, note: "palavra-sintetica", open: true, owner: null } }, ["X-Event"]);
    expect(sample).toEqual({ events: 1, hiddenNames: 0, leftOut: 0, fields: [
      field("@header.x-event", ["text"]), field("order", ["object"]), field("order.id", ["number"]), field("order.note", ["text"]), field("order.open", ["switch"]), field("order.owner", ["null"]),
    ] });
    expect(JSON.stringify(sample)).not.toMatch(/palavra|7/);
  });

  it("writes what is in a list from its item, as a flow that splits it does", () => {
    expect(sampleOf({ alerts: [{ name: "a", tags: ["x"] }, { name: 1 }] }).fields).toEqual([
      field("alerts", ["list"]), field("name", ["text", "number"], { in: ["alerts"], present: 2, of: 2 }), field("tags", ["list"], { in: ["alerts"], of: 2 }),
    ]);
    expect(sampleOf([{ id: 1 }]).fields).toEqual([field("@body", ["list"]), field("id", ["number"], { in: ["@body"] })]);
  });

  it("hides names that look like someone's data or that a flow could not write", () => {
    const sample = sampleOf({ "ana@example.com": 1, "+55 11 90000-0000": { id: 1 }, "5511900000000": 1, "11900000000": 1, "Ana Silva": 1, "a.b": 1, ok: 1, ["x".repeat(200)]: 1 });
    expect(sample.fields).toEqual([field("ok", ["number"])]);
    expect(sample.hiddenNames).toBe(7);
  });

  it("stops at a number of fields and says how many it left out, however deep the body", () => {
    const wide = sampleOf(Object.fromEntries(Array.from({ length: MAX_SAMPLE_FIELDS + 5 }, (_one, at) => [`f${at}`, at])));
    expect([wide.fields.length, wide.leftOut]).toEqual([MAX_SAMPLE_FIELDS, 5]);
    let deep: unknown = 1;
    for (let at = 0; at < 5_000; at++) deep = { a: deep };
    expect(sampleOf(deep).fields.length).toBeLessThanOrEqual(MAX_SAMPLE_FIELDS);
  });

  it("joins with another: what is not always there shows", () => {
    const joined = joinSamples(sampleOf({ id: 1, note: "a" }), sampleOf({ id: "x", list: [{ n: 1 }] }));
    expect(joined.events).toBe(2);
    expect(joined.fields).toEqual([
      field("id", ["number", "text"], { present: 2, of: 2 }), field("note", ["text"], { of: 2 }), field("list", ["list"], { of: 2 }), field("n", ["number"], { in: ["list"] }),
    ]);
  });
});

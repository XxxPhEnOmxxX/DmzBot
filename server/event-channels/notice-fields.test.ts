import { describe, expect, it } from "vitest";

import { noticeFields } from "./notice-fields.ts";
import type { NamedField } from "./registry/contract.ts";

const field = (kind: string, more: object = {}): NamedField => ({ kind, path: { "*": "x" }, ...more });
const value = (one: string | number | boolean) => ({ is: "value", value: one }) as const;

describe("the fields of a notice", () => {
  it("are the ones listed, in that order, null included", () => {
    expect(noticeFields(["b", "a"], { a: field("id"), b: field("id"), c: field("id") }, { a: value("1"), b: { is: "null" }, c: value("3") })).toEqual([{ name: "b", value: null }, { name: "a", value: "1" }]);
  });

  it("say what is left out and why, and skip what the event's type does not have", () => {
    expect(noticeFields(["a", "b", "c"], { a: field("id"), b: field("id"), c: field("id") }, { a: { is: "missing" }, b: { is: "mismatch" }, c: { is: "not-in-type" } }))
      .toEqual([{ name: "a", omitted: "missing" }, { name: "b", omitted: "unexpected-kind" }]);
  });

  it("take what the event did not bring from what the subject last had, and say so", () => {
    const fields = { a: field("id"), b: field("id"), c: field("id"), d: field("id"), e: field("text") }, last = { a: value("old"), b: value("2"), c: { is: "null" }, e: value("someone@example.com") } as const;
    expect(noticeFields(["a", "b", "c", "d", "e"], fields, { a: value("1"), b: { is: "not-in-type" } }, last))
      .toEqual([{ name: "a", value: "1" }, { name: "b", value: "2", kept: true }, { name: "c", value: null, kept: true }, { name: "e", omitted: "looks-personal" }]);
    expect(noticeFields(["a", "b"], fields, { a: { is: "null" }, b: { is: "missing" } }, last)).toEqual([{ name: "a", value: null }, { name: "b", omitted: "missing" }]);
  });

  it("leave out an e-mail or a phone nobody marked as personal", () => {
    const send = (raw: string | number, more: object = {}, kind = "id") => noticeFields(["a"], { a: field(kind, more) }, { a: value(raw) })[0];
    for (const raw of ["someone@example.com", "+55 (11) 90000-0000", "(11) 90000-0000", "5511900000000"]) {
      expect(send(raw, {}, "text"), raw).toEqual({ name: "a", omitted: "looks-personal" });
      expect(send(raw, { personal: true }, "text"), raw).toEqual({ name: "a", value: raw });
    }
    for (const raw of ["501", "2026-12-22T12:00:00.000Z", "1798070400", "a@b", "Ligue para o 501"]) expect(send(raw, {}, "text"), raw).toEqual({ name: "a", value: raw });
    expect(send(5511900000000, {}, "number")).toEqual({ name: "a", value: 5511900000000 });
  });
});

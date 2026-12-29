import { describe, expect, it } from "vitest";

import { serverLine } from "../server-lines.ts";
import { changedSince, factOf, sinceLine, touchedBy } from "./touched.ts";

const said = (key: string, name: string | null = "Contas") => { const { line, params } = sinceLine(key, () => name); return serverLine(undefined, line, params); };

describe("what a change touched", () => {
  it("is each fact once, as it is when it is asked", () => {
    const touches = () => ({ bot }: Record<string, unknown>) => [`bot:${String(bot)}.group`];
    expect(touchedBy([{ op: "move", bot: "a" }, { op: "move", bot: "a" }, { op: "move", bot: "b" }], touches, (key) => (key === "bot:a.group" ? { unit: "u" } : undefined)))
      .toEqual([{ key: "bot:a.group", after: { unit: "u" } }, { key: "bot:b.group", after: null }]);
  });

  it("is compared whole, whatever the order of its fields, and what is gone counts", () => {
    const touched = [{ key: "bot:a.group", after: { unit: "u", subgroups: false } }];
    expect(changedSince(touched, () => ({ subgroups: false, unit: "u" }))).toBeNull();
    expect(changedSince(touched, () => ({ unit: "u", subgroups: true }))).toBe("bot:a.group");
    expect(changedSince(touched, () => undefined)).toBe("bot:a.group");
  });

  it("reads the bot or the group out of a key, and nothing out of the others", () => {
    expect(factOf("unit:u1.person:p.1")).toEqual({ kind: "unit", id: "u1", fact: "person:p.1" });
    expect(factOf("bot:b.skill:a.b:c")).toEqual({ kind: "bot", id: "b", fact: "skill:a.b:c" });
    for (const key of ["resource:mcp:notas.v2", "channel:c1", "bot:b"]) expect(factOf(key)).toBeNull();
  });

  it("is said by its name, or as something they can't see", () => {
    expect(said("bot:b.group")).toBe('"Contas" changed groups since, so this can\'t be undone here.');
    expect(said("unit:u.coordinator")).toMatch(/^The coordinator of "Contas"/);
    expect(said("unit:u.person:p")).toMatch(/^The people of "Contas"/);
    expect(said("resource:mcp:notas")).toMatch(/^Who has "Contas"/);
    expect(said("unit:u.label")).toMatch(/^"Contas" changed since/);
    expect(said("bot:b.group", null)).toMatch(/^Something you can't see/);
    expect(said("channel:c1", null)).toMatch(/^This changed since/);
  });
});

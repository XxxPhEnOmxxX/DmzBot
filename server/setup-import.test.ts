import { describe, expect, it } from "vitest";

import { topLevelJsonMember, withoutJsonComments } from "./setup-import.ts";

describe("reading another tool's JSON", () => {
  it("reads one top-level JSON member without parsing the rest", () => {
    const text = `{"a": {"mcpServers": {"nested": 1}}, "b": "}\\"{", "mcpServers": {"x": {"command": "y"}}, "c": [1, {"d": null}], "e": -2.5e3}`;
    expect(topLevelJsonMember(text, "mcpServers")).toEqual({ x: { command: "y" } });
    expect(topLevelJsonMember(text, "missing")).toBeNull();
    expect(topLevelJsonMember('{"mcpServers": {"x": 1}, "mcpServers": {"y": 2}}', "mcpServers")).toEqual({ y: 2 });
    for (const bad of ["", "[]", '{"mcpServers": ', '{"mcpServers": {"x": 1}', '{"mcpServers" {"x": 1}}']) {
      expect(topLevelJsonMember(bad, "mcpServers"), bad).toBeNull();
    }
    expect(JSON.parse(withoutJsonComments('{ // note\n "a": "http://x//y", /* block */ "b": 1 }'))).toEqual({ a: "http://x//y", b: 1 });
  });
});

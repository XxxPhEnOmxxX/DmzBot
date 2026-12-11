import { describe, expect, it } from "vitest";

import "./server-line-packs.ts";
import { serverLine } from "./server-lines.ts";

describe("serverLine", () => {
  it("writes the line in the language given, with its values filled in", () => {
    expect(serverLine("de", "server.fileComments.many", { count: 2, file: "a.md" })).toBe("2 Kommentare zu a.md");
    expect(serverLine(undefined, "server.fileComments.many", { count: 2, file: "a.md" })).toBe("2 comments on a.md");
    expect(serverLine("en", "server.mcp.testTools.many", { count: 5 })).toBe("Test: 5 tools");
  });

  it("reads a regional tag as its language, and a language it has no words for as English", () => {
    expect(serverLine("de-AT", "server.runs.state.needsInput")).toBe("braucht deine Eingabe");
    expect(serverLine("pt", "server.runs.state.needsInput")).toBe(serverLine("pt-br", "server.runs.state.needsInput"));
    expect(serverLine("zh-Hant", "server.runs.state.needsInput")).toBe(serverLine("zh-tw", "server.runs.state.needsInput"));
    expect(serverLine("nl", "server.runs.state.needsInput")).toBe("needs your input");
  });

  it("leaves a {name} it was given no value for as it is", () => {
    expect(serverLine("en", "server.rooms.turnStalled.many", {})).toBe("{bot}'s room turn made no progress for {count} minutes and was stopped");
  });
});

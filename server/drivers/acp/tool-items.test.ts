import { describe, expect, it } from "vitest";
import { acpShellToolName, acpToolEndEvents } from "./tool-items.ts";

const shot = { status: "completed", content: [{ type: "image", data: "aW1n", mimeType: "image/png" }] };
const mounted = new Set(["computer", "browser", "agents"]);
const images = (events: ReturnType<typeof acpToolEndEvents>) => events.filter((e) => e.itemType === "assistant_image");

describe("acpToolEndEvents", () => {
  it("lands a custom tool's image, and a same-named server DmzBot did not mount", () => {
    expect(images(acpToolEndEvents({ ...shot, title: "mcp__omarchy-bridge__screenshot" }, "a", new Set(), { ids: new Set(), servers: mounted }))).toHaveLength(1);
    expect(images(acpToolEndEvents({ ...shot, title: "mcp__computer__screenshot" }, "a", new Set(), { ids: new Set(), servers: new Set() }))).toHaveLength(1);
  });

  it("adds no image for DmzBot's own computer or browser call, named by the update or when it started", () => {
    expect(images(acpToolEndEvents({ ...shot, title: "mcp__computer__screenshot" }, "a", new Set(), { ids: new Set(), servers: mounted }))).toEqual([]);
    const own = new Set(["b"]);
    expect(acpToolEndEvents(shot, "b", new Set(), { ids: own, servers: mounted })).toEqual([expect.objectContaining({ itemType: "tool", itemId: "b", ok: true })]);
    expect(own.has("b")).toBe(false);
  });
});

describe("acpShellToolName", () => {
  it("names a shell call by its command input or its execute kind, never by the title that carries the command", () => {
    expect(acpShellToolName({ title: "echo hi", rawInput: { command: "echo hi" } })).toBe("shell");
    expect(acpShellToolName({ title: "Run echo hi", kind: "execute", rawInput: {} })).toBe("shell");
    expect(acpShellToolName({ title: "echo hi", rawInput: { CommandLine: "echo hi" } })).toBe("shell");
  });

  it("leaves an MCP tool and a non-shell call under their own names", () => {
    expect(acpShellToolName({ title: "mcp__example__run", kind: "execute", rawInput: { command: "go" } })).toBeUndefined();
    expect(acpShellToolName({ title: "read", kind: "read", rawInput: { path: "a" } })).toBeUndefined();
    expect(acpShellToolName({ title: "str_replace_editor", kind: "edit", rawInput: { command: "view" } })).toBeUndefined();
  });
});

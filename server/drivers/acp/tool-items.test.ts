import { describe, expect, it } from "vitest";
import { acpToolEndEvents, acpToolName } from "./tool-items.ts";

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

describe("acpToolName", () => {
  it("names a shell call by its command input or its execute kind, never by the title that carries the command", () => {
    expect(acpToolName({ title: "echo hi", rawInput: { command: "echo hi" } })).toBe("shell");
    expect(acpToolName({ title: "Run echo hi", kind: "execute", rawInput: {} })).toBe("shell");
    expect(acpToolName({ title: "echo hi", rawInput: { CommandLine: "echo hi" } })).toBe("shell");
    expect(acpToolName({ title: "ls", rawInput: { command: "ls" } })).toBe("shell");
  });

  it("keeps a title that is a tool's own name", () => {
    expect(acpToolName({ title: "mcp__example__run", kind: "execute", rawInput: { command: "go" } })).toBe("mcp__example__run");
    expect(acpToolName({ title: "str_replace_editor", kind: "edit", rawInput: { command: "view" } })).toBe("str_replace_editor");
    expect(acpToolName({ title: "Skill", kind: "other", rawInput: { skill: "a" } })).toBe("Skill");
  });

  it("falls back to the call's kind, never to a title that reads as text or a path", () => {
    expect(acpToolName({ title: "Read /home/a/notes.md", kind: "read", rawInput: { path: "/home/a/notes.md" } })).toBe("read");
    expect(acpToolName({ title: "notes.md", kind: "edit" })).toBe("edit");
    expect(acpToolName({ title: "Looking up the client", kind: "other" })).toBe("tool");
    expect(acpToolName({ title: "/home/a/b", kind: "/home/a" })).toBe("tool");
    expect(acpToolName({ title: "mcp__example__run (/home/a)", kind: "other" })).toBe("tool");
  });
});

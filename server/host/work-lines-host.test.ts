import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WORK_LINES_DB_FILE } from "../work-lines/db.ts";
import { createWorkLinesHost, type WorkLinesHost } from "./work-lines-host.ts";

let dir: string, host: WorkLinesHost | undefined;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "dmz-lines-host-")); });
afterEach(() => { host?.close(); host = undefined; vi.restoreAllMocks(); rmSync(dir, { recursive: true, force: true }); });

describe("the lines as the server asks about them", () => {
  it("name a conversation by its line, and one with none by itself", () => {
    host = createWorkLinesHost({ dataDir: dir });
    const line = host.registry()!.lineFor({ bot: "b1", origin: "item", source: "orders", ref: null }).id;
    for (const thread of ["t1", "t2"]) host.registry()!.openSession(line, thread);
    expect(["t1", "t2", "t3"].map(host.keyOf)).toEqual([line, line, "t3"]);
    expect([host.botOf(line), host.botOf("t3"), host.problem()]).toEqual(["b1", undefined, null]);
  });

  it("say what goes with a deleted conversation: its own, or its line's once it was the last", () => {
    host = createWorkLinesHost({ dataDir: dir });
    const line = host.registry()!.lineFor({ bot: "b1", origin: "item", source: "orders", ref: null }).id;
    for (const thread of ["t1", "t2"]) host.registry()!.openSession(line, thread);
    expect([host.forget("t3"), host.forget("t1"), host.has(line), host.forget("t2"), host.has(line)]).toEqual(["t3", null, true, line, false]);
  });

  it("keep nothing of a line that had only work handed on from one that is gone, also when the server stopped before it went", () => {
    host = createWorkLinesHost({ dataDir: dir });
    const registry = host.registry()!, key = (bot: string) => ({ bot, origin: "item" as const, source: "orders", ref: null }), first = registry.startSession(key("b1"), "t1").id, other = registry.startSession(key("b2"), "t2", undefined, first).id;
    expect([host.rootOf("t2"), host.rootOf("t1"), host.rootsOf(other), host.has(other)]).toEqual([first, null, [first], true]);
    expect([host.forget("t1"), host.leftBy(first), host.has(other)]).toEqual([first, [other], false]);
  });

  it("that cannot be read: say why, name nothing, keep everything, and leave the file as it is", () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    writeFileSync(join(dir, WORK_LINES_DB_FILE), "damaged ".repeat(200));
    host = createWorkLinesHost({ dataDir: dir });
    expect(host.problem()).toMatch(/work-lines\.db could not be read/);
    expect(String(said.mock.calls[0]?.[0])).toContain("work-lines.db could not be read");
    expect([host.registry(), host.keyOf("t1"), host.botOf("x"), host.forget("t1"), host.has("x")]).toEqual([null, null, undefined, null, true]);
    expect(readFileSync(join(dir, WORK_LINES_DB_FILE), "utf8")).toBe("damaged ".repeat(200));
  });
});

import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { createMandateFile, createPendingFile, type PendingAction } from "./mandate-store.ts";

let dir: string;
let log: ReturnType<typeof vi.spyOn>;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "dmz-mandate-store-")); log = vi.spyOn(console, "error").mockImplementation(() => {}); });
afterEach(async () => { log.mockRestore(); await removeTempDir(dir); });

const given = { mandate: { classes: [], native: "refused" as const, outside: "refuse" as const }, by: "ada" };
const pending: PendingAction = { id: "p1", botId: "b", threadId: "t", generation: "g", cls: "send", tool: "x", subject: { kind: "routine", id: "r" }, responsible: "ada", reason: "outside-mandate", state: "waiting", at: 1, expiresAt: 2 };
const copies = (name: string) => readdirSync(dir).filter((entry) => entry.startsWith(`${name}.unreadable-`)).map((entry) => readFileSync(join(dir, entry), "utf8"));

const stores = [
  { name: "mandates.json", write: (file: string) => createMandateFile(file).set("r1", given), open: (file: string) => { const store = createMandateFile(file); return { write: () => store.set("r1", given), empty: () => store.ids().length === 0 }; } },
  { name: "mandate-pending.json", write: (file: string) => createPendingFile(file).add(pending), open: (file: string) => { const store = createPendingFile(file); return { write: () => store.add(pending), empty: () => store.all().length === 0 }; } },
];

describe.each(stores)("$name", ({ name, open, write }) => {
  it.each([["is not JSON", "{\"v\":1,"], ["does not have the expected shape", "{\"v\":2}"]])("reads as nothing authorised, is logged, and is copied before it is replaced, when it %s", (_case, content) => {
    const file = join(dir, name);
    writeFileSync(file, content);
    const store = open(file);
    expect(store.empty()).toBe(true);
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0]![0])).toContain(file);
    expect(copies(name)).toEqual([content]);
    store.write();
    store.write();
    expect(copies(name)).toEqual([content]);
    expect(open(file).empty()).toBe(false);
  });

  it("is not replaced when it cannot be copied", () => {
    const file = join(dir, name);
    mkdirSync(file);
    const store = open(file);
    expect(() => store.write()).toThrow(expect.objectContaining({ status: 503 }));
    expect(store.empty()).toBe(true);
    expect(statSync(file).isDirectory()).toBe(true);
  });

  it("says nothing when there is no file yet", () => {
    write(join(dir, name));
    expect(log).not.toHaveBeenCalled();
    expect(copies(name)).toEqual([]);
  });
});

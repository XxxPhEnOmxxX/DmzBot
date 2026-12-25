// What a link's turn reads of the granting person's memory with that bot: MEMORY.md and the topic notes of that layer,
// and nothing a link or a swapped folder points at.
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { ensureWorkspace, loadMemory, MEMORY_MAX_BYTES, workspaceDir } from "../workspace.ts";
import { linkMemory } from "./memory.ts";

let counter = 0;
const layer = () => { const id = `link-memory-${process.pid}-${counter++}`; ensureWorkspace(id); return id; };
const outside = mkdtempSync(join(tmpdir(), "dmz-link-memory-"));
afterAll(() => rmSync(outside, { recursive: true, force: true }));
const note = (id: string, path: string, text: string, age = 0) => {
  const file = join(workspaceDir(id), path);
  writeFileSync(file, text);
  if (age) utimesSync(file, Date.now() / 1000 - age, Date.now() / 1000 - age);
};

describe("the memory a link releases", () => {
  it("is MEMORY.md alone, as it was, when there is no topic note", () => {
    const id = layer();
    note(id, "MEMORY.md", "- Friday is free.\n");
    expect(linkMemory(id)).toBe(loadMemory(id)!.text);
  });

  it("is null when there is nothing", () => {
    expect(linkMemory(layer())).toBeNull();
  });

  it("adds the topic notes, newest first and the archive last, without the expired entries, the logs or the thread notes", () => {
    const id = layer();
    note(id, "MEMORY.md", "- index line\n");
    note(id, "memory/archive.md", "- old archived\n");
    note(id, "memory/travel.md", "- likes the window seat\n- 2000-01-01 · gone · until 2001-01-01\n", 100);
    note(id, "memory/food.md", "- no peanuts\n");
    mkdirSync(join(workspaceDir(id), "memory", "log"), { recursive: true });
    mkdirSync(join(workspaceDir(id), "memory", "threads"), { recursive: true });
    note(id, "memory/log/2026-01-01.md", "- LOG\n");
    note(id, "memory/threads/t.md", "- THREAD\n");
    const text = linkMemory(id)!;
    expect(text.indexOf("index line")).toBeLessThan(text.indexOf("memory/food.md"));
    expect(text.indexOf("no peanuts")).toBeLessThan(text.indexOf("window seat"));
    expect(text.indexOf("window seat")).toBeLessThan(text.indexOf("old archived"));
    expect(text).not.toMatch(/gone|LOG|THREAD/);
  });

  it("stops the notes at what MEMORY.md may hold, and only names what did not fit", () => {
    const id = layer();
    note(id, "memory/small.md", "- SMALL\n", 100);
    note(id, "memory/big.md", `${"x".repeat(MEMORY_MAX_BYTES - 100)}\n`);
    note(id, "memory/huge.md", `HUGE ${"y".repeat(MEMORY_MAX_BYTES)}\n`, 50);
    const text = linkMemory(id)!;
    expect(text).toContain("xxxx");
    expect(text).not.toContain("HUGE");
    expect(text).toContain("SMALL");
    expect(text).toMatch(/not read[\s\S]*memory\/huge\.md/);
    expect(Buffer.byteLength(text)).toBeLessThan(MEMORY_MAX_BYTES + 500);
  });

  it("names a bounded number of the notes left out", () => {
    const id = layer();
    note(id, "memory/big.md", `${"x".repeat(MEMORY_MAX_BYTES - 30)}\n`);
    for (let i = 0; i < 60; i++) note(id, `memory/n${i}.md`, "- left out of the budget\n", 100 + i);
    const text = linkMemory(id)!;
    expect(text.match(/memory\/n\d+\.md/g)).toHaveLength(40);
    expect(text).toContain("20 more");
  });

  it("follows no symbolic link, in a note or in MEMORY.md", () => {
    const id = layer();
    writeFileSync(join(outside, "secret.md"), "- SECRET\n");
    rmSync(join(workspaceDir(id), "MEMORY.md"), { force: true });
    symlinkSync(join(outside, "secret.md"), join(workspaceDir(id), "MEMORY.md"));
    symlinkSync(join(outside, "secret.md"), join(workspaceDir(id), "memory", "stolen.md"));
    expect(linkMemory(id)).toBeNull();
  });

  it("reads nothing through a memory folder, or a layer folder, swapped for a link", () => {
    const swapped = layer(), whole = layer(), other = layer();
    note(other, "MEMORY.md", "- OTHER BOT\n");
    note(other, "memory/theirs.md", "- OTHER TOPIC\n");
    rmSync(join(workspaceDir(swapped), "memory"), { recursive: true });
    symlinkSync(join(workspaceDir(other), "memory"), join(workspaceDir(swapped), "memory"));
    expect(linkMemory(swapped)).toBeNull();
    rmSync(workspaceDir(whole), { recursive: true });
    symlinkSync(workspaceDir(other), workspaceDir(whole));
    expect(linkMemory(whole)).toBeNull();
  });
});

import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { createLinkTurnFolders } from "./agent-link-folder.ts";

const scratch: string[] = [];
const home = () => {
  const dir = mkdtempSync(join(tmpdir(), "dmz-link-folder-"));
  scratch.push(dir);
  const workspace = join(dir, "task-workspaces", "bot1", "thread1");
  mkdirSync(workspace, { recursive: true });
  return { dir, workspace };
};
afterEach(() => { for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true }); });

describe("the folder of one attended turn", () => {
  it("is new, empty, private and inside the conversation's folder", () => {
    const { dir, workspace } = home();
    const folders = createLinkTurnFolders(dir);
    const made = folders.open("t1", workspace);
    expect(dirname(made)).toBe(workspace);
    expect(readdirSync(made)).toEqual([]);
    if (process.platform !== "win32") expect(statSync(made).mode & 0o777).toBe(0o700);
    expect(folders.of("t1")).toBe(made);
    expect(folders.of("t2")).toBeNull();
  });

  it("goes away with everything in it at the turn's end, and the next turn gets another", () => {
    const { dir, workspace } = home();
    const folders = createLinkTurnFolders(dir);
    const first = folders.open("t1", workspace);
    writeFileSync(join(first, "a.txt"), "x");
    folders.close("t1");
    expect(existsSync(first)).toBe(false);
    expect(folders.of("t1")).toBeNull();
    const second = folders.open("t1", workspace);
    expect(second).not.toBe(first);
    folders.close("t1");
    folders.close("t1");
  });

  it("replaces the folder of a turn that never said it ended", () => {
    const { dir, workspace } = home();
    const folders = createLinkTurnFolders(dir);
    const first = folders.open("t1", workspace);
    const second = folders.open("t1", workspace);
    expect(existsSync(first)).toBe(false);
    expect(readdirSync(workspace)).toEqual([second.slice(workspace.length + 1)]);
  });

  it("removes at start what a stopped server left, and nothing else", () => {
    const { dir, workspace } = home();
    const left = createLinkTurnFolders(dir).open("t1", workspace);
    writeFileSync(join(left, "a.txt"), "x");
    const kept = join(workspace, "link-turn-notes");
    mkdirSync(kept);
    const elsewhere = mkdtempSync(join(tmpdir(), "dmz-link-elsewhere-"));
    scratch.push(elsewhere);
    writeFileSync(join(elsewhere, "keep.txt"), "x");
    const linked = join(workspace, "link-turn-00000000-0000-0000-0000-000000000000");
    symlinkSync(elsewhere, linked, "junction");
    createLinkTurnFolders(dir);
    expect(existsSync(left)).toBe(false);
    expect(existsSync(kept)).toBe(true);
    expect(existsSync(linked)).toBe(false);
    expect(existsSync(join(elsewhere, "keep.txt"))).toBe(true);
  });
});

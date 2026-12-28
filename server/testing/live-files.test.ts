import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import { liveFiles } from "./live-files.ts";

let root = "";
beforeEach(() => { root = mkdtempSync(join(tmpdir(), "dmz-live-files-")); });
afterEach(() => rmSync(root, { recursive: true, force: true }));

it("reads every file, in folders too", () => {
  mkdirSync(join(root, "a", "b"), { recursive: true });
  writeFileSync(join(root, "a", "b", "deep"), "herring");
  writeFileSync(join(root, "top"), "plum");
  expect([...liveFiles(root)].map(([name, bytes]) => [name, String(bytes)])).toEqual([[join("a", "b", "deep"), "herring"], ["top", "plum"]]);
});

it("passes over only the file and the folder deleted after they were listed", () => {
  for (const name of ["1", "2", "4"]) writeFileSync(join(root, name), name);
  mkdirSync(join(root, "3"));
  const seen: string[] = [];
  for (const [name] of liveFiles(root)) {
    if (name === "1") { rmSync(join(root, "2")); rmSync(join(root, "3"), { recursive: true }); }
    seen.push(name);
  }
  expect(seen).toEqual(["1", "4"]);
});

it("throws for a root that is not there and for a file it cannot read", () => {
  expect(() => [...liveFiles(join(root, "none"))]).toThrow("ENOENT");
  writeFileSync(join(root, "1"), "1");
  writeFileSync(join(root, "2"), "2");
  expect(() => { for (const [name] of liveFiles(root)) if (name === "1") { rmSync(join(root, "2")); mkdirSync(join(root, "2")); } }).toThrow("EISDIR");
});

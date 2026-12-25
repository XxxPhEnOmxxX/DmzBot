import { mkdtempSync, rmSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { createSidebarFolders } from "./sidebar-folders.ts";

const dirs: string[] = [];
const store = () => {
  const dir = mkdtempSync(join(tmpdir(), "dmz-folders-"));
  dirs.push(dir);
  return { dir, folders: createSidebarFolders(dir) };
};
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

const work = { name: "Work", bots: ["b1", "b2"], rooms: ["r1"] };

describe("a person's own sidebar folders", () => {
  it("starts empty and keeps each person's apart, in the order given", () => {
    const { dir, folders } = store();
    expect(folders.of("ana")).toEqual([]);
    expect(folders.save("ana", [work, { name: "Home", bots: [], rooms: [] }])).toEqual({ folders: [work, { name: "Home", bots: [], rooms: [] }] });
    expect(folders.of("bia")).toEqual([]);
    folders.save("bia", [{ name: "Work", bots: ["b9"], rooms: [] }]);
    expect(createSidebarFolders(dir).of("ana").map((folder) => folder.name)).toEqual(["Work", "Home"]);
    expect(statSync(join(dir, "sidebar-folders.json")).mode & 0o777).toBe(0o600);
  });

  it("refuses two folders of one name, an item in two folders, and what is not a folder list", () => {
    const { folders } = store();
    for (const bad of [
      [work, { name: "work ", bots: [], rooms: [] }],
      [work, { name: "Other", bots: ["b1"], rooms: [] }],
      [work, { name: "Other", bots: [], rooms: ["r1"] }],
      [{ name: " ", bots: [], rooms: [] }],
      [{ name: "x".repeat(61), bots: [], rooms: [] }],
      [{ name: "Extra", bots: [], rooms: [], people: [] }],
      "Work",
    ]) expect(folders.save("ana", bad)).toEqual({ error: expect.any(String) });
    expect(folders.of("ana")).toEqual([]);
  });

  it("is read by nothing but its own route", () => {
    const users = execFileSync("git", ["grep", "-lE", "sidebar-folders(\\.ts|\\.json)", "--", "server", "shared", "scripts", ":!*.test.ts"], { encoding: "utf8" }).split("\n").filter(Boolean);
    expect(users.sort()).toEqual(["server/app-settings/registry-folders.ts", "server/routes/me.ts", "server/sidebar-folders.ts"]);
  });
});

// The files of their own a person points at for who asks through a link (2026-12-13-14, L6d): each is checked when pointed
// and again when copied into the turn's folder.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { MESSAGE_FILE_MAX_BYTES } from "../message-file.ts";
import { copyPointed, pointFile } from "./files.ts";

const made: string[] = [];
afterEach(() => { for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function folders() {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "dmz-link-files-")));
  made.push(base);
  const own = join(base, "own"), other = join(base, "other"), turn = join(base, "turn");
  for (const dir of [own, other, turn]) mkdirSync(dir);
  writeFileSync(join(own, "prices.txt"), "one");
  writeFileSync(join(own, "diary.txt"), "private");
  writeFileSync(join(other, "theirs.txt"), "not mine");
  return { own, other, turn, roots: [own] };
}

describe("pointing at a file", () => {
  it("keeps the name and the real path of a plain file of the person's folders", async () => {
    const f = folders();
    expect(await pointFile("prices.txt", f.roots)).toEqual({ name: "prices.txt", path: join(f.own, "prices.txt") });
  });

  it("refuses a folder, a missing file, one outside, and a shortcut that leads outside", async () => {
    const f = folders();
    symlinkSync(join(f.other, "theirs.txt"), join(f.own, "shortcut.txt"));
    for (const path of [".", f.own, "nothing.txt", join(f.other, "theirs.txt"), "../other/theirs.txt", "shortcut.txt"]) {
      expect(await pointFile(path, f.roots), path).toBeNull();
    }
  });

  it("refuses a file over the attachment limit", async () => {
    const f = folders();
    truncateSync(join(f.own, "prices.txt"), MESSAGE_FILE_MAX_BYTES + 1);
    expect(await pointFile("prices.txt", f.roots)).toBeNull();
  });
});

describe("copying what was pointed into the turn's folder", () => {
  it("copies only the pointed files, under their name alone, and leaves the source as it was", async () => {
    const f = folders();
    const prices = (await pointFile("prices.txt", f.roots))!;
    expect(await copyPointed([prices], f.turn, f.roots)).toEqual(["prices.txt"]);
    expect(readdirSync(f.turn)).toEqual(["prices.txt"]);
    writeFileSync(join(f.turn, "prices.txt"), "changed by the turn");
    expect(readFileSync(prices.path, "utf8")).toBe("one");
  });

  it("copies nothing that was swapped for a shortcut, grew past the limit or is gone since it was pointed", async () => {
    const f = folders();
    const prices = (await pointFile("prices.txt", f.roots))!;
    renameSync(prices.path, join(f.own, "old.txt"));
    expect(await copyPointed([prices], f.turn, f.roots)).toEqual([]);
    // Even a shortcut to another file of the same person: only the pointed one.
    symlinkSync(join(f.own, "diary.txt"), prices.path);
    expect(await copyPointed([prices], f.turn, f.roots)).toEqual([]);
    rmSync(prices.path);
    writeFileSync(prices.path, "");
    truncateSync(prices.path, MESSAGE_FILE_MAX_BYTES + 1);
    expect(await copyPointed([prices], f.turn, f.roots)).toEqual([]);
    expect(readdirSync(f.turn)).toEqual([]);
  });

  it("copies nothing from a path that is no longer within the person's folders", async () => {
    const f = folders();
    const prices = (await pointFile("prices.txt", f.roots))!;
    expect(await copyPointed([prices], f.turn, [f.other])).toEqual([]);
  });

  it("writes a safe name inside the folder whatever the stored name says, and keeps two of one name apart", async () => {
    const f = folders();
    const prices = (await pointFile("prices.txt", f.roots))!;
    const written = await copyPointed([{ ...prices, name: "../../.env" }, prices, prices], f.turn, f.roots);
    expect(written).toHaveLength(3);
    expect(new Set(written).size).toBe(3);
    for (const name of written) expect(name).toMatch(/^[^./\\][^/\\]*$/);
    expect(readdirSync(f.turn).sort()).toEqual([...written].sort());
  });
});

import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { CHANNELS_KEY_FILE, createSeal, readSeal } from "./seal.ts";

const dirs: string[] = [];
const folder = () => { const dir = mkdtempSync(join(tmpdir(), "dmz-channel-seal-")); dirs.push(dir); return dir; };
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

describe("the key of the event channels", () => {
  it("opens what it sealed, also after a restart, in a file only the server reads", () => {
    const dir = folder(), sealed = createSeal(dir).seal("batch", "b1", "olá");
    expect(readSeal(dir)!.open("batch", "b1", sealed)).toBe("olá");
    expect(Buffer.from(sealed).toString("latin1")).not.toContain("ol");
    if (process.platform !== "win32") expect(statSync(join(dir, CHANNELS_KEY_FILE)).mode & 0o777).toBe(0o600);
  });

  it("opens nothing moved to another place or purpose, changed, or sealed by another key", () => {
    const dir = folder(), seal = createSeal(dir), sealed = seal.seal("batch", "b1", "olá"), changed = Uint8Array.from(sealed);
    changed[changed.length - 1]! ^= 1;
    expect([seal.open("batch", "b2", sealed), seal.open("subject", "b1", sealed), seal.open("batch", "b1", changed), seal.open("batch", "b1", new Uint8Array(3)), createSeal(folder()).open("batch", "b1", sealed)]).toEqual([null, null, null, null, null]);
    expect(seal.seal("batch", "b1", "olá")).not.toEqual(sealed);
  });

  it("refers to a value by a reference only this key gives, apart by purpose and by part", () => {
    const seal = createSeal(folder());
    expect(seal.ref("subject", "c", "7")).toBe(seal.ref("subject", "c", "7"));
    expect(new Set([seal.ref("subject", "c", "7"), seal.ref("event", "c", "7"), seal.ref("subject", "c7", ""), seal.ref("subject", "c", "7", ""), createSeal(folder()).ref("subject", "c", "7")]).size).toBe(5);
  });

  it("is missing or damaged without a crash, and a damaged file is left as it was", () => {
    const dir = folder();
    expect(readSeal(dir)).toBeNull();
    writeFileSync(join(dir, CHANNELS_KEY_FILE), "garbage\n");
    expect(readSeal(dir)).toBeNull();
    expect(readFileSync(join(dir, CHANNELS_KEY_FILE), "utf8")).toBe("garbage\n");
  });
});

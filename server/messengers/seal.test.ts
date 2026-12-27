import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { createSeal, MESSENGERS_KEY_FILE, readSeal } from "./seal.ts";

const dirs: string[] = [];
const folder = () => { const dir = mkdtempSync(join(tmpdir(), "dmz-messenger-seal-")); dirs.push(dir); return dir; };
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

describe("the key of the messengers", () => {
  it("opens what it sealed, text or bytes, also after a restart, in a file only the server reads", () => {
    const dir = folder(), seal = createSeal(dir), bytes = Buffer.from([0, 255, 10, 128]);
    const text = seal.seal("contact", "k1", "Lia, +55 11"), session = seal.seal("secret", "ch/session", bytes), again = readSeal(dir)!;
    expect(again.open("contact", "k1", text)?.toString()).toBe("Lia, +55 11");
    expect(again.open("secret", "ch/session", session)).toEqual(bytes);
    expect(Buffer.from(text).includes("Lia")).toBe(false);
    expect(seal.seal("contact", "k1", "Lia, +55 11")).not.toEqual(text);
    if (process.platform !== "win32") expect(statSync(join(dir, MESSENGERS_KEY_FILE)).mode & 0o777).toBe(0o600);
  });

  it("opens nothing moved to another row or use, changed, cut, or sealed by another key", () => {
    const seal = createSeal(folder()), sealed = seal.seal("incoming", "1", "hi"), changed = Uint8Array.from(sealed);
    changed[changed.length - 1]! ^= 1;
    expect([seal.open("incoming", "2", sealed), seal.open("outgoing", "1", sealed), seal.open("incoming", "1", changed), seal.open("incoming", "1", sealed.subarray(0, 9)), createSeal(folder()).open("incoming", "1", sealed)]).toEqual([null, null, null, null, null]);
    expect(seal.open("incoming", "1", sealed)?.toString()).toBe("hi");
  });

  it("refers to an id in the form a line takes, apart by space, by id and by key", () => {
    const seal = createSeal(folder()), ref = seal.refOf("space", "551199");
    expect(ref).toMatch(/^[\w-]{43}$/);
    expect(seal.refOf("space", "551199")).toBe(ref);
    expect(new Set([ref, seal.refOf("other", "551199"), seal.refOf("space5", "51199"), seal.refOf("space", "551198"), createSeal(folder()).refOf("space", "551199")]).size).toBe(5);
  });

  it("is null when missing or damaged, and a damaged file is left as it was", () => {
    const dir = folder();
    expect(readSeal(dir)).toBeNull();
    writeFileSync(join(dir, MESSENGERS_KEY_FILE), "garbage\n");
    expect(readSeal(dir)).toBeNull();
    expect(readFileSync(join(dir, MESSENGERS_KEY_FILE), "utf8")).toBe("garbage\n");
  });
});

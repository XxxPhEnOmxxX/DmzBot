// Every password here is made up for the test.
import { randomBytes, scryptSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { hashPassword, normalizePassword, PasswordQueueFull, passwordRefusal, verifyPassword } from "./password.ts";

const who = { email: "maria.silva@empresa.com", name: "Maria Silva", serverName: "Oficina Central" };

/** A stored hash made with the given cost, as an older build would have written it. */
function storedWith(password: string, ln: number): string {
  const salt = randomBytes(16);
  const key = scryptSync(password, salt, 32, { N: 2 ** ln, r: 8, p: 1 });
  return `scrypt$ln=${ln},r=8,p=1$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

describe("password rules", () => {
  it("normalizes to NFC", () => {
    expect(normalizePassword("café")).toBe("café");
  });

  it("accepts 12 to 128 characters, counted after normalization", () => {
    expect(passwordRefusal("x7#kq9!vz2p", who)).toBe("short");
    expect(passwordRefusal("x7#kq9!vz2pm", who)).toBeNull();
    expect(passwordRefusal("kz".repeat(64), who)).toBeNull();
    expect(passwordRefusal(`${"kz".repeat(64)}q`, who)).toBe("long");
    // Eleven composed characters typed as twenty-two code units stay eleven.
    expect(passwordRefusal("é".repeat(11), who)).toBe("short");
    // One emoji is one character, not the two units JavaScript stores.
    expect(passwordRefusal("\u{1F511}".repeat(11), who)).toBe("short");
  });

  it("refuses a password from the common list, in any letter case", () => {
    const [, ...lines] = readFileSync(new URL("./common-passwords.txt", import.meta.url), "utf8").split(/\r?\n/);
    const list = lines.filter(Boolean);
    // Only passwords the length rule would let through are worth a place in the list.
    expect(list).toHaveLength(10_000);
    expect(list.filter((entry) => { const n = [...entry.normalize("NFC")].length; return n < 12 || n > 128; })).toEqual([]);
    expect(new Set(list.map((entry) => entry.normalize("NFC").toLowerCase())).size).toBe(10_000);
    for (const entry of [list[5_000]!, list.at(-1)!]) {
      expect(passwordRefusal(entry, who)).toBe("common");
      expect(passwordRefusal(entry.toUpperCase(), who)).toBe("common");
    }
  });

  it.each([
    ["the e-mail", "x-MARIA.SILVA@empresa.com-x", "email"],
    ["the name", "uma maria silva aqui", "name"],
    ["the server name", "na oficina CENTRAL hoje", "server"],
  ])("refuses a password that contains %s", (_label, password, reason) => {
    expect(passwordRefusal(password, who)).toBe(reason);
  });

  it("ignores a name or server name too short to mean anything", () => {
    expect(passwordRefusal("x7#kq9!vz2pm", { email: "a@b.co", name: "", serverName: "  " })).toBeNull();
    expect(passwordRefusal("x7#kq9!vz2pm", { email: "a@b.co", name: "kq", serverName: "9" })).toBeNull();
  });
});

describe("password hash", () => {
  it("is scrypt with N=2^17, r=8, p=1 and a fresh 16-byte salt", async () => {
    const [first, second] = await Promise.all([hashPassword("x7#kq9!vz2pm"), hashPassword("x7#kq9!vz2pm")]);
    const [scheme, cost, salt] = first.split("$");
    expect([scheme, cost]).toEqual(["scrypt", "ln=17,r=8,p=1"]);
    expect(Buffer.from(salt!, "base64url")).toHaveLength(16);
    expect(second).not.toBe(first);
    expect(await verifyPassword("x7#kq9!vz2pm", first)).toBe(true);
    expect(await verifyPassword("x7#kq9!vz2pn", first)).toBe(false);
  });

  it("matches however the same characters were typed", async () => {
    const hash = storedWith("café-x7#kq9!vz", 10);
    expect(await verifyPassword("café-x7#kq9!vz", hash)).toBe(true);
  });

  it("verifies a hash made with other parameters", async () => {
    expect(await verifyPassword("x7#kq9!vz2pm", storedWith("x7#kq9!vz2pm", 14))).toBe(true);
  });

  it.each(["", "scrypt$ln=17,r=8,p=1$$", "bcrypt$x$y$z", "scrypt$ln=30,r=8,p=1$c2FsdA$a2V5"])("refuses the unreadable hash %j", async (hash) => {
    expect(await verifyPassword("x7#kq9!vz2pm", hash)).toBe(false);
  });
});

describe("password work limit", () => {
  it("runs two at a time, holds 32 more and refuses the next", async () => {
    const hash = storedWith("x7#kq9!vz2pm", 10);
    const calls = Array.from({ length: 35 }, () => verifyPassword("x7#kq9!vz2pm", hash));
    const results = await Promise.allSettled(calls);
    expect(results.slice(0, 34).every((result) => result.status === "fulfilled" && result.value === true)).toBe(true);
    const refused = results[34] as PromiseRejectedResult;
    expect(refused.status).toBe("rejected");
    expect(refused.reason).toBeInstanceOf(PasswordQueueFull);
    expect((refused.reason as PasswordQueueFull).retryAfterSeconds).toBeGreaterThan(0);
    // The queue empties: the next call is served again.
    expect(await verifyPassword("x7#kq9!vz2pm", hash)).toBe(true);
  });
});

describe("shipping the list", () => {
  // The image runs `pnpm build:server` on a context without third_party/, so what the bundle step copies from it
  // has to be let back in (.dockerignore).
  it("keeps every third_party file the bundle step copies in the image's build context", () => {
    const root = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
    const copied = [...root("scripts/bundle-server.mjs").matchAll(/join\(root, "third_party", "([^"]+)", "([^"]+)"\)/g)]
      .map((match) => `third_party/${match[1]}/${match[2]}`);
    expect(copied).toContain("third_party/seclists/LICENSE");
    const kept = root(".dockerignore").split(/\r?\n/);
    expect(copied.filter((file) => !kept.includes(`!${file}`))).toEqual([]);
  });
});

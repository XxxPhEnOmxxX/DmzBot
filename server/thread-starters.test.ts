import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ThreadStarters } from "./thread-starters.ts";

const ANA = `p_${"a".repeat(22)}`;
const DIEGO = `p_${"d".repeat(22)}`;

describe("ThreadStarters", () => {
  let dir: string;
  let file: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "dmz-thread-starters-"));
    file = join(dir, "thread-starters.json");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const saved = () => JSON.parse(readFileSync(file, "utf8")) as Record<string, string>;

  it("keeps the person of the oldest conversation past 50,000 conversations", () => {
    const many: Record<string, string> = {};
    for (let n = 0; n < 50_000; n++) many[`t-${n}`] = n === 0 ? ANA : DIEGO;
    writeFileSync(file, JSON.stringify(many));
    const starters = new ThreadStarters(file);

    starters.set("t-50000", DIEGO);

    expect(starters.get("t-0")).toBe(ANA);
    expect(new ThreadStarters(file).get("t-0")).toBe(ANA);
    expect(Object.keys(saved())).toHaveLength(50_001);
  });

  it("forgets a deleted conversation's person and saves the rest", () => {
    const starters = new ThreadStarters(file);
    starters.set("t-gone", ANA);
    starters.set("t-kept", DIEGO);

    starters.forget("t-gone");

    expect(starters.get("t-gone")).toBeUndefined();
    expect(saved()).toEqual({ "t-kept": DIEGO });
    expect(new ThreadStarters(file).get("t-gone")).toBeUndefined();
  });

  it("does not rewrite the file for a conversation it never had", () => {
    const starters = new ThreadStarters(file);
    starters.set("t-kept", DIEGO);
    rmSync(file);

    starters.forget("t-unknown");

    expect(existsSync(file)).toBe(false);
    expect(starters.get("t-kept")).toBe(DIEGO);
  });

  it("does not throw into a deletion when the file cannot be written", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const starters = new ThreadStarters(join(dir, "missing", "thread-starters.json"));
    starters.set("t-gone", ANA);

    expect(() => starters.forget("t-gone")).not.toThrow();
    expect(starters.get("t-gone")).toBeUndefined();
    warn.mockRestore();
  });
});

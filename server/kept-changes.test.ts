import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { createKeptChanges, KEPT_MAX, KEPT_MS } from "./kept-changes.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-kept-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));
let files = 0;
const change = (botId = "bot") => ({ botId, asker: "p_asker", author: "p_author", before: { instructions: "Keep me." } });

describe("what the server keeps to put back a change made by who doesn't see the automation whole", () => {
  it("survives a restart, in a file only the server reads", () => {
    const file = join(folder, `${++files}.json`);
    createKeptChanges(file).keep("r1", change());
    expect(createKeptChanges(file).get("r1")).toMatchObject(change());
    if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it("forgets it after seven days, and the oldest past the limit", () => {
    let now = 1_000;
    const kept = createKeptChanges(join(folder, `${++files}.json`), () => now);
    kept.keep("old", change());
    now += KEPT_MS + 1;
    expect(kept.get("old")).toBeUndefined();
    for (let i = 0; i <= KEPT_MAX; i++) kept.keep(`r${i}`, change());
    expect([kept.get("r0"), kept.get(`r${KEPT_MAX}`)?.author]).toEqual([undefined, "p_author"]);
  });

  it("goes with its bot", () => {
    const file = join(folder, `${++files}.json`), kept = createKeptChanges(file);
    kept.keep("a", change("gone"));
    kept.keep("b", change("stays"));
    kept.forgetBot("gone");
    expect([createKeptChanges(file).get("a"), createKeptChanges(file).get("b")?.botId]).toEqual([undefined, "stays"]);
  });
});

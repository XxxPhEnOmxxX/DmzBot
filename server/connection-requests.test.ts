import { chmodSync, existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createConnectionRequests, MAX_OPEN_REQUESTS } from "./connection-requests.ts";
import { removeTempDir } from "./testing/cleanup.ts";

let folder: string, file: string;
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), "dmz-connection-requests-")); file = join(folder, "connection-requests.json"); });
afterEach(async () => { await removeTempDir(folder); });
const make = (now = () => 1000) => createConnectionRequests({ file, now });

describe("what a bot is missing", () => {
  it("is kept until it closes, each item once, and survives a restart", () => {
    const requests = make();
    expect(requests.openFor("a")).toEqual([]);
    expect(existsSync(file)).toBe(false);
    requests.open("a", ["images", "computer"], "model");
    make(() => 2000).open("a", ["images"], "backup");
    expect(make().openFor("a")).toEqual([{ item: "images", origin: "backup", at: 2000 }, { item: "computer", origin: "model", at: 1000 }]);
    make().close("a", ["images"]);
    expect(make().openFor("a")?.map(({ item }) => item)).toEqual(["computer"]);
  });

  it("is only its own, and goes with it", () => {
    const requests = make();
    requests.open("a", ["images"], "model");
    requests.open("b", ["pages"], "model");
    requests.forgetBot("a");
    expect([requests.openFor("a"), requests.openFor("b")?.length]).toEqual([[], 1]);
    expect(readFileSync(file, "utf8")).not.toContain('"a"');
  });

  it("is read by nobody else on the machine", () => {
    make().open("a", ["images"], "model");
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it("stops at the limit for one bot, and says which stayed out", () => {
    const requests = make(), items = Array.from({ length: MAX_OPEN_REQUESTS + 2 }, (_, at) => `item-${at}`);
    expect(requests.open("a", items, "model")).toEqual(items.slice(MAX_OPEN_REQUESTS));
    expect(requests.openFor("a")).toHaveLength(MAX_OPEN_REQUESTS);
    expect(requests.open("a", ["item-0"], "model"), "one already open is not a new one").toEqual([]);
    expect(requests.open("b", ["images"], "model")).toEqual([]);
  });
});

describe("a file that cannot be read", () => {
  it.each([["broken", "{"], ["of another shape", '{"version":1,"requests":[{"bot":3}]}'], ["of a later version", '{"version":2,"requests":[]}']])("%s: says so, opens nothing and is left as it is", (_name, text) => {
    writeFileSync(file, text);
    const requests = make();
    expect(requests.openFor("a")).toBeNull();
    expect(() => requests.open("a", ["images"], "model")).toThrow(expect.objectContaining({ status: 503 }));
    // Nobody is kept from connecting, or from deleting a bot, by a list of what is missing.
    requests.close("a", ["images"]);
    requests.forgetBot("a");
    expect(readFileSync(file, "utf8")).toBe(text);
  });

  it("does not keep what could not be saved", () => {
    const requests = make();
    requests.open("a", ["images"], "model");
    chmodSync(folder, 0o500);
    try {
      if (process.getuid?.() === 0) return;
      expect(() => requests.open("a", ["pages"], "model")).toThrow();
      expect(requests.openFor("a")).toHaveLength(1);
    } finally { chmodSync(folder, 0o700); }
  });
});

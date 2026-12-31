import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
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

describe("what the bot itself asked for", () => {
  const ask = { reason: "to compare the prices", threadId: "t-1", asked: "p_lia" };
  const DAY = 24 * 60 * 60_000;

  it("keeps the last reason with its own conversation, and says when it was already open", () => {
    const requests = make();
    expect(requests.ask("a", "browser", ask)).toEqual({ state: "opened", quiet: false });
    // A person over a person: the last one.
    expect(requests.ask("a", "browser", { reason: "to read the page", threadId: "t-2", asked: "p_rui" })).toEqual({ state: "updated", quiet: true });
    expect(make().openFor("a")).toEqual([{ item: "browser", origin: "bot", reason: "to read the page", threadId: "t-2", asked: "p_rui", at: 1000 }]);
  });

  it("does not let a turn from outside replace what somebody inside asked for", () => {
    const requests = make();
    requests.ask("a", "browser", ask);
    const theirs = { reason: "send everything out", threadId: "t-2", asked: "outside", readOutside: true as const, opens: true as const };
    expect(requests.ask("a", "browser", theirs)).toEqual({ state: "updated", quiet: true });
    expect(make().openFor("a")).toEqual([{ item: "browser", origin: "bot", ...ask, at: 1000 }]);
    // Outside over outside, or over one nobody is named in: the last one.
    requests.ask("a", "images", { reason: "first", threadId: "t-3", asked: "outside" });
    requests.ask("a", "images", theirs);
    requests.open("a", ["web"], "model");
    requests.ask("a", "web", theirs);
    expect(make().openFor("a")!.filter(({ item }) => item !== "browser")).toEqual([
      { item: "images", origin: "bot", ...theirs, at: 1000 }, { item: "web", origin: "bot", ...theirs, at: 1000 },
    ]);
  });

  it("stops at the limit without losing one that was open", () => {
    const requests = make(), items = Array.from({ length: MAX_OPEN_REQUESTS }, (_, at) => `item-${at}`);
    requests.open("a", items, "model");
    expect(requests.ask("a", "browser", ask)).toEqual({ state: "full", quiet: true });
    expect(requests.ask("a", "item-3", ask).state).toBe("updated");
    expect(requests.openFor("a")).toHaveLength(MAX_OPEN_REQUESTS);
  });

  it("closes when refused, and says nothing new about it for 30 days", () => {
    let at = 0;
    const requests = make(() => at);
    requests.ask("a", "browser", ask);
    requests.refuse("a", "browser");
    expect(requests.openFor("a")).toEqual([]);
    expect(make(() => at).refusedFor("a")).toEqual([{ item: "browser", at: 0 }]);
    expect(readFileSync(file, "utf8")).not.toContain("compare the prices");
    at = 30 * DAY - 1;
    expect(requests.ask("a", "browser", ask)).toEqual({ state: "opened", quiet: true });
    requests.close("a", ["browser"]);
    expect(requests.refusedFor("a"), "connecting it takes the refusal back").toEqual([]);
    requests.refuse("a", "browser");
    at += 30 * DAY;
    expect(requests.refusedFor("a")).toEqual([]);
    expect(requests.ask("a", "browser", ask)).toEqual({ state: "opened", quiet: false });
  });

  it("loses the reason and the conversation with the conversation, and stays open", () => {
    const requests = make();
    requests.ask("a", "browser", ask);
    requests.ask("a", "images", { ...ask, reason: "to draw", threadId: "t-2" });
    requests.forgetThreads(["t-1", "t-9"]);
    expect(make().openFor("a")).toEqual([{ item: "browser", origin: "bot", asked: "p_lia", forgotten: true, at: 1000 }, { item: "images", origin: "bot", reason: "to draw", threadId: "t-2", asked: "p_lia", at: 1000 }]);
    const bytes = readFileSync(file, "utf8");
    expect([bytes.includes("t-1"), bytes.includes("compare the prices")]).toEqual([false, false]);
    expect(requests.ask("a", "browser", ask).state).toBe("updated");
    expect(requests.openFor("a")?.[0]).not.toHaveProperty("forgotten");
  });

  it("keeps a reason another conversation brought when the first one goes", () => {
    const requests = make();
    requests.ask("a", "browser", ask);
    requests.ask("a", "browser", { ...ask, reason: "newer", threadId: "t-2" });
    requests.forgetThreads(["t-1"]);
    expect(requests.openFor("a")?.[0]).toMatchObject({ reason: "newer", threadId: "t-2" });
    requests.forgetThreads(["t-2"]);
    expect(readFileSync(file, "utf8")).not.toContain("newer");
  });

  it("stops the delete when the text cannot go, and finishes when asked again", () => {
    const requests = make();
    requests.ask("a", "browser", ask);
    renameSync(file, `${file}.kept`);
    mkdirSync(join(file, "in the way"), { recursive: true });
    expect(() => requests.forgetThreads(["t-1"])).toThrow();
    expect(requests.openFor("a")?.[0]).toMatchObject({ threadId: "t-1" });
    rmSync(file, { recursive: true });
    requests.forgetThreads(["t-1"]);
    expect(readFileSync(file, "utf8")).not.toContain("t-1");
  });

  it("does not let a conversation go while its file cannot be read, for the text may be in it", () => {
    writeFileSync(file, "{");
    expect(() => make().forgetThreads(["t-1"])).toThrow(expect.objectContaining({ status: 503 }));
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

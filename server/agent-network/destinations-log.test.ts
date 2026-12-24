import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DESTINATIONS_IDLE_MS, openDestinationsLog } from "./destinations-log.ts";

const dirs: string[] = [];
afterEach(() => { vi.useRealTimers(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function fixture(start = "2026-12-14T12:00:00.000Z") {
  const dir = join(mkdtempSync(join(tmpdir(), "dmz-destinations-")), "agent-network");
  dirs.push(join(dir, ".."));
  let at = new Date(start);
  const log = openDestinationsLog(dir, () => at);
  return { dir, log, at: (iso: string) => { at = new Date(iso); } };
}

const ana = (host: string, port = 443, bot = "bot-a") => ({ host, port, bot, person: "p_ana" });

describe("the destinations log", () => {
  it("writes one NDJSON line per destination reached, in the month's file, 0600, with host, port, bot and who asked only", async () => {
    const { dir, log } = fixture();
    log.record({ ...ana("api.exemplo.com"), path: "/v1/secret?token=x", query: "token=x" } as never);
    const file = join(dir, "2026-12.ndjson");
    const lines = readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(lines).toEqual([{ at: "2026-12-14T12:00:00.000Z", host: "api.exemplo.com", port: 443, bot: "bot-a", person: "p_ana" }]);
    expect(readFileSync(file, "utf8")).not.toMatch(/secret|token=/);
    if (process.platform !== "win32") {
      expect(statSync(file).mode & 0o777).toBe(0o600);
      expect(statSync(dir).mode & 0o777).toBe(0o700);
    }
  });

  it("lists each destination once, with its count and last time, from the most recent to the oldest", async () => {
    const { log, at } = fixture();
    log.record(ana("a.exemplo.com"));
    at("2026-12-14T12:05:00.000Z");
    log.record(ana("b.exemplo.com", 80, "bot-b"));
    at("2026-12-14T12:10:00.000Z");
    log.record(ana("a.exemplo.com"));
    log.record({ host: "a.exemplo.com", port: 443, bot: "bot-a", person: null });
    expect((await log.list({ limit: 50 }))).toEqual({
      destinations: [
        { host: "a.exemplo.com", port: 443, bot: "bot-a", person: null, count: 1, lastAt: "2026-12-14T12:10:00.000Z" },
        { host: "a.exemplo.com", port: 443, bot: "bot-a", person: "p_ana", count: 2, lastAt: "2026-12-14T12:10:00.000Z" },
        { host: "b.exemplo.com", port: 80, bot: "bot-b", person: "p_ana", count: 1, lastAt: "2026-12-14T12:05:00.000Z" },
      ],
    });
  });

  it("pages with an opaque cursor until there is no next", async () => {
    const { log, at } = fixture();
    for (let i = 0; i < 5; i++) {
      at(`2026-12-14T12:0${i}:00.000Z`);
      log.record(ana(`h${i}.exemplo.com`));
    }
    const first = (await log.list({ limit: 2 }));
    expect(first.destinations.map((d) => d.host)).toEqual(["h4.exemplo.com", "h3.exemplo.com"]);
    expect(typeof first.next).toBe("string");
    const second = (await log.list({ cursor: first.next!, limit: 2 }));
    expect(second.destinations.map((d) => d.host)).toEqual(["h2.exemplo.com", "h1.exemplo.com"]);
    const third = (await log.list({ cursor: second.next!, limit: 2 }));
    expect(third.destinations.map((d) => d.host)).toEqual(["h0.exemplo.com"]);
    expect(third.next).toBeUndefined();
  });

  it("reads across months, and leaves out what is older than 90 days", async () => {
    const { log, at } = fixture("2026-08-01T00:00:00.000Z");
    log.record(ana("old.exemplo.com"));
    at("2026-10-20T00:00:00.000Z");
    log.record(ana("kept.exemplo.com"));
    log.record(ana("old.exemplo.com"));
    at("2026-12-14T00:00:00.000Z");
    log.record(ana("new.exemplo.com"));
    expect((await log.list({ limit: 50 })).destinations.map(({ host, count }) => [host, count])).toEqual([["new.exemplo.com", 1], ["old.exemplo.com", 1], ["kept.exemplo.com", 1]]);
  });

  it("prune drops the months that ended more than 90 days ago, and nothing else", async () => {
    const { dir, log, at } = fixture("2026-07-31T00:00:00.000Z");
    log.record(ana("july.exemplo.com"));
    at("2026-09-15T00:00:00.000Z");
    log.record(ana("september.exemplo.com"));
    at("2026-12-14T00:00:00.000Z");
    log.record(ana("december.exemplo.com"));
    writeFileSync(join(dir, "notes.txt"), "not a month file");
    log.prune();
    expect(readdirSync(dir).sort()).toEqual(["2026-09.ndjson", "2026-12.ndjson", "notes.txt"]);
    expect(existsSync(join(dir, "2026-07.ndjson"))).toBe(false);
  });

  it("skips a damaged line instead of failing the list", async () => {
    const { dir, log } = fixture();
    log.record(ana("a.exemplo.com"));
    appendFileSync(join(dir, "2026-12.ndjson"), "{not json\n{\"host\":5}\n");
    log.record(ana("a.exemplo.com"));
    expect((await log.list({ limit: 50 })).destinations).toEqual([{ host: "a.exemplo.com", port: 443, bot: "bot-a", person: "p_ana", count: 2, lastAt: "2026-12-14T12:00:00.000Z" }]);
  });

  it("an empty log lists nothing", async () => {
    expect((await fixture().log.list({ limit: 50 }))).toEqual({ destinations: [] });
  });

  const hosts = async (log: ReturnType<typeof fixture>["log"]) => (await log.list({ limit: 50 })).destinations.map(({ host, count }) => [host, count]);
  /** Changes a line already written, in place and keeping its size: only a log that reads it again sees it. */
  const rewrite = (dir: string) => {
    const file = join(dir, "2026-12.ndjson");
    writeFileSync(file, readFileSync(file, "utf8").replace("a.exemplo.com", "z.exemplo.com"));
  };

  it("lets the server go on while it reads", async () => {
    const { log } = fixture();
    log.record(ana("a.exemplo.com"));
    const order: string[] = [];
    setImmediate(() => order.push("other work"));
    await log.list({ limit: 50 });
    order.push("listed");
    expect(order).toEqual(["other work", "listed"]);
  });

  it("reads only what was appended since the last listing", async () => {
    const { dir, log, at } = fixture();
    log.record(ana("a.exemplo.com"));
    expect(await hosts(log)).toEqual([["a.exemplo.com", 1]]);
    rewrite(dir);
    at("2026-12-14T12:05:00.000Z");
    log.record(ana("b.exemplo.com"));
    expect(await hosts(log)).toEqual([["b.exemplo.com", 1], ["a.exemplo.com", 1]]);
  });

  it("counts a line cut in half once it is whole", async () => {
    const { dir, log } = fixture();
    log.record(ana("a.exemplo.com"));
    const file = join(dir, "2026-12.ndjson");
    const line = readFileSync(file, "utf8").replace("a.exemplo.com", "b.exemplo.com");
    appendFileSync(file, line.slice(0, 20));
    expect(await hosts(log)).toEqual([["a.exemplo.com", 1]]);
    appendFileSync(file, line.slice(20));
    expect(await hosts(log)).toEqual([["b.exemplo.com", 1], ["a.exemplo.com", 1]]);
  });

  it("forgets a month removed between two listings, and reads again a file replaced or cut", async () => {
    const { dir, log, at } = fixture("2026-11-30T12:00:00.000Z");
    log.record(ana("november.exemplo.com"));
    at("2026-12-14T12:00:00.000Z");
    log.record(ana("a.exemplo.com"));
    log.record(ana("a.exemplo.com"));
    expect(await hosts(log)).toEqual([["a.exemplo.com", 2], ["november.exemplo.com", 1]]);
    rmSync(join(dir, "2026-11.ndjson"));
    expect(await hosts(log)).toEqual([["a.exemplo.com", 2]]);
    const file = join(dir, "2026-12.ndjson");
    const line = readFileSync(file, "utf8").split("\n")[0]!;
    writeFileSync(`${file}.new`, `${line.replace("a.exemplo.com", "replaced.exemplo.com")}\n`);
    renameSync(`${file}.new`, file);
    expect(await hosts(log)).toEqual([["replaced.exemplo.com", 1]]);
    writeFileSync(file, `${line}\n`);
    expect(await hosts(log)).toEqual([["a.exemplo.com", 1]]);
  });

  it("drops from the count what turned older than 90 days between two listings", async () => {
    const { log, at } = fixture("2026-09-01T00:00:00.000Z");
    log.record(ana("a.exemplo.com"));
    at("2026-09-20T00:00:00.000Z");
    log.record(ana("a.exemplo.com"));
    expect(await hosts(log)).toEqual([["a.exemplo.com", 2]]);
    at("2026-12-10T00:00:00.000Z");
    expect(await hosts(log)).toEqual([["a.exemplo.com", 1]]);
  });

  it("gives two listings at once the same answer, counting each line once", async () => {
    const { log } = fixture();
    log.record(ana("a.exemplo.com"));
    expect(await Promise.all([hosts(log), hosts(log)])).toEqual([[["a.exemplo.com", 1]], [["a.exemplo.com", 1]]]);
  });

  it("lets go of what it read after a while without a listing", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { dir, log } = fixture();
    log.record(ana("a.exemplo.com"));
    await hosts(log);
    rewrite(dir);
    vi.advanceTimersByTime(DESTINATIONS_IDLE_MS - 1);
    expect(await hosts(log)).toEqual([["a.exemplo.com", 1]]);
    vi.advanceTimersByTime(DESTINATIONS_IDLE_MS);
    expect(await hosts(log)).toEqual([["z.exemplo.com", 1]]);
  });
});

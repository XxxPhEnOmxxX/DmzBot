import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { openDestinationsLog } from "./destinations-log.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function fixture(start = "2026-12-14T12:00:00.000Z") {
  const dir = join(mkdtempSync(join(tmpdir(), "dmz-destinations-")), "agent-network");
  dirs.push(join(dir, ".."));
  let at = new Date(start);
  const log = openDestinationsLog(dir, () => at);
  return { dir, log, at: (iso: string) => { at = new Date(iso); } };
}

const ana = (host: string, port = 443, bot = "bot-a") => ({ host, port, bot, person: "p_ana" });

describe("the destinations log", () => {
  it("writes one NDJSON line per destination reached, in the month's file, 0600, with host, port, bot and who asked only", () => {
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

  it("lists each destination once, with its count and last time, from the most recent to the oldest", () => {
    const { log, at } = fixture();
    log.record(ana("a.exemplo.com"));
    at("2026-12-14T12:05:00.000Z");
    log.record(ana("b.exemplo.com", 80, "bot-b"));
    at("2026-12-14T12:10:00.000Z");
    log.record(ana("a.exemplo.com"));
    log.record({ host: "a.exemplo.com", port: 443, bot: "bot-a", person: null });
    expect(log.list({ limit: 50 })).toEqual({
      destinations: [
        { host: "a.exemplo.com", port: 443, bot: "bot-a", person: null, count: 1, lastAt: "2026-12-14T12:10:00.000Z" },
        { host: "a.exemplo.com", port: 443, bot: "bot-a", person: "p_ana", count: 2, lastAt: "2026-12-14T12:10:00.000Z" },
        { host: "b.exemplo.com", port: 80, bot: "bot-b", person: "p_ana", count: 1, lastAt: "2026-12-14T12:05:00.000Z" },
      ],
    });
  });

  it("pages with an opaque cursor until there is no next", () => {
    const { log, at } = fixture();
    for (let i = 0; i < 5; i++) {
      at(`2026-12-14T12:0${i}:00.000Z`);
      log.record(ana(`h${i}.exemplo.com`));
    }
    const first = log.list({ limit: 2 });
    expect(first.destinations.map((d) => d.host)).toEqual(["h4.exemplo.com", "h3.exemplo.com"]);
    expect(typeof first.next).toBe("string");
    const second = log.list({ cursor: first.next!, limit: 2 });
    expect(second.destinations.map((d) => d.host)).toEqual(["h2.exemplo.com", "h1.exemplo.com"]);
    const third = log.list({ cursor: second.next!, limit: 2 });
    expect(third.destinations.map((d) => d.host)).toEqual(["h0.exemplo.com"]);
    expect(third.next).toBeUndefined();
  });

  it("reads across months, and leaves out what is older than 90 days", () => {
    const { log, at } = fixture("2026-08-01T00:00:00.000Z");
    log.record(ana("old.exemplo.com"));
    at("2026-10-20T00:00:00.000Z");
    log.record(ana("kept.exemplo.com"));
    log.record(ana("old.exemplo.com"));
    at("2026-12-14T00:00:00.000Z");
    log.record(ana("new.exemplo.com"));
    expect(log.list({ limit: 50 }).destinations.map(({ host, count }) => [host, count])).toEqual([["new.exemplo.com", 1], ["old.exemplo.com", 1], ["kept.exemplo.com", 1]]);
  });

  it("prune drops the months that ended more than 90 days ago, and nothing else", () => {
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

  it("skips a damaged line instead of failing the list", () => {
    const { dir, log } = fixture();
    log.record(ana("a.exemplo.com"));
    appendFileSync(join(dir, "2026-12.ndjson"), "{not json\n{\"host\":5}\n");
    log.record(ana("a.exemplo.com"));
    expect(log.list({ limit: 50 }).destinations).toEqual([{ host: "a.exemplo.com", port: 443, bot: "bot-a", person: "p_ana", count: 2, lastAt: "2026-12-14T12:00:00.000Z" }]);
  });

  it("an empty log lists nothing", () => {
    expect(fixture().log.list({ limit: 50 })).toEqual({ destinations: [] });
  });
});

import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createPersonPreferences, type PersonPreferencesDeps } from "./person-preferences.ts";
import { removeTempDir } from "./testing/cleanup.ts";

const ANA = `p_${"a".repeat(22)}`;
const BIA = `p_${"b".repeat(22)}`;

let dataDir: string;
let zones: Record<string, string>;
let warnings: string[];
const fileOf = (person: string) => join(dataDir, "people", person, "preferences.json");
const preferences = (over: Partial<PersonPreferencesDeps> = {}) => createPersonPreferences({
  dataDir, zone: person => zones[person], hostZone: () => "UTC", channels: () => ["web"], warn: line => { warnings.push(line); }, ...over,
});
const at = (iso: string) => Date.parse(iso);
const until = (iso: string | null) => (iso === null ? null : at(iso));

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "dmz-preferences-"));
  zones = {};
  warnings = [];
});
afterEach(() => removeTempDir(dataDir));

describe("a person's quiet hours", () => {
  it.each([
    ["2026-07-01T21:59:59Z", null], ["2026-07-01T22:00:00Z", "2026-07-02T07:00:00Z"], ["2026-07-01T23:00:00Z", "2026-07-02T07:00:00Z"],
    ["2026-07-02T00:30:00Z", "2026-07-02T07:00:00Z"], ["2026-07-02T06:59:59Z", "2026-07-02T07:00:00Z"], ["2026-07-02T07:00:00Z", null],
    ["2026-07-02T08:00:00Z", null],
  ])("are 22:00 to 07:00 without a choice: %s", (now, end) => {
    expect(preferences().quietUntil(ANA, at(now))).toBe(until(end));
  });

  it("follow the person's own choice, within a day or past midnight", () => {
    const kept = preferences();
    expect(kept.save(ANA, { quiet: { from: "12:00", to: "13:30" } })).toBeNull();
    expect(kept.quietUntil(ANA, at("2026-07-01T12:15:00Z"))).toBe(at("2026-07-01T13:30:00Z"));
    expect(kept.quietUntil(ANA, at("2026-07-01T23:00:00Z"))).toBeNull();
    expect(kept.save(ANA, { quiet: { from: "20:30", to: "09:00" } })).toBeNull();
    expect(kept.quietUntil(ANA, at("2026-07-02T08:00:00Z"))).toBe(at("2026-07-02T09:00:00Z"));
    expect(kept.quietUntil(BIA, at("2026-07-02T08:00:00Z"))).toBeNull();
  });

  it("never silence once turned off, and come back as before when the choice is taken back", () => {
    const kept = preferences();
    kept.save(ANA, { quiet: "off" });
    for (const hour of ["00", "03", "12", "22", "23"]) expect(kept.quietUntil(ANA, at(`2026-07-01T${hour}:00:00Z`))).toBeNull();
    kept.save(ANA, { quiet: null });
    expect(kept.quietUntil(ANA, at("2026-07-01T23:00:00Z"))).toBe(at("2026-07-02T07:00:00Z"));
  });

  it("are told in the zone of the last visit, and in the server's without one or with one nobody knows", () => {
    const kept = preferences({ hostZone: () => "Asia/Tokyo" });
    zones[ANA] = "America/Sao_Paulo";
    expect(kept.quietUntil(ANA, at("2026-07-01T23:00:00Z"))).toBeNull();
    expect(kept.quietUntil(ANA, at("2026-07-02T02:00:00Z"))).toBe(at("2026-07-02T10:00:00Z"));
    expect(kept.quietUntil(BIA, at("2026-07-01T14:00:00Z"))).toBe(at("2026-07-01T22:00:00Z"));
    zones[BIA] = "Mars/Olympus";
    expect(kept.quietUntil(BIA, at("2026-07-01T14:00:00Z"))).toBe(at("2026-07-01T22:00:00Z"));
  });

  it("keep the clock's hours on the nights it changes", () => {
    zones[ANA] = "Europe/Lisbon";
    const kept = preferences();
    // 29 March 2026: 01:00 becomes 02:00, so the night is an hour shorter.
    expect(kept.quietUntil(ANA, at("2026-03-28T22:30:00Z"))).toBe(at("2026-03-29T06:00:00Z"));
    expect(kept.quietUntil(ANA, at("2026-03-29T06:00:00Z"))).toBeNull();
    // 25 October 2026: 02:00 becomes 01:00, so it is an hour longer.
    expect(kept.quietUntil(ANA, at("2026-10-24T21:30:00Z"))).toBe(at("2026-10-25T07:00:00Z"));
    expect(kept.quietUntil(ANA, at("2026-10-25T06:30:00Z"))).toBe(at("2026-10-25T07:00:00Z"));
  });

  it.each([{ from: "22:00", to: "22:00" }, { from: "24:00", to: "07:00" }, { from: "9:00", to: "10:00" }, { from: "22:60", to: "07:00" }])(
    "refuse hours that are not hours: %o", quiet => {
      expect(preferences().save(ANA, { quiet })).toMatch(/HH:MM/);
      expect(existsSync(fileOf(ANA))).toBe(false);
    });
});

describe("a person's preferred channel", () => {
  it("takes only a channel there is, and names the ones there are", () => {
    const kept = preferences({ channels: () => ["web", "pager"] });
    expect(kept.save(ANA, { channel: "pigeon" })).toMatch(/pigeon.*web, pager/s);
    expect(kept.read(ANA)).toEqual({});
    expect(kept.save(ANA, { channel: "pager" })).toBeNull();
    expect(kept.read(ANA)).toEqual({ channel: "pager" });
    expect(kept.save(ANA, { channel: null })).toBeNull();
    expect(kept.read(ANA)).toEqual({});
  });
});

describe("the file", () => {
  it("is the person's own, readable by nobody else, and keeps what a change does not name", () => {
    const kept = preferences();
    kept.save(ANA, { quiet: "off" });
    kept.save(ANA, { channel: "web" });
    expect(JSON.parse(readFileSync(fileOf(ANA), "utf8"))).toEqual({ quiet: "off", channel: "web" });
    if (process.platform !== "win32") expect(statSync(fileOf(ANA)).mode & 0o777).toBe(0o600);
    expect(preferences().read(ANA)).toEqual({ quiet: "off", channel: "web" });
    expect(preferences().read(BIA)).toEqual({});
  });

  it("keeps a field a newer build wrote", () => {
    mkdirSync(dirname(fileOf(ANA)), { recursive: true });
    writeFileSync(fileOf(ANA), JSON.stringify({ quiet: "off", later: 1 }));
    preferences().save(ANA, { channel: "web" });
    expect(JSON.parse(readFileSync(fileOf(ANA), "utf8"))).toEqual({ quiet: "off", later: 1, channel: "web" });
  });

  it.each(["{ not json", "", "[]", JSON.stringify({ quiet: { from: "late", to: "early" } })])(
    "counts as no choice when it cannot be read, says so once and is left alone: %s", text => {
      mkdirSync(dirname(fileOf(ANA)), { recursive: true });
      writeFileSync(fileOf(ANA), text);
      const kept = preferences();
      expect(kept.read(ANA)).toEqual({});
      expect(kept.quietUntil(ANA, at("2026-07-01T23:00:00Z"))).toBe(at("2026-07-02T07:00:00Z"));
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain("preferences.json");
      expect(kept.save(ANA, { quiet: "off" })).toMatch(/can't be read/);
      expect(readFileSync(fileOf(ANA), "utf8")).toBe(text);
    });

  it("is never looked for outside the people's folder", () => {
    const kept = preferences();
    for (const person of ["../../etc", "", "ana"]) {
      expect(() => kept.read(person)).toThrow(/person key/);
      expect(() => kept.save(person, { quiet: "off" })).toThrow(/person key/);
    }
  });
});

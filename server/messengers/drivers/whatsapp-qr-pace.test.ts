import { describe, expect, it } from "vitest";

import type { Outgoing } from "../driver.ts";
import { createPace, PACE, type PaceLimits } from "./whatsapp-qr-pace.ts";

const SECOND = 1000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE, DAY = 24 * HOUR, START = Date.UTC(2027, 0, 4, 9);

function fixture({ limits = PACE, random = 0.5, known = (_to: string) => false }: { limits?: PaceLimits; random?: number; known?: (to: string) => boolean } = {}) {
  const box = { now: START, kept: null as Buffer | null, limits, random, writes: 0 };
  const notebook = { read: () => box.kept, write: (value: Buffer) => { box.kept = value; box.writes += 1; } };
  const make = () => createPace({ notebook, limits: () => box.limits, knows: known, now: () => box.now, random: () => box.random });
  let pace = make(), count = 0;
  const message = (to: string, more: Partial<Outgoing> = {}): Outgoing => ({ conversation: to, id: `m${++count}`, reply: false, text: "x", ...more });
  /** Null when it may go now. */
  const waits = (one: Outgoing) => { const may = pace.may(one); return may.go ? null : may.afterMs; };
  return {
    box, message, waits, pace: () => pace, start: (to: string) => waits(message(to)), again: () => { pace = make(); }, pass: (ms: number) => { box.now += ms; },
    /** How many people nobody knows can be written to before the day's limit, a minute apart. */
    newOnes(prefix: string) { let sent = 0; while (sent < 50 && waits(message(`${prefix}${sent}`)) === null) { sent += 1; box.now += MINUTE; } box.now -= sent * MINUTE; return sent; },
  };
}
const OLD = { known: () => true };

describe("asking who has a phone", () => {
  const LIMITS = { ...PACE, warmDays: 1, newPerDay: 3 };

  it("counts as one more sought out, found or not, and is refused once the day is full", () => {
    const f = fixture({ limits: LIMITS });
    for (let one = 0; one < 3; one += 1) expect(f.pace().seek()).not.toBeNull();
    expect(f.pace().seek()).toBeNull();
    f.again();
    expect(f.pace().seek(), "also after a restart").toBeNull();
    expect(f.start("ana")).toBeGreaterThan(0);
    f.pass(DAY);
    expect(f.pace().seek()).not.toBeNull();
  });

  it("is what the start to whom it found counts as, and no more", () => {
    const f = fixture({ limits: { ...LIMITS, newPerDay: 2 } });
    f.pace().seek()!.found("ana");
    expect(f.pace().seek()).not.toBeNull();
    expect(f.start("ana"), "counted when asked, so the full day does not hold it").toBeNull();
  });

  // A start ordered for later is asked about at the order and sent days after, up to thirty.
  it("counts for a day only, so that starts kept for later do not go over the day's limit", () => {
    const f = fixture({ limits: LIMITS });
    for (const to of ["ana", "bo", "cy"]) f.pace().seek()!.found(to);
    f.pass(5 * DAY);
    f.again();
    expect(f.newOnes("new")).toBe(3);
    for (const to of ["ana", "bo", "cy"]) { expect(f.start(to), to).toBeGreaterThan(0); f.pass(MINUTE); }
  });

  it("leaves the one it found, once written to within the day, as one already written to", () => {
    const f = fixture({ limits: LIMITS });
    f.pace().seek()!.found("ana");
    f.pass(HOUR);
    expect(f.start("ana")).toBeNull();
    f.pass(5 * DAY);
    expect(f.newOnes("new")).toBe(3);
    expect(f.start("ana")).toBeNull();
  });

  it("counts the start it paid for from when it goes, so that the turn of the day lets no more through", () => {
    const f = fixture({ limits: LIMITS });
    for (const to of ["ana", "bo", "cy"]) f.pace().seek()!.found(to);
    f.pass(23 * HOUR);
    for (const to of ["ana", "bo", "cy"]) { expect(f.start(to), to).toBeNull(); f.pass(MINUTE); }
    f.pass(2 * HOUR);
    expect(f.newOnes("new")).toBe(0);
  });

  it("goes on with what was written down before anybody was marked as asked about", () => {
    const f = fixture({ limits: LIMITS });
    f.box.kept = Buffer.from(JSON.stringify({ v: 1, since: START, seen: START, recent: [], begun: {}, cap: { level: 0, until: null }, locked: 0 }));
    f.again();
    expect(f.start("ana")).toBeNull();
  });

  it("is refused while WhatsApp limits the account", () => {
    const f = fixture();
    f.pace().lock(START + HOUR);
    expect(f.pace().seek()).toBeNull();
    f.pass(HOUR);
    f.pace().cap({ level: 2, until: START + DAY });
    expect(f.pace().seek()).toBeNull();
  });
});

describe("what the bot starts", () => {
  it("never holds an answer, whatever is wrong with the account", () => {
    const f = fixture();
    f.start("ana");
    f.pace().lock(START + DAY);
    f.pace().cap({ level: 2, until: START + DAY });
    for (let one = 0; one < 100; one += 1) expect(f.waits(f.message("ana", { reply: true }))).toBeNull();
    const before = f.box.writes;
    f.waits(f.message("ana", { reply: true }));
    expect(f.box.writes, "an answer is not counted").toBe(before);
  });

  it.each([[0, 30 * SECOND], [0.5, 45 * SECOND], [0.999, 59_970]])("waits a time drawn between half a minute and one after the one before, whoever it goes to: %s", (random, wait) => {
    const f = fixture({ ...OLD, random });
    expect([f.start("ana"), f.start("bo")]).toEqual([null, wait]);
    f.pass(wait - 1);
    expect(f.start("bo")).toBe(1);
    f.pass(1);
    expect(f.start("bo")).toBeNull();
  });

  it("goes to one person four times an hour at most, and the others do not wait for them", () => {
    const f = fixture(OLD);
    for (let one = 0; one < 4; one += 1) { expect(f.start("ana")).toBeNull(); f.pass(MINUTE); }
    expect(f.start("ana")).toBe(56 * MINUTE);
    expect(f.start("bo")).toBeNull();
    f.pass(56 * MINUTE - 1);
    expect(f.start("ana")).toBe(1);
    f.pass(1);
    expect(f.start("ana")).toBeNull();
  });

  it("holds the next as soon as one may go, before anybody knows whether it left", () => {
    const f = fixture(OLD), one = f.message("ana");
    expect(f.waits(one)).toBeNull();
    f.again();
    expect(f.start("bo"), "the server stopped in the middle").toBe(45 * SECOND);
  });

  it("counts one message once, however many attempts it takes", () => {
    const f = fixture(OLD), one = f.message("ana");
    for (let time = 0; time < 9; time += 1) expect(f.waits(one)).toBeNull();
    for (let time = 0; time < 3; time += 1) { f.pass(MINUTE); expect(f.start("ana")).toBeNull(); }
    expect(f.waits(one), "it may not cut in front of the drawn wait").toBe(45 * SECOND);
    f.pass(MINUTE);
    expect(f.waits(one)).toBeNull();
    expect(f.start("ana"), "it counts from the last attempt, which may be the one that left").toBe(57 * MINUTE);
  });
});

describe("people it never wrote to", () => {
  it("are two on the first day and twenty from the fourteenth on", () => {
    const f = fixture(), days: number[] = [];
    for (let day = 1; day <= 16; day += 1) { days.push(f.newOnes(`d${day}-`)); f.pass(DAY); }
    expect(days[0]).toBe(2);
    expect(days.slice(13)).toEqual([20, 20, 20]);
    expect(days).toEqual([...days].sort((a, b) => a - b));
  });

  it("are not those who wrote first, nor those it wrote to already", () => {
    const wrote = new Set(["ana", "bo", "caio"]), f = fixture({ known: (to) => wrote.has(to) });
    for (const to of ["x1", "ana", "x2", "bo", "x1", "caio", "x2"]) { expect(f.start(to), to).toBeNull(); f.pass(MINUTE); }
    expect(f.start("x3")).toBeGreaterThan(20 * HOUR);
    wrote.add("x3");
    expect(f.start("x3")).toBeNull();
  });

  it("wait for the first of the day to be a day old, or for the next day of the warming up when it allows more", () => {
    const f = fixture({ limits: { ...PACE, warmDays: 1, newPerDay: 2 } });
    f.start("x1");
    f.pass(5 * HOUR);
    f.start("x2");
    f.pass(HOUR);
    expect(f.start("x3")).toBe(18 * HOUR);
    const warming = fixture({ limits: { ...PACE, warmDays: 3 } });
    warming.pass(DAY - 2 * HOUR);
    for (const to of ["x1", "x2"]) { expect(warming.start(to)).toBeNull(); warming.pass(MINUTE); }
    expect(warming.start("x3"), "the second day allows more").toBe(2 * HOUR - 2 * MINUTE);
    warming.pass(2 * HOUR);
    expect(warming.start("x3")).toBeNull();
  });

  it("start from the first day again with another account, and not with the same one paired again", () => {
    const f = fixture();
    f.waits(f.message("x"));
    f.pass(20 * DAY);
    f.again();
    expect(f.newOnes("a")).toBe(20);
    f.box.kept = null;
    f.again();
    expect(f.newOnes("b")).toBe(2);
  });
});

describe("what WhatsApp says of the account", () => {
  const warm = () => { const f = fixture(); f.waits(f.message("first")); f.pass(20 * DAY); return f; };

  it("cuts the day in half at the first warning, until it is taken back or its cycle ends", () => {
    const f = warm();
    f.pace().cap({ level: 1, until: null });
    f.again();
    expect(f.newOnes("a")).toBe(10);
    f.pass(2 * DAY);
    f.pace().cap({ level: 0, until: null });
    expect(f.newOnes("b")).toBe(20);
    f.pass(2 * DAY);
    f.pace().cap({ level: 1, until: f.box.now + DAY });
    f.pass(DAY);
    expect(f.newOnes("c")).toBe(20);
  });

  it.each(["the second warning", "a lock"])("starts nothing until the date of %s, not even to who wrote, and again after it", (what) => {
    const f = fixture(OLD), until = START + 3 * HOUR;
    if (what === "a lock") f.pace().lock(until); else f.pace().cap({ level: 2, until });
    f.again();
    expect(f.start("ana")).toBe(3 * HOUR);
    f.box.now = until - 1;
    expect(f.start("ana")).toBe(1);
    f.box.now = until;
    expect(f.start("ana")).toBeNull();
  });

  it("asks again in an hour when the second warning gives no date", () => {
    const f = fixture(OLD);
    f.pace().cap({ level: 2, until: null });
    f.pass(30 * DAY);
    expect(f.start("ana")).toBe(HOUR);
    f.pace().cap({ level: 0, until: null });
    expect(f.start("ana")).toBeNull();
  });

  it("does not shorten a lock, nor lift it with the warning", () => {
    const f = fixture(OLD);
    f.pace().lock(START + 5 * HOUR);
    f.pace().lock(START + HOUR);
    f.pace().cap({ level: 0, until: null });
    expect(f.start("ana")).toBe(5 * HOUR);
  });

  it("holds an attempt again of what went before it too", () => {
    const f = fixture(OLD), one = f.message("ana");
    expect(f.waits(one)).toBeNull();
    f.pace().lock(START + HOUR);
    expect(f.waits(one)).toBe(HOUR);
  });
});

describe("the clock and the limits", () => {
  it("frees nothing when the clock goes back, and holds nothing for longer than it would have", () => {
    const f = fixture(OLD);
    for (let one = 0; one < 4; one += 1) { f.start("ana"); f.pass(MINUTE); }
    f.box.now -= 400 * DAY;
    f.again();
    expect(f.start("ana")).toBeGreaterThanOrEqual(56 * MINUTE);
    expect(f.start("ana")).toBeLessThanOrEqual(HOUR);
    f.pass(HOUR);
    expect(f.start("ana")).toBeNull();
    const day = fixture();
    day.newOnes("a");
    day.box.now -= 3 * DAY;
    expect(day.start("b")).toBeGreaterThan(23 * HOUR);
  });

  it("takes a limit changed by the administrator at once, in both directions", () => {
    const f = fixture(OLD);
    f.start("ana");
    f.box.limits = { ...PACE, gapMs: [2 * MINUTE, 4 * MINUTE], perHour: 1 };
    expect(f.start("bo")).toBe(3 * MINUTE);
    f.pass(3 * MINUTE);
    expect(f.start("ana")).toBe(57 * MINUTE);
    f.box.limits = { ...PACE, perHour: 2 };
    expect(f.start("ana")).toBeNull();
    f.box.limits = { ...PACE, newPerDay: 0 };
    const none = fixture({ limits: { ...PACE, newPerDay: 0 } });
    expect(none.start("x")).toBeGreaterThan(0);
  });

  it("does not grow for ever", () => {
    const f = fixture({ limits: { gapMs: [SECOND, SECOND], perHour: 1000, newPerDay: 1000, warmDays: 1 } });
    for (let one = 0; one < 400; one += 1) { f.start(`person-${one}@lid`); f.pass(6 * HOUR); }
    expect(f.box.kept!.length).toBeLessThan(6_000);
  });
});

it("says what keeps the bot from starting, until when, and nothing once it is over", () => {
  const f = fixture();
  expect(f.pace().limit()).toBeNull();
  f.pace().cap({ level: 1, until: START + DAY });
  expect(f.pace().limit(), "a first warning holds nothing").toBeNull();
  f.pace().lock(START + 2 * HOUR);
  expect(f.pace().limit()).toEqual({ until: START + 2 * HOUR });
  f.pace().cap({ level: 2, until: START + HOUR });
  expect(f.pace().limit(), "the later of the two").toEqual({ until: START + 2 * HOUR });
  f.pass(2 * HOUR);
  expect(f.pace().limit()).toBeNull();
  f.pace().cap({ level: 2, until: null });
  expect(f.pace().limit()).toEqual({ until: null });
});

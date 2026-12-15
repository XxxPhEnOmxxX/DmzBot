import { describe, expect, it } from "vitest";
import { agree, CLOCK_FD_ENV, clockKicker, clockSources, createCloudClock, readClock, type ClockClocks } from "./cloud-clock.ts";
import { CLOUD_PAIRING_SKEW_S, cloudRequestSignature, createCloudRequestVerifier } from "./cloud-home.ts";
import { planOccurrence } from "./routine-catch-up.ts";

const SIX_HOURS = 6 * 3_600_000;
const START = Date.parse("2026-11-25T08:00:00Z");
const ADMIN = "https://admin.example", ACCOUNTS = "https://accounts.example", RELAY = "https://relay.example";
const secret = "S".repeat(43);

/**
 * A home and the world around it. `wall` and `mono` are the home's own clocks; `truth` is the world's. A suspend moves
 * only `truth`: the home's wall and monotonic clocks both stop, which is the case a clock-jump detector can't see.
 */
function world() {
  const state = { truth: START, wall: START, mono: 1_000, skew: {} as Record<string, number>, cached: new Set<string>(), down: new Set<string>(), asked: [] as string[] };
  const clocks: ClockClocks = { wall: () => state.wall, mono: () => state.mono };
  const fetcher = (async (input: string | URL | Request) => {
    const origin = new URL(String(input)).origin;
    state.asked.push(origin);
    if (state.down.has(origin)) throw new Error("unreachable");
    const date = new Date(state.truth + (state.skew[origin] ?? 0)).toUTCString();
    return new Response(null, { status: 200, headers: { date, ...(state.cached.has(origin) ? { age: "120" } : {}) } });
  }) as typeof fetch;
  /** Time passes for everyone. */
  const pass = (ms: number) => { state.truth += ms; state.wall += ms; state.mono += ms; };
  /** Suspended for `ms`: the world moves on, the home's clocks don't. */
  const suspend = (ms: number) => { state.truth += ms; };
  let counter = 0;
  /** The Admin signs with its own (true) clock, or with `at` (a request captured then). */
  const sign = (target = "/api/cloud/health?after=0", at = state.truth) => {
    const timestamp = String(Math.floor(at / 1000)), nonce = `nonce-${String(++counter).padStart(12, "0")}`;
    return { timestamp, nonce, signature: `v1=${cloudRequestSignature(secret, timestamp, nonce, "GET", target, "")}`, method: "GET", target, body: "" };
  };
  return { state, clocks, fetcher, pass, suspend, sign };
}

function homeClock(w: ReturnType<typeof world>) {
  const kicks: number[] = [], lines: string[] = [];
  const clock = createCloudClock({ origins: [ADMIN, ACCOUNTS, RELAY], fetch: w.fetcher, clocks: w.clocks, kick: () => kicks.push(w.state.truth), log: (line) => lines.push(line), skewS: CLOUD_PAIRING_SKEW_S });
  const verifier = (tolerant: boolean) => createCloudRequestVerifier({ secret, now: w.clocks.wall, mono: w.clocks.mono, clock, tolerant });
  return { clock, kicks, lines, health: verifier(true), pairing: verifier(false) };
}

describe("reading a clock from the outside", () => {
  it("asks the Admin first, then its own hosts, each host once", () => {
    expect(clockSources("https://admin.example/", ["https://one.example", "https://two.example"])).toEqual(["https://admin.example", "https://one.example", "https://two.example"]);
    expect(clockSources("https://one.example", ["https://one.example", "https://two.example"])).toEqual(["https://one.example", "https://two.example"]);
  });

  it("takes an answer's Date, and refuses a cached one, a slow one and one without a Date", async () => {
    const w = world();
    w.state.skew[ADMIN] = SIX_HOURS;
    expect(Math.abs((await readClock(ADMIN, w.fetcher, w.clocks))!.offsetMs - SIX_HOURS)).toBeLessThanOrEqual(500);
    w.state.cached.add(ADMIN);
    expect(await readClock(ADMIN, w.fetcher, w.clocks)).toBeNull();
    const slow = (async () => { w.state.mono += 10_000; return new Response(null, { headers: { date: new Date(w.state.truth).toUTCString() } }); }) as typeof fetch;
    expect(await readClock(ADMIN, slow, w.clocks)).toBeNull();
    expect(await readClock(ADMIN, (async () => new Response(null)) as typeof fetch, w.clocks)).toBeNull();
    expect(await readClock(ADMIN, (async () => { throw new Error("down"); }) as typeof fetch, w.clocks)).toBeNull();
  });

  it("agrees on the largest group of two or more answers within a few seconds of each other, which must hold the Admin's", () => {
    const at = (origin: string, offsetMs: number) => ({ origin, offsetMs, tripMs: 50 });
    expect(agree([at(ADMIN, SIX_HOURS)]).state).toBe("too-few");
    expect(agree([at(ADMIN, SIX_HOURS), at(ACCOUNTS, 0)]).state).toBe("disagree");
    expect(agree([at(ADMIN, SIX_HOURS), at(ACCOUNTS, SIX_HOURS + 2_000)])).toMatchObject({ state: "agreed", offsetMs: SIX_HOURS + 1_000 });
    // One host with a wrong clock is outvoted, not a veto.
    expect(agree([at(ADMIN, SIX_HOURS), at(ACCOUNTS, SIX_HOURS), at(RELAY, 0)], ADMIN)).toMatchObject({ state: "agreed", offsetMs: SIX_HOURS, readings: [at(ADMIN, SIX_HOURS), at(ACCOUNTS, SIX_HOURS)] });
    // Two hosts that are not the Admin never move the clock away from the Admin's time.
    expect(agree([at(ADMIN, 0), at(ACCOUNTS, SIX_HOURS), at(RELAY, SIX_HOURS)], ADMIN).state).toBe("disagree");
    // Two groups as large, each with the Admin's answer, saying different times: nothing.
    expect(agree([at(ACCOUNTS, -2_500), at(ADMIN, 0), at(RELAY, 2_500)], ADMIN).state).toBe("disagree");
  });
});

describe("a home a resume left behind, with no jump to notice", () => {
  it("is measured from the Admin's first signed read, keeps answering its health reads, and asks the supervisor to set the clock", async () => {
    const w = world(), home = homeClock(w);
    expect(home.health.verify(w.sign())).toEqual({ ok: true });
    w.suspend(SIX_HOURS + 60_000);
    w.pass(5_000);
    // The first read after the resume is still refused (nothing measured yet), and starts the measurement.
    expect(home.health.verify(w.sign())).toMatchObject({ ok: false, error: "stale_request" });
    await home.clock.check();
    expect(home.kicks).toHaveLength(1);
    expect(Math.abs(home.clock.report().errorMs! - (SIX_HOURS + 60_000))).toBeLessThanOrEqual(1_000);
    expect(home.clock.report().measuredAt).toBeGreaterThan(START + SIX_HOURS);
    // Then the Admin's reads pass while the clock is wrong; pairing never does.
    w.pass(60_000);
    expect(home.health.verify(w.sign())).toEqual({ ok: true });
    expect(home.pairing.verify(w.sign())).toMatchObject({ ok: false, error: "stale_request" });
    // A request signed six hours ago fits the wrong clock, and is refused now that the true time is known, by every route.
    expect(home.health.verify(w.sign(undefined, START + 60_000))).toMatchObject({ ok: false, error: "stale_request" });
    expect(home.pairing.verify(w.sign(undefined, START + 60_000))).toMatchObject({ ok: false, error: "stale_request" });
  });

  it("forgets no nonce when the clock is set forward: a read let through just before can't be replayed just after", async () => {
    const w = world(), home = homeClock(w);
    w.suspend(SIX_HOURS);
    home.health.verify(w.sign());
    await home.clock.check();
    const read = w.sign();
    expect(home.health.verify(read)).toEqual({ ok: true });
    w.state.wall += SIX_HOURS;
    w.pass(1_000);
    expect(home.health.verify(read)).toMatchObject({ ok: false, error: "replayed_request" });
  });
});

describe("after the clock is set forward six hours", () => {
  it("each routine runs once, its newest occurrence, and the ones before close on one counted row", () => {
    const hourly = { type: "interval" as const, everyMinutes: 60, anchorAt: START };
    const plan = planOccurrence({ schedule: hourly, nextRunAt: START + 60 * 60_000 }, START + SIX_HOURS + 30_000, true);
    expect(plan).toMatchObject({ scheduledFor: START + SIX_HOURS, count: 6, late: true });
    expect(plan.older).toMatchObject({ count: 5, scheduledFor: START + 60 * 60_000, fields: { status: "missed" } });
    const daily = planOccurrence({ schedule: { type: "cron", expression: "0 9 * * *", timeZone: "UTC" }, nextRunAt: Date.parse("2026-11-25T09:00:00Z") }, Date.parse("2026-11-25T14:00:00Z"), true);
    expect(daily).toMatchObject({ scheduledFor: Date.parse("2026-11-25T09:00:00Z"), count: 1, late: true });
    expect(daily.older).toBeUndefined();
  });
});

describe("the supervisor's side of the machine", () => {
  it("hands the server a pipe only through its own variable, taken out of the environment, and never a stray descriptor", () => {
    const env: NodeJS.ProcessEnv = { [CLOCK_FD_ENV]: "2" };
    expect(clockKicker(env)).toBeNull();
    expect(env[CLOCK_FD_ENV]).toBeUndefined();
    expect(clockKicker({})).toBeNull();
  });
});


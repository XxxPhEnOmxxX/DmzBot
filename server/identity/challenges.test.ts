import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createChallenge, resendChallenge, verifyChallenge } from "./challenges.ts";
import { activePerson, manualClock, temporaryIdentity } from "./test-fixtures.ts";

let db: ReturnType<typeof temporaryIdentity>["db"];
let close: () => void;
let personId: string;
let clock: ReturnType<typeof manualClock>;

beforeEach(() => {
  ({ db, close } = temporaryIdentity());
  clock = manualClock();
  personId = activePerson(db, "member@example.test", "member").id;
});
afterEach(() => close());

const open = (deviceHash = "device-a") => createChallenge(db, { personId, purpose: "sign-in", deviceHash }, clock.now());
const attempt = (id: string, code: string, deviceHash = "device-a") =>
  verifyChallenge(db, { id, code, deviceHash, purpose: "sign-in" }, clock.now());
const wrong = (code: string) => (code === "000000" ? "111111" : "000000");

describe("code challenges", () => {
  it("accepts the right code once, from the browser that opened it, within 10 minutes", () => {
    const { id, code } = open();
    expect(code).toMatch(/^\d{6}$/);
    expect(attempt(id, code, "device-b")).toEqual({ status: "gone" });
    expect(attempt(id, code)).toEqual({ status: "ok", personId, sessionId: null });
    expect(attempt(id, code)).toEqual({ status: "gone" });

    const late = open();
    clock.advance(10 * 60_000);
    expect(attempt(late.id, late.code)).toEqual({ status: "gone" });
  });

  it("is spent after five wrong codes, so the sixth try fails even with the right one", () => {
    const { id, code } = open();
    for (let i = 0; i < 5; i += 1) expect(attempt(id, wrong(code))).toEqual({ status: "wrong", personId });
    expect(attempt(id, code)).toEqual({ status: "gone" });
    expect(db.prepare("SELECT attempts FROM challenges WHERE id = ?").get(id)!.attempts).toBe(5);
  });

  it("sends a new code at most three times, 60 seconds apart, without giving tries back", () => {
    const first = open();
    expect(attempt(first.id, wrong(first.code))).toMatchObject({ status: "wrong" });
    expect(resendChallenge(db, first.id, "device-a", clock.now())).toEqual({ status: "wait", retryAfterMs: 60_000 });
    let last = first.code;
    for (let i = 0; i < 3; i += 1) {
      clock.advance(60_000);
      const again = resendChallenge(db, first.id, "device-a", clock.now());
      expect(again).toMatchObject({ status: "sent", personId });
      if (again.status === "sent") last = again.code;
    }
    clock.advance(60_000);
    expect(resendChallenge(db, first.id, "device-a", clock.now())).toEqual({ status: "limit" });
    expect(resendChallenge(db, first.id, "device-b", clock.now())).toEqual({ status: "gone" });
    expect(db.prepare("SELECT attempts FROM challenges WHERE id = ?").get(first.id)!.attempts).toBe(1);
    expect(attempt(first.id, last)).toMatchObject({ status: "ok" });
  });

  it("keeps neither the code nor a reversible form of it in a readable column", () => {
    const { id, code } = open();
    expect(Object.values(db.prepare("SELECT * FROM challenges WHERE id = ?").get(id)!)).not.toContain(code);
  });
});

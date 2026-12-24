import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { hashPassword } from "./password.ts";
import { changePerson, getPerson, setLanguage } from "./people.ts";
import { createIdentityGate } from "./sessions.ts";
import { createSignIn, type Client } from "./sign-in.ts";
import { activePerson, manualClock, recordingMail, temporaryIdentity } from "./test-fixtures.ts";

const PASSWORD = "synthetic horse battery staple";
let hash: string;
let db: ReturnType<typeof temporaryIdentity>["db"];
let close: () => void;
let clock: ReturnType<typeof manualClock>;
let mail: ReturnType<typeof recordingMail>;
let service: ReturnType<typeof createSignIn>;

beforeAll(async () => { hash = await hashPassword(PASSWORD); });
beforeEach(() => {
  ({ db, close } = temporaryIdentity());
  clock = manualClock();
  mail = recordingMail();
  service = createSignIn({ db, mail, serverName: () => "Test server", publicUrl: "https://dmz.example.test", now: clock.now });
  activePerson(db, "owner@example.test", "owner", hash);
  activePerson(db, "admin@example.test", "admin", hash);
  activePerson(db, "member@example.test", "member", hash);
});
afterEach(() => close());

const client = (extra: Partial<Client> = {}): Client => ({ origin: "203.0.113.7", userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/140.0", ...extra });
const enter = (email: string, password = PASSWORD, from = client()) => service.signIn({ email, password }, from);
const kinds = () => mail.sent.map((sent) => sent.kind);
const codeSent = () => /\b\d{6}\b/.exec(mail.sent.filter((sent) => sent.kind === "code").at(-1)!.text)![0];
const person = (email: string) => String(db.prepare("SELECT id FROM people WHERE email = ?").get(email)!.id);
const failures = () => Number(db.prepare("SELECT coalesce(max(failures), 0) AS n FROM throttles WHERE key LIKE 'account:%'").get()!.n);

describe("signing in with a password", () => {
  it("leaves the account's language alone, whatever the browser shows", async () => {
    setLanguage(db, person("member@example.test"), "pt-br");
    await service.signIn({ email: "member@example.test", password: PASSWORD, language: "en" } as never, client());
    expect(getPerson(db, person("member@example.test"))!.language).toBe("pt-br");
  }, 60_000);

  it("writes an automatic account's code in the server's language, else in English", async () => {
    const subjects: string[] = [];
    for (const language of ["pt-br", undefined]) {
      const sent = recordingMail();
      const signIn = createSignIn({ db, mail: sent, serverName: () => "Test server", publicUrl: "https://dmz.example.test", now: clock.now, language: () => language });
      await signIn.signIn({ email: "owner@example.test", password: PASSWORD }, client());
      subjects.push(sent.sent.find((one) => one.kind === "code")!.text);
    }
    expect(subjects[0]).toContain("código");
    expect(subjects[1]).toContain("code");
    expect(subjects[1]).not.toContain("código");
  }, 60_000);

  it("answers an unknown address, a wrong password, a disabled and a locked account alike, in like time", async () => {
    changePerson(db, "cli", person("member@example.test"), { state: "disabled" }, clock.now());
    for (let i = 0; i < 10; i += 1) {
      clock.advance(70_000);
      await enter("owner@example.test", "wrong password here");
    }
    const timed = async (email: string, password: string) => {
      const started = performance.now();
      const result = await enter(email, password, client({ origin: "198.51.100.1" }));
      return { result, ms: performance.now() - started };
    };
    const cases = [
      await timed("nobody@example.test", PASSWORD),
      await timed("admin@example.test", "wrong password here"),
      await timed("member@example.test", PASSWORD),
      await timed("owner@example.test", PASSWORD),
    ];
    for (const found of cases) expect(found.result).toEqual({ status: "refused" });
    const times = cases.map((found) => found.ms);
    expect(Math.min(...times)).toBeGreaterThan(Math.max(...times) * 0.3);
    expect(db.prepare("SELECT count(*) AS n FROM sessions").get()!.n).toBe(0);
  }, 60_000);

  it("mails one unlock link when the account locks, and none for an address without an account", async () => {
    for (let i = 0; i < 11; i += 1) {
      clock.advance(70_000);
      await enter("member@example.test", "wrong password here");
    }
    expect(kinds()).toEqual(["locked"]);
    expect(mail.sent[0]!.text).toContain("https://dmz.example.test/desbloquear#");
  }, 60_000);

  it("opens a session without a code, records the device and alerts only for a new one", async () => {
    const first = await enter("member@example.test");
    if (first.status !== "done") throw new Error(first.status);
    expect(createIdentityGate(db, clock.now).session(first.session.token)?.record.email).toBe("member@example.test");
    expect(kinds()).toEqual(["new-device"]);
    expect(mail.sent[0]!.text).toContain("https://dmz.example.test/redefinir");

    const again = await enter("member@example.test", PASSWORD, client({ deviceToken: first.deviceToken }));
    expect(again).toMatchObject({ status: "done", deviceToken: first.deviceToken });
    expect(kinds()).toEqual(["new-device"]);
  });

  it("opens a challenge and no session when a code is required, and the right code then opens it", async () => {
    const asked = await enter("admin@example.test");
    if (asked.status !== "code") throw new Error(asked.status);
    expect(asked.email).toBe("a•••@example.test");
    expect(kinds()).toEqual(["code"]);
    expect(db.prepare("SELECT count(*) AS n FROM sessions").get()!.n).toBe(0);

    const elsewhere = service.code({ challengeId: asked.challengeId, code: codeSent() }, client({ deviceToken: "another-browser" }));
    expect(elsewhere).toEqual({ status: "expired" });

    const done = service.code({ challengeId: asked.challengeId, code: codeSent() }, client({ deviceToken: asked.deviceToken }));
    if (done.status !== "done") throw new Error(done.status);
    expect(createIdentityGate(db, clock.now).session(done.session.token)?.principal.permissions.has("server.manage")).toBe(true);
    expect(kinds()).toEqual(["code", "new-device"]);
    expect(db.prepare("SELECT verified FROM sessions").get()!.verified).toBe(1);
  });

  it("counts wrong codes against the account and ends the challenge after five", async () => {
    const asked = await enter("admin@example.test");
    if (asked.status !== "code") throw new Error(asked.status);
    const from = client({ deviceToken: asked.deviceToken });
    const code = codeSent();
    const bad = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i += 1) {
      clock.advance(60_000);
      expect(service.code({ challengeId: asked.challengeId, code: bad }, from)).toEqual({ status: "refused" });
    }
    expect(failures()).toBe(5);
    clock.advance(60_000);
    expect(service.code({ challengeId: asked.challengeId, code }, from)).toEqual({ status: "expired" });
  });

  it("does not open a session for someone disabled between the password and the code", async () => {
    const asked = await enter("admin@example.test");
    if (asked.status !== "code") throw new Error(asked.status);
    const code = codeSent();
    db.prepare("UPDATE people SET state = 'disabled' WHERE email = 'admin@example.test'").run();
    expect(service.code({ challengeId: asked.challengeId, code }, client({ deviceToken: asked.deviceToken }))).toEqual({ status: "expired" });
    expect(db.prepare("SELECT count(*) AS n FROM sessions").get()!.n).toBe(0);
  });

  it("audits refused entries and every code, with the person and address prefix but never what was typed", async () => {
    const events = () => db.prepare("SELECT event, target, ip_prefix FROM audit WHERE event NOT LIKE 'person.%' ORDER BY seq").all()
      .map((row) => ({ ...row }));
    const refused = (target: string | null) => ({ event: "signin.refused", target, ip_prefix: "203.0.113.0/24" });
    changePerson(db, "cli", person("member@example.test"), { state: "disabled" }, clock.now());
    await enter("admin@example.test", "wrong password here");
    await enter("my secret typed as address");
    await enter("member@example.test");
    expect(events()).toEqual([refused(person("admin@example.test")), refused(null), refused(person("member@example.test"))]);

    db.prepare("DELETE FROM audit").run();
    const asked = await enter("admin@example.test");
    if (asked.status !== "code") throw new Error(asked.status);
    const from = client({ deviceToken: asked.deviceToken });
    const first = codeSent();
    clock.advance(60_000);
    expect(await service.resend(asked.challengeId, from)).toEqual({ status: "sent" });
    const code = codeSent();
    service.code({ challengeId: asked.challengeId, code: code === "000000" ? "111111" : "000000" }, from);
    expect(service.code({ challengeId: asked.challengeId, code }, from).status).toBe("done");
    const admin = person("admin@example.test");
    expect(events().filter((row) => row.event !== "session.created")).toEqual(["code.sent", "code.resent", "code.refused", "code.accepted"]
      .map((event) => ({ event, target: admin, ip_prefix: "203.0.113.0/24" })));
    const written = JSON.stringify(db.prepare("SELECT * FROM audit").all());
    for (const secret of [first, code, "my secret typed", "@example.test", PASSWORD]) expect(written).not.toContain(`"${secret}"`);
    expect(written).not.toContain("@example.test");
  }, 60_000);

  it("writes nothing for a try refused by the wait or by a blocked origin", async () => {
    const count = () => Number(db.prepare("SELECT count(*) AS n FROM audit WHERE event = 'signin.refused'").get()!.n);
    for (let i = 0; i < 3; i += 1) await enter("member@example.test", "wrong password here");
    expect(count()).toBe(3);
    await enter("member@example.test", "wrong password here");
    const { recordFailure } = await import("./throttle.ts");
    for (let i = 0; i < 30; i += 1) recordFailure(db, { origin: "198.51.100.1" }, clock.now());
    await enter("member@example.test", PASSWORD, client({ origin: "198.51.100.1" }));
    expect(count()).toBe(3);
  }, 60_000);

  it("takes one try per account at a time, so parallel guesses meet the wait", async () => {
    for (let i = 0; i < 3; i += 1) {
      clock.advance(60_000);
      await enter("member@example.test", "wrong password here");
    }
    clock.advance(60_000);
    const results = await Promise.all(["wrong password here", PASSWORD, PASSWORD].map((password) => enter("member@example.test", password)));
    // The first failed and doubled the wait, so the right password behind it has to wait too.
    expect(results.map((result) => result.status)).toEqual(["refused", "refused", "refused"]);
    expect(failures()).toBe(4);
  }, 60_000);

  it("refuses at once when too many tries already wait for one account", async () => {
    const results = await Promise.all(Array.from({ length: 8 }, () => enter("nobody@example.test", PASSWORD)));
    expect(results.every((result) => result.status === "refused")).toBe(true);
    expect(failures()).toBeLessThanOrEqual(5);
  }, 60_000);

  it("blocks an origin after 30 failures, whatever the account", async () => {
    const { recordFailure } = await import("./throttle.ts");
    for (let i = 0; i < 30; i += 1) recordFailure(db, { origin: "203.0.113.7" }, clock.now());
    expect(await enter("member@example.test")).toEqual({ status: "throttled", retryAfterSeconds: 900 });
  });
});

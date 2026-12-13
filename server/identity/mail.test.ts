// Every address, password and code here is made up for the test.
import { describe, expect, it } from "vitest";

import { createMailQueue, maskEmail, type Mailer, type SentMail } from "./mail.ts";

const PASSWORD = "p@ss word/1+2";
const mail = { kind: "code", to: "ana.souza@example.test", subject: "Code", text: "123456", html: "<p>123456</p>" };

function setup(fail: (attempt: number) => Error | null = () => null) {
  let clock = 1_000_000;
  let attempts = 0;
  const sent: SentMail[] = [];
  const logs: string[] = [];
  const waits: number[] = [];
  const mailer: Mailer = () => Promise.resolve({
    from: "DmzBot <bot@example.test>",
    secrets: [PASSWORD, "smtp-user"],
    transport: {
      sendMail: async (message) => {
        attempts += 1;
        const error = fail(attempts);
        if (error) throw error;
        sent.push(message as SentMail);
      },
    },
  });
  const queue = createMailQueue({
    mailer,
    now: () => clock,
    wait: async (ms) => { waits.push(ms); clock += ms; },
    log: (line) => logs.push(line),
  });
  return { queue, sent, logs, waits, attempts: () => attempts, clock: () => clock };
}

describe("mail queue", () => {
  it("sends the message with the sender's address", async () => {
    const box = setup();
    expect(await box.queue.send(mail)).toEqual({ ok: true });
    expect(box.sent).toEqual([{ from: "DmzBot <bot@example.test>", to: mail.to, subject: "Code", text: "123456", html: "<p>123456</p>" }]);
    expect(box.queue.status()).toEqual({ lastSentAt: box.clock(), lastError: null });
  });

  it("tries again, waiting longer each time", async () => {
    const box = setup((attempt) => (attempt < 3 ? new Error("greylisted") : null));
    expect(await box.queue.send(mail)).toEqual({ ok: true });
    expect(box.attempts()).toBe(3);
    expect(box.waits).toHaveLength(2);
    expect(box.waits[1]!).toBeGreaterThan(box.waits[0]!);
  });

  it("gives up after three attempts", async () => {
    const box = setup(() => new Error("connection refused"));
    expect(await box.queue.send(mail)).toEqual({ ok: false, error: "connection refused" });
    expect(box.attempts()).toBe(3);
    expect(box.queue.status().lastError).toBe("connection refused");
    expect(box.sent).toEqual([]);
  });

  it("never sends a message after it has expired", async () => {
    const box = setup(() => new Error("try later"));
    expect(await box.queue.send({ ...mail, expiresAt: box.clock() })).toEqual({ ok: false, error: "expired before it could be sent" });
    expect(box.attempts()).toBe(0);
    // Expires while waiting for the second attempt.
    const late = await box.queue.send({ ...mail, expiresAt: box.clock() + 1 });
    expect(late.ok).toBe(false);
    expect(box.attempts()).toBe(1);
  });

  it.each([
    ["a line break in the recipient", { to: "a@example.test\r\nBcc: b@example.test" }],
    ["two recipients", { to: "a@example.test, b@example.test" }],
    ["a line break in the subject", { subject: "Code\nBcc: b@example.test" }],
  ])("refuses %s", async (_label, change) => {
    const box = setup();
    expect(await box.queue.send({ ...mail, ...change })).toEqual({ ok: false, error: "the address or subject is not valid" });
    expect(box.attempts()).toBe(0);
  });

  it("refuses a sender with a line break", async () => {
    const queue = createMailQueue({
      mailer: () => Promise.resolve({ from: "x@example.test\r\nBcc: b@example.test", secrets: [], transport: { sendMail: async () => { throw new Error("must not send"); } } }),
      log: () => {},
    });
    expect(await queue.send(mail)).toEqual({ ok: false, error: "the address or subject is not valid" });
  });

  it("says so when no mail server is set", async () => {
    const queue = createMailQueue({ mailer: () => Promise.resolve(null), log: () => {} });
    expect(await queue.send(mail)).toEqual({ ok: false, error: "no mail server is configured" });
  });

  it("keeps the SMTP password and user out of errors and logs, however the library quotes them", async () => {
    const plain = Buffer.from(`\0smtp-user\0${PASSWORD}`).toString("base64");
    const box = setup(() => new Error(
      `535 auth failed for smtp-user with ${PASSWORD} at smtps://smtp-user:${encodeURIComponent(PASSWORD)}@mail.example.test:465`
      + ` AUTH PLAIN ${plain} LOGIN ${Buffer.from(PASSWORD).toString("base64")} rcpt ${mail.to}`,
    ));
    const result = await box.queue.send(mail);
    const seen = JSON.stringify([result, box.logs, box.queue.status()]);
    for (const secret of [PASSWORD, encodeURIComponent(PASSWORD), plain, Buffer.from(PASSWORD).toString("base64"), "smtp-user", mail.to]) {
      expect(seen).not.toContain(secret);
    }
    expect(seen).toContain("535 auth failed");
  });

  it("logs who by a masked address only, and never the body", async () => {
    const box = setup(() => new Error("down"));
    await box.queue.send(mail);
    expect(box.logs.join("\n")).toContain("a•••@example.test");
    expect(box.logs.join("\n")).not.toContain("ana.souza");
    expect(box.logs.join("\n")).not.toContain("123456");
    expect(maskEmail("not-an-address")).toBe("•••");
  });

  it("refuses more than it can hold", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const queue = createMailQueue({
      mailer: () => Promise.resolve({ from: "bot@example.test", secrets: [], transport: { sendMail: () => gate } }),
      log: () => {},
    });
    const held = Array.from({ length: 200 }, () => queue.send(mail));
    expect(await queue.send(mail)).toEqual({ ok: false, error: "too many messages are waiting" });
    release();
    expect((await Promise.all(held)).every((result) => result.ok)).toBe(true);
  });
});

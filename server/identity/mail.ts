// The outgoing mail of server mode: up to three tries with a growing wait, nothing sent after it has expired, and no
// password or whole address in an error or a log line.
import type { MailMessage } from "../sign-in-mail.ts";

const TRIES_WAIT_MS = [2_000, 10_000];
const MAX_SENDING = 4;
const MAX_HELD = 200;
const MAX_ERROR = 300;
const RECIPIENT = /^[^\s,;<>()"@]+@[^\s,;<>()"@]+$/;

export interface SentMail extends MailMessage {
  html: string;
}

/** What it takes to send now: null while no mail server is set. */
export type Mailer = () => Promise<{
  from: string;
  /** Never to be repeated in an error or a log. */
  secrets: string[];
  transport: { sendMail(message: SentMail): Promise<unknown> };
} | null>;

export interface OutgoingMail {
  /** Which message this is, for the log. */
  kind: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  /** The code or link inside is dead from this moment, so the message is not worth sending. */
  expiresAt?: number;
}

export type MailResult = { ok: true } | { ok: false; error: string };

export interface MailQueue {
  /** Resolves once the message is sent or given up on; it never rejects. */
  send(mail: OutgoingMail): Promise<MailResult>;
  /** For a message someone is waiting on: false when its first try failed within `ceilingMs`, and then it is not tried
   * again. True once sent, or when the ceiling passed and it is still on its way. */
  sendAwaited(mail: OutgoingMail, ceilingMs: number): Promise<boolean>;
  status(): { lastSentAt: number | null; lastError: string | null };
}

/** `a•••@empresa.com`, as the sign-in screen and the logs show an address. */
export function maskEmail(address: string): string {
  const at = address.lastIndexOf("@");
  return at > 0 ? `${[...address][0]}•••${address.slice(at)}` : "•••";
}

/** A mail library's error can quote the URL, the AUTH line and the recipient. */
function safeError(error: unknown, secrets: string[]): string {
  let text = error instanceof Error ? error.message : String(error);
  const [password = "", user = ""] = secrets;
  const forms = [
    ...secrets,
    ...secrets.map(encodeURIComponent),
    ...secrets.map((secret) => Buffer.from(secret).toString("base64")),
    ...[`\0${user}\0${password}`, `${user}\0${user}\0${password}`].map((plain) => Buffer.from(plain).toString("base64")),
  ];
  // Longest first, so a secret inside another form does not leave the rest of it behind.
  for (const form of forms.filter((value) => value.length > 2).sort((a, b) => b.length - a.length)) text = text.split(form).join("•••");
  return text
    .replace(/(smtps?:\/\/)[^\s/]*@/gi, "$1•••@")
    .replace(/[^\s<>()"',;:]+@[^\s<>()"',;:]+/g, maskEmail)
    .replace(/[\r\n]+/g, " ")
    .slice(0, MAX_ERROR);
}

const oneLine = (value: string) => !/[\r\n\0]/.test(value);

export function createMailQueue(options: {
  mailer: Mailer;
  now?: () => number;
  wait?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
}): MailQueue {
  const now = options.now ?? Date.now;
  const wait = options.wait ?? ((ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms).unref(); }));
  const log = options.log ?? ((line: string) => console.warn(line));
  const status = { lastSentAt: null as number | null, lastError: null as string | null };
  let held = 0;
  let sending = 0;
  const turns: Array<() => void> = [];

  /** One try, holding one of the connections only while it runs. */
  async function attempt(mail: OutgoingMail): Promise<{ done: MailResult } | { retry: string }> {
    if (sending >= MAX_SENDING) await new Promise<void>((resolve) => turns.push(resolve));
    else sending += 1;
    let secrets: string[] = [];
    try {
      if (mail.expiresAt !== undefined && mail.expiresAt <= now()) return { done: { ok: false, error: "expired before it could be sent" } };
      const sender = await options.mailer();
      if (!sender) return { done: { ok: false, error: "no mail server is configured" } };
      if (!oneLine(sender.from)) return { done: { ok: false, error: "the address or subject is not valid" } };
      secrets = sender.secrets;
      await sender.transport.sendMail({ from: sender.from, to: mail.to, subject: mail.subject, text: mail.text, html: mail.html });
      return { done: { ok: true } };
    } catch (error) {
      return { retry: safeError(error, secrets) };
    } finally {
      const next = turns.shift();
      if (next) next();
      else sending -= 1;
    }
  }

  /** `first` hears how the first try went, and answers true to give the message up. */
  async function deliver(mail: OutgoingMail, first?: (sent: boolean) => boolean): Promise<MailResult> {
    for (let tried = 0; ; tried += 1) {
      const outcome = await attempt(mail);
      const gaveUp = tried === 0 && first?.("done" in outcome && outcome.done.ok) === true;
      if ("done" in outcome) return outcome.done;
      const pause = gaveUp ? undefined : TRIES_WAIT_MS[tried];
      if (pause === undefined) return { ok: false, error: outcome.retry };
      await wait(pause);
    }
  }

  async function send(mail: OutgoingMail, first?: (sent: boolean) => boolean): Promise<MailResult> {
    if (!RECIPIENT.test(mail.to) || !oneLine(mail.subject)) return { ok: false, error: "the address or subject is not valid" };
    if (held >= MAX_HELD) return { ok: false, error: "too many messages are waiting" };
    held += 1;
    try {
      const result = await deliver(mail, first);
      if (result.ok) {
        status.lastSentAt = now();
        status.lastError = null;
      } else {
        status.lastError = result.error;
        log(`identity mail: ${mail.kind} to ${maskEmail(mail.to)} was not sent: ${result.error}`);
      }
      return result;
    } finally {
      held -= 1;
    }
  }

  return {
    send: (mail) => send(mail),
    sendAwaited(mail, ceilingMs) {
      return new Promise((resolve) => {
        let waiting = true;
        const answer = (sent: boolean) => {
          if (!waiting) return false;
          waiting = false;
          clearTimeout(timer);
          resolve(sent);
          return !sent;
        };
        const timer = setTimeout(() => answer(true), ceilingMs);
        // A message refused before its first try never reaches `answer` but by the result.
        void send(mail, answer).then((result) => answer(result.ok));
      });
    },
    status: () => ({ ...status }),
  };
}

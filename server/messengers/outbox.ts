// The one way out: what leaves is a row, checked again when it goes (gate.ts), made to fit (convert.ts) and signed, one
// at a time in each conversation (ADR 0035). Security invariants: nothing else hands a message to a connection
// (core.guard.test.ts); the content is sealed while it waits and gone once it is settled; the log never has it.
import { randomUUID } from "node:crypto";

import { WINDOW_HELD_DAYS, type StartWay } from "../../shared/messengers.ts";
import { redactSecretsInText } from "../redact.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import { convert, type ConvertLine, type OutFile, type Piece } from "./convert.ts";
import type { MessengerDb } from "./db.ts";
import type { MessengerAbilities, MessengerConnection, OutMedia, Outgoing, RefusedSend, Sent } from "./driver.ts";
import { answers, type Gate, type Kept, type Leaving, type Purpose } from "./gate.ts";
import { openUntil } from "./reply-window.ts";
import { inHours, type StartWait } from "./starts.ts";
import { numberingOf } from "./group-moves.ts";
import { createHeld, type HeldWhy } from "./held.ts";

export interface OutItem extends Omit<Leaving, "answering" | "written" | "message"> {
  /** The key of the message it answers; null: of none. A notice that does not say is about the last one received. */
  answering?: string | null;
  /** What a message of the server itself is, so that how it ended is known for what it was. */
  about?: "presentation" | "presentation-acts" | "initiative";
  text?: string;
  files?: readonly OutFile[];
  choices?: readonly string[];
  /** The service's id of the message it answers, for who reads there to tell whose it is. */
  quotes?: string;
  /** The person who wrote it, whose name goes in place of the bot's (sign.ts). */
  signed?: string;
  /** The message of the web it is. */
  from?: { thread: string; message: string };
  /** What a bot starts has its turn no sooner. */
  waitsUntil?: number;
  /** The hour someone chose for it: its day of waiting counts from there. */
  askedFor?: number;
}

/** `too-many`: six tries. `paced`: a day waiting for its turn. `in-doubt`: it may have arrived, and sending again could double it. `no-file`: it is gone. */
export type Undelivered = Kept | StartWait | RefusedSend | "window-late" | "window-no-reminder" | "window-closed" | "too-many" | "paced" | "in-doubt" | "no-file" | "unreadable" | "closed";
export interface Outcome { id: string; conversation: string; purpose: Purpose; thread?: string; message?: string; state: "sent" | "failed"; why?: Undelivered }

export interface OutboxDeps {
  store: Pick<MessengerDb, "db" | "transaction" | "seal" | "open" | "refOf">;
  gate: Gate;
  service(channel: string): { can: MessengerAbilities };
  /** Null while the channel is not on. */
  connectionOf(channel: string): MessengerConnection | null;
  signatureOf(channel: string, bot: string): string | null;
  /** Where the person sees this conversation on the web; null when the server has no address to give. */
  webOf(item: Leaving & Pick<OutItem, "from">): string | null;
  /** What opens a file from its start; null when it is no longer there. */
  fileOf(ref: string, bot: string | undefined): (() => AsyncIterable<Uint8Array>) | null;
  /** A recording as a voice note; null when it cannot be one, and it goes as it is. */
  voiceOf?(file: OutFile, maxBytes: number, signal: AbortSignal): Promise<{ bytes: Buffer; mime: string } | null>;
  language(person?: string): string | undefined;
  /** The approved message turned on to say that something waits, on a channel whose service takes free words only for a
   * while (templates.ts). Without it what comes late fails. */
  reminderOf?(channel: string): Promise<{ name: string; language: string; text: string } | null>;
  /** Whether that template is still on for the channel: it may have been turned off while the message waited. */
  mayUse?(channel: string, template: { name: string; language: string }): Promise<boolean>;
  log?(line: string): void;
}

const DAY = 86_400_000, REMEMBERED_MS = 30 * DAY;
/** Some sixteen minutes: a voice note waits sealed in its row. */
const VOICE_MAX_BYTES = 4 * 1024 * 1024;
const TRIES = 6, FIRST_WAIT_MS = 2_000, WAIT_GROWS = 3, LONGEST_WAIT_MS = 5 * 60_000;
/** The longest a message waits its turn. */
const PACED_MS = DAY;
/** How long what came past the window waits for them to write (U3). */
const WINDOW_HELD_MS = WINDOW_HELD_DAYS * DAY;

const WORDS = {
  tableInFile: "server.messengers.tableInFile", tableOnWeb: "server.messengers.tableOnWeb", tableName: "server.messengers.tableName",
  textInFile: "server.messengers.textInFile", textOnWeb: "server.messengers.textOnWeb", textName: "server.messengers.textName",
  fileOnWeb: "server.messengers.fileOnWeb", fileNotSent: "server.messengers.fileNotSent",
} as const satisfies Record<ConvertLine, ServerLineKey>;

/** What waits, sealed. `pieces` is what it became when it began to leave, and `next` the first that did not.
 * `quotedIn`: the reference of the conversation what it quotes was in; in one of another id that number is another message.
 * `voices`: the voice notes made of its recordings, in base64 by the `ref` of each; there once that was tried.
 * `paced`: since when it waits its turn; not there when what it waits for is something else. */
interface Held { signed?: string; quotes?: string; quotedIn?: string; text?: string; files?: readonly OutFile[]; choices?: readonly string[]; pieces?: Piece[]; next?: number; doubted?: true; paced?: number; voices?: Record<string, string>; template?: Outgoing["template"]; unprompted?: true }
interface Row { id: string; conversation: string; purpose: Purpose; bot?: string; person?: string; thread?: string; message?: string; state: "waiting" | "sending"; attempts: number; written: number; due: number; answering: number | null; way?: StartWay; held: Held | null }

export function createOutbox(deps: OutboxDeps) {
  const { store, gate } = deps, { db } = store;
  const log = deps.log ?? ((line: string) => console.warn(line));
  const running = new Map<string, Promise<void>>(), woken = new Set<string>(), naps = new Map<string, () => void>(), listeners = new Set<(outcome: Outcome) => void>();
  const stop = new AbortController(), kept = createHeld(store);
  let cleaned = 0, expiry: NodeJS.Timeout | undefined;

  /** With `lightly`, something new in that conversation ends it too. */
  const sleep = (ms: number, lightly?: string) => new Promise<void>((resolve) => {
    if (stop.signal.aborted) return resolve();
    const done = () => { clearTimeout(timer); if (lightly !== undefined) naps.delete(lightly); stop.signal.removeEventListener("abort", done); resolve(); };
    const timer = setTimeout(done, ms);
    timer.unref();
    if (lightly !== undefined) naps.set(lightly, done);
    stop.signal.addEventListener("abort", done);
  });
  const sealed = (id: string, held: Held) => store.seal("outgoing", id, JSON.stringify(held));

  function clean(): void {
    if (Date.now() - cleaned < DAY / 24) return;
    cleaned = Date.now();
    db.prepare("DELETE FROM outbox WHERE settled_at < ?").run(cleaned - REMEMBERED_MS);
  }

  /** It waits for its hour and answers no one, so it holds no answer back. */
  const waitsAlone = (row: Row): boolean => row.held?.unprompted === true && row.due > Date.now();

  function first(conversation: string, answer = false): Row | null {
    const rows = db.prepare(`SELECT *, (SELECT way FROM starts WHERE out = outbox.id) AS way FROM outbox WHERE conversation = ? AND state IN ('waiting', 'sending') AND id NOT IN (SELECT out FROM held) ${answer ? "AND purpose IN ('reply', 'question', 'notice')" : ""} ORDER BY number ${answer ? "" : "LIMIT 1"}`).all(conversation);
    for (const row of rows) {
      const found = rowOf(conversation, row);
      if (!answer || !waitsAlone(found)) return found;
    }
    return null;
  }

  function rowOf(conversation: string, row: Record<string, unknown>): Row {
    const id = String(row.id), opened = row.sealed ? store.open("outgoing", id, row.sealed as Uint8Array) : null;
    const text = (name: "bot" | "person" | "thread" | "message") => (row[name] === null ? {} : { [name]: String(row[name]) });
    return {
      id, conversation, purpose: row.purpose as Purpose, ...text("bot"), ...text("person"), ...text("thread"), ...text("message"),
      state: row.state as Row["state"], attempts: Number(row.attempts), written: Number(row.created_at), due: Number(row.due_at), answering: row.answering as number | null, ...(row.way === null ? {} : { way: row.way as StartWay }), held: opened && JSON.parse(opened.toString("utf8")) as Held,
    };
  }

  /** The one to move, and until when at most to wait for it. Someone who wrote does not wait for what a bot starts to have
   * its turn: an answer behind it goes ahead. */
  function pick(conversation: string): { row: Row | null; until: number } {
    const row = first(conversation), until = row?.due ?? 0;
    if (row?.held?.paced === undefined || (answers(row.purpose) && !waitsAlone(row)) || until <= Date.now()) return { row, until };
    const answer = first(conversation, true);
    return answer ? { row: answer, until: Math.min(answer.due, until) } : { row, until };
  }

  function settle(row: Pick<Row, "id" | "conversation" | "purpose" | "thread" | "message">, state: Outcome["state"], why?: Undelivered): void {
    db.prepare("UPDATE outbox SET state = ?, why = ?, sealed = NULL, settled_at = coalesce(settled_at, ?) WHERE id = ?").run(state, why ?? null, Date.now(), row.id);
    kept.forget(row.id);
    const { id, conversation, purpose, thread, message } = row;
    for (const listener of listeners) {
      try {
        listener({ id, conversation, purpose, ...(thread === undefined ? {} : { thread }), ...(message === undefined ? {} : { message }), state, ...(why ? { why } : {}) });
      } catch (error) { log(`messengers: an outcome was not heard (${error instanceof Error ? error.name : "unknown"})`); }
    }
  }

  /** It did not go, as far as is known, and goes again unless its tries are over. */
  function again(row: Row, held: Held, least = 0): void {
    if (row.attempts >= TRIES) return settle(row, "failed", held.doubted ? "in-doubt" : "too-many");
    // Nothing of it left, so it is made again: the signature, the permissions and the words are those of when it goes.
    const { pieces, next = 0, paced: _turn, ...asked } = held, kept = next > 0 || held.doubted ? { ...asked, pieces, next } : asked;
    const wait = Math.max(least, FIRST_WAIT_MS * WAIT_GROWS ** (row.attempts - 1));
    db.prepare("UPDATE outbox SET state = 'waiting', due_at = ?, sealed = ? WHERE id = ?").run(Date.now() + wait, sealed(row.id, kept), row.id);
  }

  /** Its turn did not come: that is no failed try, and it goes on until a day of it. */
  function hold(row: Row, held: Held, afterMs: number, why: Undelivered = "paced", attempts = row.attempts - 1): void {
    const now = Date.now(), since = held.paced ?? now, last = since + PACED_MS;
    if (now >= last) return settle(row, "failed", why);
    const { pieces, next = 0, ...asked } = held, kept = { ...(next > 0 || held.doubted ? { ...asked, pieces, next } : asked), paced: since };
    db.prepare("UPDATE outbox SET state = 'waiting', attempts = ?, due_at = ?, sealed = ? WHERE id = ?").run(attempts, Math.min(now + afterMs, last), sealed(row.id, kept), row.id);
  }

  /** `by`: the reference of the conversation it went to. */
  function answered(row: Row, held: Held, sent: Sent, sameId: boolean, by?: string): void {
    // The service may have said meanwhile that a part of it did not get there.
    if (db.prepare("SELECT state FROM outbox WHERE id = ?").get(row.id)?.state !== "sending") return;
    if (sent.is === "refused") return settle(row, "failed", sent.why);
    if (sent.is === "later" && "paced" in sent) return hold(row, held, sent.afterMs);
    if (sent.is === "later") return again(row, held, sent.afterMs);
    if (sent.is === "unknown") {
      // A silence is worse to who waits for an answer; a second copy, to who asked for nothing.
      if (!sameId && (held.doubted || !answers(row.purpose))) return settle(row, "failed", "in-doubt");
      return again(row, { ...held, doubted: true });
    }
    const next = (held.next ?? 0) + 1;
    db.prepare("UPDATE outbox SET sent_ref = coalesce(sent_ref, ?) WHERE id = ?").run(store.refOf(numberingOf(store, row.conversation, by), sent.id), row.id);
    if (next >= held.pieces!.length) return settle(row, "sent");
    const { doubted: _past, paced: _turn, ...rest } = held;
    db.prepare("UPDATE outbox SET state = 'waiting', attempts = 0, due_at = ?, sealed = ? WHERE id = ?").run(Date.now(), sealed(row.id, { ...rest, next }), row.id);
  }

  function receivedAt(conversation: string, { purpose, answering }: OutItem): number | null {
    if (answering === null || (answering === undefined && purpose !== "notice")) return null;
    const row = answering === undefined
      ? db.prepare("SELECT received_at AS at FROM inbox WHERE conversation = ? ORDER BY number DESC LIMIT 1").get(conversation)
      : db.prepare("SELECT received_at AS at FROM inbox WHERE conversation = ? AND ref = ?").get(conversation, answering);
    return (row?.at as number | undefined) ?? null;
  }

  async function withVoices(held: Held, max: number): Promise<Held> {
    const voices: Record<string, string> = {}, files: OutFile[] = [];
    for (const file of held.files ?? []) {
      const note = file.kind === "audio" ? await deps.voiceOf?.(file, Math.min(max, VOICE_MAX_BYTES), stop.signal) : null;
      if (note) voices[file.ref] = note.bytes.toString("base64");
      files.push(note ? { ...file, kind: "voice", name: `${file.name.replace(/\.[^.]*$/, "")}.ogg`, mime: note.mime, bytes: note.bytes.length } : file);
    }
    return { ...held, files, voices };
  }

  function mediaOf(file: NonNullable<Piece["file"]>, bot: string | undefined, voices: Held["voices"]): OutMedia | null {
    const voice = "ref" in file ? voices?.[file.ref] : undefined;
    if (voice !== undefined) {
      const content = Buffer.from(voice, "base64");
      return { kind: file.kind, name: file.name, mime: file.mime, bytes: content.length, read: async function* () { yield content; } };
    }
    if (!("content" in file)) {
      const read = deps.fileOf(file.ref, bot);
      return read && { kind: file.kind, name: file.name, mime: file.mime, bytes: file.bytes, read };
    }
    const content = Buffer.from(file.content);
    return { kind: file.kind, name: file.name, mime: file.mime, bytes: content.length, read: async function* () { yield content; } };
  }

  /** Whether the service takes free words from the server there no more. */
  function shut(conversation: string, can: MessengerAbilities): boolean {
    const place = db.prepare("SELECT kind, last_at FROM conversations WHERE id = ?").get(conversation);
    const until = place?.kind === "direct" ? openUntil(can, place.last_at as number | null) : null;
    return until !== null && until <= Date.now();
  }

  /** It waits for them to write again, and they are told once for each time the window closed that something waits. With no
   * message for that, or no leave to send it, it fails now. */
  async function holdForThem(row: Row, channel: string): Promise<void> {
    const { conversation, bot, person } = row, reminder = await deps.reminderOf?.(channel);
    const asks = { conversation, purpose: "reminder" as const, ...(bot === undefined ? {} : { bot }), ...(person === undefined ? {} : { person }) };
    // Nothing waited, so neither says that it did.
    if (!reminder) return settle(row, "failed", "window-no-reminder");
    if (!gate.mayLeave(asks).ok) return settle(row, "failed", "window-closed");
    const now = Date.now();
    store.transaction(() => {
      kept.hold(row.id, "window", now + WINDOW_HELD_MS);
      // Its wait for a turn starts over once they write.
      const { paced: _turn, ...rest } = row.held!;
      db.prepare("UPDATE outbox SET sealed = ? WHERE id = ?").run(sealed(row.id, rest), row.id);
      const told = db.prepare("SELECT 1 FROM reminders r JOIN conversations v ON v.id = r.conversation WHERE r.conversation = ? AND r.at >= ifnull(v.last_at, 0)").get(conversation);
      if (told) return;
      db.prepare("INSERT INTO reminders (conversation, at) VALUES (?, ?) ON CONFLICT (conversation) DO UPDATE SET at = excluded.at").run(conversation, now);
      const { name, language, text } = reminder;
      // Someone outside is not woken for it.
      put({ ...asks, text, ...(person === undefined ? { waitsUntil: inHours(now) } : {}) }, { name, language, values: {} });
    });
    expire();
  }

  /** Moves the first of the conversation one step. False: there is none, or it waits for its channel. */
  async function step(conversation: string): Promise<boolean> {
    const { row, until } = pick(conversation);
    if (!row) return false;
    if (!row.held) { settle(row, "failed", "unreadable"); return true; }
    // One of which something may have left goes on to its end.
    const held = row.held, whole = row.state === "waiting" && !held.next && !held.doubted;
    const leave = gate.mayLeave({ ...row, ...(held.signed === undefined ? {} : { byPerson: true }), ...(held.unprompted ? { unprompted: true as const } : {}), ...(whole && !answers(row.purpose) ? { start: row.id } : {}) });
    if (!leave.ok && "at" in leave && leave.at !== null) {
      if (row.due > Date.now()) await sleep(until - Date.now(), conversation);
      else hold(row, held, leave.at - Date.now(), leave.why, row.attempts);
      return true;
    }
    if (!leave.ok) { settle(row, "failed", leave.why); return true; }
    const { can } = deps.service(leave.channel);
    // The server stopped before the service answered.
    if (row.state === "sending") { answered(row, held, { is: "unknown" }, can.sameIdOnRetry); return true; }
    // Shorter than its own when the one it went ahead of has its turn first.
    const wait = row.due - Date.now();
    if (wait > 0) { await sleep(until - Date.now(), conversation); return true; }
    const connection = deps.connectionOf(leave.channel);
    if (!connection) return false;
    if (!held.template && shut(conversation, can)) { await holdForThem(row, leave.channel); return true; }
    if (held.template && deps.mayUse && !(await deps.mayUse(leave.channel, held.template))) { settle(row, "failed", "template"); return true; }
    if (leave.media && can.media.out.voice > 0 && !held.voices && held.files?.some(({ kind }) => kind === "audio")) {
      const made = await withVoices(held, can.media.out.voice);
      if (stop.signal.aborted) return false;
      db.prepare("UPDATE outbox SET sealed = ? WHERE id = ?").run(sealed(row.id, made), row.id);
      // It took a while: whether it may leave is asked again.
      return true;
    }

    const { bot, person } = row, words = deps.language(person ?? undefined);
    const place = db.prepare("SELECT kind, ref, sealed FROM conversations WHERE id = ?").get(conversation), opened = place && store.open("conversation", conversation, place.sealed as Uint8Array);
    // Anyone in a group could tap a choice.
    // A template is one message, whatever the words it stands for would be cut into.
    const pieces = held.pieces ?? (held.template ? [{ text: held.text }] : convert(held, place?.kind === "group" ? { ...can, choices: 0 } : can, {
      link: person === undefined ? null : deps.webOf({ conversation, purpose: row.purpose, person, ...(bot === undefined ? {} : { bot }), ...(row.thread && row.message ? { from: { thread: row.thread, message: row.message } } : {}) }),
      media: leave.media,
      signature: held.signed !== undefined ? held.signed : bot === undefined || row.purpose === "notice" || row.purpose === "reminder" ? null : deps.signatureOf(leave.channel, bot),
      say: (line, params) => serverLine(words, WORDS[line], params),
    }));
    const next = held.next ?? 0, piece = pieces[next]!, media = piece.file && mediaOf(piece.file, bot, held.voices);
    if (piece.file && !leave.media) { settle(row, "failed", "no-permission"); return true; }
    if (media === null) { settle(row, "failed", "no-file"); return true; }
    if (!opened) { settle(row, "failed", "unreadable"); return true; }

    const going: Held = { ...held, pieces, next };
    row.attempts += 1;
    db.prepare("UPDATE outbox SET state = 'sending', attempts = ?, sealed = ? WHERE id = ?").run(row.attempts, sealed(row.id, going), row.id);
    let sent: Sent;
    try {
      sent = await connection.send({
        conversation: (JSON.parse(opened.toString("utf8")) as { id: string }).id, id: `${row.id}-${next}`, reply: answers(row.purpose), ...(held.quotes !== undefined && held.quotedIn === place?.ref && next === 0 ? { replyTo: held.quotes } : {}),
        ...(piece.text === undefined || held.template ? {} : { text: piece.text }), ...(media ? { media } : {}), ...(piece.choices ? { choices: piece.choices, openChoices: serverLine(words, "server.messengers.openChoices") } : {}), ...(held.template ? { template: held.template } : {}),
      });
    } catch (error) {
      log(`messengers: a connection failed while sending (${error instanceof Error ? error.name : "unknown"})`);
      sent = { is: "unknown" };
    }
    // The service counts it closed, whatever was expected here.
    if (sent.is === "refused" && sent.why === "window" && !held.template && can.replyWindowMs !== null && place!.kind === "direct"
      && db.prepare("SELECT state FROM outbox WHERE id = ?").get(row.id)?.state === "sending") {
      row.attempts -= 1;
      db.prepare("UPDATE outbox SET state = 'waiting', attempts = ?, sealed = ? WHERE id = ?").run(row.attempts, sealed(row.id, held), row.id);
      await holdForThem(row, leave.channel);
      return true;
    }
    answered(row, going, sent, can.sameIdOnRetry, String(place!.ref));
    return true;
  }

  /** One whose row is all there is to go by. */
  function fail(id: string, why: Undelivered): void {
    const row = db.prepare("SELECT conversation, purpose, thread, message FROM outbox WHERE id = ? AND state IN ('waiting', 'sending')").get(id);
    if (!row) return kept.forget(id);
    const text = (name: "thread" | "message") => (row[name] === null ? {} : { [name]: String(row[name]) });
    settle({ id, conversation: String(row.conversation), purpose: row.purpose as Purpose, ...text("thread"), ...text("message") }, "failed", why);
  }

  /** What was held past its time fails, and the next time is waited for. */
  function expire(): void {
    clearTimeout(expiry);
    if (stop.signal.aborted) return;
    for (const { out, why } of kept.due(Date.now())) fail(out, why === "confirm" ? "not-linked" : "window");
    const next = kept.next();
    if (next === null) return;
    expiry = setTimeout(expire, Math.max(0, next - Date.now()));
    expiry.unref();
  }

  async function run(conversation: string): Promise<void> {
    for (let failures = 0, more = true; !stop.signal.aborted && (more || woken.has(conversation));) {
      woken.delete(conversation);
      try {
        more = await step(conversation);
        failures = 0;
      } catch (error) {
        if (stop.signal.aborted) break;
        // What was being done is in its row.
        log(`messengers: a conversation could not send (${error instanceof Error ? error.name : "unknown"}); it tries again`);
        await sleep(Math.min(FIRST_WAIT_MS * 2 ** failures++, LONGEST_WAIT_MS));
        more = true;
      }
    }
    running.delete(conversation);
  }
  function wake(conversation: string): void {
    if (stop.signal.aborted) return;
    // It may be ending at this very moment.
    if (running.has(conversation)) { woken.add(conversation); naps.get(conversation)?.(); return; }
    running.set(conversation, Promise.resolve().then(() => run(conversation)));
  }

  function put(item: OutItem, template?: Outgoing["template"]): string {
    const { conversation, purpose, bot, person, from } = item, tidy = (text: string) => redactSecretsInText(text, bot);
    const place = db.prepare("SELECT kind, ref FROM conversations WHERE id = ?").get(conversation);
    if (!place) throw new Error("There is no such conversation.");
    if (place.kind === "group" ? purpose === "notify-user" || purpose === "to-contact" : purpose === "to-group") throw new Error(`A message of this kind (${purpose}) does not go to this kind of conversation.`);
    const text = item.text?.trim() ? tidy(item.text) : undefined, files = item.files?.map((file) => ({ ...file, name: tidy(file.name) }));
    if (text === undefined && !files?.length) throw new Error("There is nothing to send.");
    const id = randomUUID(), now = Date.now();
    const held: Held = { ...(template ? { template: { ...template, values: Object.fromEntries(Object.entries(template.values).map(([field, value]) => [field, tidy(value)])) } } : {}), ...(item.signed === undefined ? {} : { signed: item.signed }), ...(item.quotes === undefined ? {} : { quotes: item.quotes, quotedIn: String(place.ref) }), ...(text === undefined ? {} : { text }), ...(files?.length ? { files } : {}), ...(item.choices?.length ? { choices: item.choices.map(tidy) } : {}), ...(item.waitsUntil === undefined ? {} : { paced: Math.max(now, item.askedFor ?? 0) }), ...(item.unprompted ? { unprompted: true as const } : {}) };
    db.prepare("INSERT INTO outbox (id, conversation, purpose, bot, person, thread, message, answering, created_at, due_at, sealed) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, conversation, purpose, bot ?? null, person ?? null, from?.thread ?? null, from?.message ?? item.about ?? null, receivedAt(conversation, item), now, item.waitsUntil ?? now, sealed(id, held));
    clean();
    wake(conversation);
    return id;
  }

  return {
    /** Kept until it leaves or cannot. Says its id, which `onOutcome` gives back. */
    enqueue: (item: OutItem, template?: Outgoing["template"]): string => put(item, template),

    /** Puts more words in a message that waits and none of which began to leave. False when it is not one. */
    join(id: string, text: string): boolean {
      const row = db.prepare("SELECT bot, sealed FROM outbox WHERE id = ? AND state = 'waiting' AND attempts = 0").get(id), opened = row?.sealed ? store.open("outgoing", id, row.sealed as Uint8Array) : null;
      if (!row || opened === null) return false;
      const held = JSON.parse(opened.toString()) as Held;
      if (held.text === undefined || held.pieces || held.files?.length || held.template) return false;
      db.prepare("UPDATE outbox SET sealed = ? WHERE id = ?").run(sealed(id, { ...held, text: `${held.text}\n\n${redactSecretsInText(text.trim(), row.bot === null ? undefined : String(row.bot))}` }), id);
      return true;
    },

    /** Everything that waits there for this person stays where it is until `release` or `until`. */
    holdFor(conversation: string, person: string, why: HeldWhy, until: number): void {
      for (const { id } of db.prepare("SELECT id FROM outbox WHERE conversation = ? AND person = ? AND state IN ('waiting', 'sending') AND id NOT IN (SELECT out FROM held)").all(conversation, person)) kept.hold(String(id), why, until);
      // Not now: the caller may be in a transaction.
      queueMicrotask(expire);
    },

    release(conversation: string, why: HeldWhy): void {
      // What was still to tell them that something waits has nothing left to say.
      if (why === "window") {
        db.prepare("DELETE FROM outbox WHERE conversation = ? AND purpose = 'reminder' AND state = 'waiting' AND attempts = 0").run(conversation);
        db.prepare("DELETE FROM reminders WHERE conversation = ?").run(conversation);
      }
      for (const id of kept.of(conversation, why)) kept.forget(id);
      wake(conversation);
    },

    /** Takes back one that waits for its time, when what it was about is closed. */
    cancel: (id: string): void => fail(id, "closed"),

    onOutcome(listener: (outcome: Outcome) => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },

    /** The service took what a connection sent as `id`, and says now that it did not get there. It is not sent again: its
     * content is gone. Where nothing of the message was known to be taken, what becomes of it is still to be known. */
    notDelivered(channel: string, id: string, why: RefusedSend): void {
      const [, part] = /^(.+)-\d+$/.exec(id) ?? [];
      const row = part === undefined ? undefined : db.prepare("SELECT o.* FROM outbox o JOIN conversations v ON v.id = o.conversation WHERE o.id = ? AND v.channel = ? AND o.state <> 'failed' AND o.sent_ref IS NOT NULL").get(part, channel);
      if (!row) return;
      const text = (name: "thread" | "message") => (row[name] === null ? {} : { [name]: String(row[name]) }), conversation = String(row.conversation);
      // A closed window told after the service took it: nothing was held for them, so it does not say the same as one that waited.
      settle({ id: String(row.id), conversation, purpose: row.purpose as Purpose, ...text("thread"), ...text("message") }, "failed", why === "window" ? "window-late" : why);
      wake(conversation);
    },

    /** The channel's connection changed: what waited for it goes on. */
    changed(channel: string): void {
      if (stop.signal.aborted) return;
      for (const one of db.prepare("SELECT DISTINCT o.conversation FROM outbox o JOIN conversations v ON v.id = o.conversation WHERE o.state IN ('waiting', 'sending') AND v.channel = ?").all(channel)) wake(String(one.conversation));
    },

    /** What waited when the server stopped. */
    resume(): void {
      clean();
      expire();
      for (const one of db.prepare("SELECT DISTINCT conversation FROM outbox WHERE state IN ('waiting', 'sending')").all()) wake(String(one.conversation));
    },

    /** Nothing new leaves. Resolves once what was leaving has its answer, which closing the connections gives it. */
    async close(): Promise<void> {
      stop.abort();
      clearTimeout(expiry);
      await Promise.all(running.values());
    },
  };
}
export type Outbox = ReturnType<typeof createOutbox>;

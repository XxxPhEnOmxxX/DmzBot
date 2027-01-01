// What a bot has open with someone outside (spec 2026-12-27-97, section 4): one row for each thing it wrote to them about,
// with who had it done and the conversation they are told in. Security invariant: a matter is of one person, and nobody
// else's order goes on with it.
import { randomUUID } from "node:crypto";

import type { MessengerDb } from "./db.ts";
import type { ReceivedMessage } from "./intake.ts";

/** `person`: the key of who ordered it; `thread`: where they asked. */
export interface Matter { conversation: string; bot: string; person: string; thread: string; title: string }

/** Open without the bot speaking in it: then the contact is someone unknown again (spec, section 4). */
const IDLE_MS = 7 * 86_400_000;
/** What the bot concluded it still answers for: the reply of that turn is yet to leave. */
const LAST_WORD_MS = 10 * 60_000;

/** One open matter. `person`, `thread`: who had it done and where they are told. */
export interface OpenMatter { id: string; title: string; text?: string; person: string | null; thread: string | null }

/** What waits while they are asked which matter it is of: the choices as they were offered, and when. */
export interface Held { ids: string[]; choices: string[]; messages: ReceivedMessage[]; at: number }
/** What of a matter is kept sealed. `picked`: when they last said their words were of it. `lines`: what is of it, by the
 * keys of their messages and the lines of the web that the bot answered with. */
interface Sealed { title?: string; text?: string; picked?: number; held?: Held; lines?: string[] }
const LINES = 200;

const plain = (title: string) => title.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

/** `cancel`: takes back a message of the outbox that was to leave later. */
export function createMatters({ db, seal, open }: Pick<MessengerDb, "db" | "seal" | "open">, cancel: (out: string) => void = () => {}) {
  const kept = (id: string, sealed: unknown) => JSON.parse(open("matter", id, sealed as Uint8Array)?.toString("utf8") ?? "{}") as Sealed;
  const titleOf = (id: string, sealed: unknown) => kept(id, sealed).title ?? "";

  /** `done`: the bot concluded it; `asked`: who had it written said it is enough; `stopped`: whom it is with asked for no
   * more. Whatever of it was to leave later does not leave. */
  function close(id: string, why: "done" | "asked" | "idle" | "stopped"): void {
    const now = Date.now();
    if (!db.prepare("UPDATE matters SET closed_at = ?, why = ? WHERE id = ? AND closed_at IS NULL").run(now, why, id).changes) return;
    for (const row of db.prepare("SELECT s.out FROM starts s JOIN outbox o ON o.id = s.out WHERE s.matter = ? AND o.state = 'waiting' AND o.attempts = 0 AND o.due_at > ?").all(id, now)) cancel(String(row.out));
  }

  /** Those of this bot there that are still open and whose message is on the way or gone, the newest first. */
  function openOf(conversation: string, bot: string): OpenMatter[] {
    // The seven days count from the last thing said there, which may be one that was to leave later.
    const idle = Date.now() - IDLE_MS;
    for (const row of db.prepare(`SELECT id FROM matters m WHERE conversation = ? AND closed_at IS NULL AND owes = 0 AND spoke_at < ?
      AND NOT EXISTS (SELECT 1 FROM starts s JOIN outbox o ON o.id = s.out WHERE s.matter = m.id AND (o.state IN ('waiting', 'sending') OR ifnull(o.settled_at, o.due_at) >= ?))`).all(conversation, idle, idle)) close(String(row.id), "idle");
    return db.prepare(`SELECT id, sealed, by, thread FROM matters m WHERE conversation = ? AND bot = ? AND closed_at IS NULL AND EXISTS (SELECT 1 FROM starts s WHERE s.matter = m.id AND s.out IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM outbox o WHERE o.id = s.out AND o.state = 'failed')) ORDER BY opened_at DESC`).all(conversation, bot)
      .map((row) => {
        const { title = "", text } = kept(String(row.id), row.sealed);
        return { id: String(row.id), title, ...(text === undefined ? {} : { text }), person: row.by === null ? null : String(row.by), thread: row.thread === null ? null : String(row.thread) };
      });
  }

  function rewrite(id: string, change: (was: Sealed) => Sealed): void {
    const row = db.prepare("SELECT sealed FROM matters WHERE id = ?").get(id);
    if (row) db.prepare("UPDATE matters SET sealed = ? WHERE id = ?").run(seal("matter", id, JSON.stringify(change(kept(id, row.sealed)))), id);
  }
  const stateOf = (id: string) => {
    const row = db.prepare("SELECT sealed, spoke_at FROM matters WHERE id = ?").get(id)!;
    return { ...kept(id, row.sealed), spoke: Number(row.spoke_at) };
  };

  /** Those their words may be of: the one they chose, until the bot writes to them about another, or all of them. */
  function scope(conversation: string, bot: string): OpenMatter[] {
    const open = openOf(conversation, bot);
    if (open.length < 2) return open;
    const states = open.map((matter) => ({ matter, ...stateOf(matter.id) }));
    const chosen = states.reduce((best, one) => ((one.picked ?? 0) > (best.picked ?? 0) ? one : best));
    return chosen.picked !== undefined && states.every((one) => one === chosen || one.spoke <= chosen.picked!) ? [chosen.matter] : open;
  }

  function unhold(conversation: string, bot: string): void {
    for (const { id } of openOf(conversation, bot)) if (stateOf(id).held) rewrite(id, ({ held: _held, ...rest }) => rest);
  }

  /** Which matter of this bot there, open or not, a message they can quote is of: what began it, what the bot answered
   * there, or what they wrote. Null when nothing says. */
  function ofQuoted(conversation: string, bot: string, quoted: string): string | null {
    const rows = db.prepare("SELECT id, sealed FROM matters WHERE conversation = ? AND bot = ? ORDER BY opened_at DESC").all(conversation, bot);
    const sent = db.prepare("SELECT o.message, s.matter FROM outbox o LEFT JOIN starts s ON s.out = o.id WHERE o.conversation = ? AND o.sent_ref = ?").get(conversation, quoted);
    const named = [quoted, ...(typeof sent?.message === "string" ? [sent.message] : [])];
    const found = typeof sent?.matter === "string" ? rows.find(({ id }) => id === sent.matter) : rows.find(({ id, sealed }) => kept(String(id), sealed).lines?.some((line) => named.includes(line)));
    return found ? String(found.id) : null;
  }

  return {
    openOf,
    close,
    ofQuoted,
    /** Closes every open one of a conversation that `isStopped`, and says who is told: those a person ordered whose
     * message was on the way or gone. */
    stopped(isStopped: (conversation: string) => boolean): { thread: string; person: string; title: string }[] {
      const told: { thread: string; person: string; title: string }[] = [];
      for (const row of db.prepare(`SELECT id, conversation, way, by, thread, sealed, EXISTS (SELECT 1 FROM starts s JOIN outbox o ON o.id = s.out WHERE s.matter = m.id AND o.state <> 'failed') AS went
        FROM matters m WHERE closed_at IS NULL ORDER BY opened_at DESC, rowid DESC`).all()) {
        if (!isStopped(String(row.conversation))) continue;
        close(String(row.id), "stopped");
        if (row.way === "order" && row.thread !== null && row.went === 1) told.push({ thread: String(row.thread), person: String(row.by), title: titleOf(String(row.id), row.sealed) });
      }
      return told;
    },
    /** Whether this bot still answers there: a matter is open, or it concluded one a moment ago. */
    answers: (conversation: string, bot: string): boolean => openOf(conversation, bot).length > 0
      || db.prepare("SELECT 1 FROM matters WHERE conversation = ? AND bot = ? AND why = 'done' AND closed_at > ?").get(conversation, bot, Date.now() - LAST_WORD_MS) !== undefined,
    /** While it owes them something it promised, it does not close by itself. */
    promise(id: string, owes: boolean): void { db.prepare("UPDATE matters SET owes = ? WHERE id = ?").run(owes ? 1 : 0, id); },
    /** The open ones of this title that this person had this bot open. */
    theirs(bot: string, person: string, title: string): { id: string; conversation: string }[] {
      return db.prepare("SELECT id, conversation, sealed FROM matters WHERE bot = ? AND way = 'order' AND by = ? AND closed_at IS NULL ORDER BY opened_at DESC").all(bot, person)
        .filter((row) => plain(titleOf(String(row.id), row.sealed)) === plain(title)).map((row) => ({ id: String(row.id), conversation: String(row.conversation) }));
    },
    scope,
    unhold,
    pick(id: string): void { rewrite(id, (was) => ({ ...was, picked: Date.now() })); },
    bind(id: string, keys: string[]): void { rewrite(id, (was) => ({ ...was, lines: [...new Set([...(was.lines ?? []), ...keys])].slice(-LINES) })); },
    /** Which matter of this bot, open or not, their message of this key is of; null when nothing says. The key is of one
     * message of one conversation (messengers/intake.ts). */
    ofLine(bot: string, key: string): string | null {
      const rows = db.prepare("SELECT id, sealed FROM matters WHERE bot = ? ORDER BY opened_at DESC").all(bot);
      return (rows.find(({ id, sealed }) => kept(String(id), sealed).lines?.includes(key))?.id as string | undefined) ?? null;
    },
    held(conversation: string, bot: string): Held | null {
      for (const { id } of openOf(conversation, bot)) {
        const { held } = stateOf(id);
        if (held) return held;
      }
      return null;
    },
    /** Kept with the newest of them. */
    hold(conversation: string, bot: string, held: Held): void {
      unhold(conversation, bot);
      const newest = openOf(conversation, bot)[0];
      if (newest) rewrite(newest.id, (was) => ({ ...was, held }));
    },
    spoke(id: string): void { db.prepare("UPDATE matters SET spoke_at = ? WHERE id = ?").run(Date.now(), id); },
    /** Which matter an answer is of: null, none is open; "ask", more than one and nothing says which. `quoted`: the
     * reference of what of ours it quotes. */
    of(conversation: string, bot: string, quoted?: string): string | "ask" | null {
      const found = openOf(conversation, bot);
      if (found.length < 2) return found[0]?.id ?? null;
      const named = quoted === undefined ? null : ofQuoted(conversation, bot, quoted);
      return found.find(({ id }) => id === named)?.id ?? "ask";
    },
    find({ conversation, bot, person, title }: Omit<Matter, "thread">): string | null {
      const rows = db.prepare("SELECT id, sealed FROM matters WHERE conversation = ? AND bot = ? AND way = 'order' AND by = ? AND closed_at IS NULL ORDER BY opened_at DESC").all(conversation, bot, person);
      return (rows.find(({ id, sealed }) => plain(titleOf(String(id), sealed)) === plain(title))?.id as string | undefined) ?? null;
    },
    open({ conversation, bot, person, thread, title, text }: Matter & { text?: string }): string {
      const id = randomUUID(), now = Date.now();
      db.prepare("INSERT INTO matters (id, conversation, bot, way, by, thread, sealed, opened_at, spoke_at) VALUES (?, ?, ?, 'order', ?, ?, ?, ?, ?)").run(id, conversation, bot, person, thread, seal("matter", id, JSON.stringify({ title, text })), now, now);
      return id;
    },
    /** True at most once a day for each: whether the fixed words are said again. */
    offOnce(id: string): boolean { return db.prepare("UPDATE matters SET off_told_at = ? WHERE id = ? AND (off_told_at IS NULL OR off_told_at <= ?)").run(Date.now(), id, Date.now() - 86_400_000).changes > 0; },
    /** What was last written to them about it. */
    wrote(id: string, text: string): void {
      rewrite(id, (was) => ({ ...was, text }));
      db.prepare("UPDATE matters SET spoke_at = ?, owes = 0 WHERE id = ?").run(Date.now(), id);
    },
    /** Its start did not begin. */
    drop(id: string): void { db.prepare("DELETE FROM matters WHERE id = ?").run(id); },
    /** The bot wrote there: the conversation is its own, unless another bot has it. */
    began(conversation: string, bot: string): void { db.prepare("UPDATE conversations SET owner = ?, owner_since = ? WHERE id = ? AND kind = 'direct' AND owner IS NULL").run(bot, Date.now(), conversation); },
    /** Who is told what became of this row of the outbox. `closed`: why its matter is, when it is. */
    ofMessage(out: string): { thread: string; person: string; closed?: string } | null {
      const row = db.prepare("SELECT m.thread, m.by, m.why FROM starts s JOIN matters m ON m.id = s.matter WHERE s.out = ? AND m.way = 'order' AND m.thread IS NOT NULL").get(out);
      return row ? { thread: String(row.thread), person: String(row.by), ...(row.why === null ? {} : { closed: String(row.why) }) } : null;
    },
  };
}
export type Matters = ReturnType<typeof createMatters>;

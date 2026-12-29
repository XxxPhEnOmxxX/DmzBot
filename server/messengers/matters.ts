// What a bot has open with someone outside (spec 2026-12-27-97, section 4): one row for each thing it wrote to them about,
// with who had it done and the conversation they are told in. Security invariant: a matter is of one person, and nobody
// else's order goes on with it.
import { randomUUID } from "node:crypto";

import type { MessengerDb } from "./db.ts";

/** `person`: the key of who ordered it; `thread`: where they asked. */
export interface Matter { conversation: string; bot: string; person: string; thread: string; title: string }

/** Open without the bot speaking in it: then the contact is someone unknown again (spec, section 4). */
const IDLE_MS = 7 * 86_400_000;

/** One open matter. `person`, `thread`: who had it done and where they are told. */
export interface OpenMatter { id: string; title: string; text?: string; person: string | null; thread: string | null }

const plain = (title: string) => title.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

export function createMatters({ db, seal, open }: Pick<MessengerDb, "db" | "seal" | "open">) {
  const kept = (id: string, sealed: unknown) => JSON.parse(open("matter", id, sealed as Uint8Array)?.toString("utf8") ?? "{}") as { title?: string; text?: string };
  const titleOf = (id: string, sealed: unknown) => kept(id, sealed).title ?? "";

  function close(id: string, why: "done" | "idle"): void { db.prepare("UPDATE matters SET closed_at = ?, why = ? WHERE id = ? AND closed_at IS NULL").run(Date.now(), why, id); }

  /** Those of this bot there that are still open and whose message is on the way or gone, the newest first. */
  function openOf(conversation: string, bot: string): OpenMatter[] {
    for (const row of db.prepare("SELECT id FROM matters WHERE conversation = ? AND closed_at IS NULL AND owes = 0 AND spoke_at < ?").all(conversation, Date.now() - IDLE_MS)) close(String(row.id), "idle");
    return db.prepare(`SELECT id, sealed, by, thread FROM matters m WHERE conversation = ? AND bot = ? AND closed_at IS NULL AND EXISTS (SELECT 1 FROM starts s WHERE s.matter = m.id AND s.out IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM outbox o WHERE o.id = s.out AND o.state = 'failed')) ORDER BY opened_at DESC`).all(conversation, bot)
      .map((row) => ({ id: String(row.id), ...kept(String(row.id), row.sealed) as { title: string; text?: string }, person: row.by === null ? null : String(row.by), thread: row.thread === null ? null : String(row.thread) }));
  }

  return {
    openOf,
    close,
    spoke(id: string): void { db.prepare("UPDATE matters SET spoke_at = ? WHERE id = ?").run(Date.now(), id); },
    /** Which matter an answer is of: null, none is open; "ask", more than one and nothing says which. `quoted`: the
     * reference of what of ours it quotes. */
    of(conversation: string, bot: string, quoted?: string): string | "ask" | null {
      const found = openOf(conversation, bot);
      if (found.length < 2) return found[0]?.id ?? null;
      const named = quoted === undefined ? undefined : db.prepare("SELECT s.matter FROM outbox o JOIN starts s ON s.out = o.id WHERE o.conversation = ? AND o.sent_ref = ?").get(conversation, quoted)?.matter;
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
      const row = db.prepare("SELECT sealed FROM matters WHERE id = ?").get(id);
      if (row) db.prepare("UPDATE matters SET sealed = ?, spoke_at = ? WHERE id = ?").run(seal("matter", id, JSON.stringify({ title: titleOf(id, row.sealed), text })), Date.now(), id);
    },
    /** Its start did not begin. */
    drop(id: string): void { db.prepare("DELETE FROM matters WHERE id = ?").run(id); },
    /** The bot wrote there: the conversation is its own, unless another bot has it. */
    began(conversation: string, bot: string): void { db.prepare("UPDATE conversations SET owner = ?, owner_since = ? WHERE id = ? AND kind = 'direct' AND owner IS NULL").run(bot, Date.now(), conversation); },
    /** Who is told what became of this row of the outbox. */
    ofMessage(out: string): { thread: string; person: string } | null {
      const row = db.prepare("SELECT m.thread, m.by FROM starts s JOIN matters m ON m.id = s.matter WHERE s.out = ? AND m.way = 'order' AND m.thread IS NOT NULL").get(out);
      return row ? { thread: String(row.thread), person: String(row.by) } : null;
    },
  };
}
export type Matters = ReturnType<typeof createMatters>;

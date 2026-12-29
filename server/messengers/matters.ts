// What a bot has open with someone outside (spec 2026-12-27-97, section 4): one row for each thing it wrote to them about,
// with who had it done and the conversation they are told in. Security invariant: a matter is of one person, and nobody
// else's order goes on with it.
import { randomUUID } from "node:crypto";

import type { MessengerDb } from "./db.ts";

/** `person`: the key of who ordered it; `thread`: where they asked. */
export interface Matter { conversation: string; bot: string; person: string; thread: string; title: string }

const plain = (title: string) => title.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

export function createMatters({ db, seal, open }: Pick<MessengerDb, "db" | "seal" | "open">) {
  return {
    find({ conversation, bot, person, title }: Omit<Matter, "thread">): string | null {
      const rows = db.prepare("SELECT id, sealed FROM matters WHERE conversation = ? AND bot = ? AND way = 'order' AND by = ? AND closed_at IS NULL ORDER BY opened_at DESC").all(conversation, bot, person);
      return (rows.find(({ id, sealed }) => plain((JSON.parse(open("matter", String(id), sealed as Uint8Array)?.toString("utf8") ?? "{}") as { title?: string }).title ?? "") === plain(title))?.id as string | undefined) ?? null;
    },
    open({ conversation, bot, person, thread, title }: Matter): string {
      const id = randomUUID(), now = Date.now();
      db.prepare("INSERT INTO matters (id, conversation, bot, way, by, thread, sealed, opened_at, spoke_at) VALUES (?, ?, ?, 'order', ?, ?, ?, ?, ?)").run(id, conversation, bot, person, thread, seal("matter", id, JSON.stringify({ title })), now, now);
      return id;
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

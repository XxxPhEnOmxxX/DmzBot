// The questions of the bots that are asked in a messenger: one open in each conversation, and the others wait for it to
// be over (spec, section 10). What is asked stays in its card; here is whose turn it is.
import type { MessengerDb } from "./db.ts";

export interface Ask {
  /** The card: its conversation of the web, its request and its line. */
  thread: string;
  request: string;
  message: string;
  conversation: string;
  bot: string;
  person: string;
}

const COLUMNS = "SELECT thread, request, conversation, bot, sealed FROM asks";

export function createAsks({ db, transaction, seal, open }: Pick<MessengerDb, "db" | "transaction" | "seal" | "open">) {
  const place = (thread: string, request: string) => `${thread}/${request}`;
  const over = (thread: string, request: string): void => { db.prepare("DELETE FROM asks WHERE thread = ? AND request = ?").run(thread, request); };
  function askOf(row: Record<string, unknown> | undefined): Ask | null {
    if (!row) return null;
    const thread = String(row.thread), request = String(row.request), opened = open("ask", place(thread, request), row.sealed as Uint8Array);
    // It could never be answered, and would keep the others waiting.
    if (!opened) { over(thread, request); return null; }
    return { thread, request, conversation: String(row.conversation), bot: String(row.bot), ...JSON.parse(opened.toString("utf8")) as Pick<Ask, "message" | "person"> };
  }
  const openIn = (conversation: string) => askOf(db.prepare(`${COLUMNS} WHERE conversation = ? AND state = 'open'`).get(conversation));

  return {
    add({ thread, request, message, conversation, bot, person }: Ask): void {
      db.prepare("INSERT INTO asks (thread, request, conversation, bot, at, sealed) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (thread, request) DO NOTHING")
        .run(thread, request, conversation, bot, Date.now(), seal("ask", place(thread, request), JSON.stringify({ message, person })));
    },
    openIn,
    /** The one whose turn it is, opened if none was. */
    next: (conversation: string): Ask | null => transaction(() => {
      const current = openIn(conversation);
      if (current) return current;
      db.prepare("UPDATE asks SET state = 'open' WHERE number = (SELECT min(number) FROM asks WHERE conversation = ?)").run(conversation);
      return openIn(conversation);
    }),
    over,
    all: (): Ask[] => db.prepare(`${COLUMNS} ORDER BY number`).all().flatMap((row) => askOf(row) ?? []),
  };
}
export type Asks = ReturnType<typeof createAsks>;

import type { DatabaseSync } from "node:sqlite";

/** The bots each group had when it was last looked at, and when each last got a new subject. */
export function memberRows(db: DatabaseSync) {
  const rows = {
    of: db.prepare("SELECT bot, last_at AS lastAt FROM members WHERE channel = ? AND slot = ?"),
    add: db.prepare("INSERT INTO members (channel, slot, bot) VALUES (?, ?, ?) ON CONFLICT DO NOTHING"),
    gave: db.prepare("INSERT INTO members (channel, slot, bot, last_at) VALUES (?, ?, ?, ?) ON CONFLICT (channel, slot, bot) DO UPDATE SET last_at = excluded.last_at"),
    drop: db.prepare("DELETE FROM members WHERE channel = ? AND slot = ? AND bot = ?"),
    forget: db.prepare("DELETE FROM members WHERE channel = ? AND slot = ?"),
  };
  const of = (channel: string, slot: string) => new Map((rows.of.all(channel, slot) as { bot: string; lastAt: number | null }[]).map(({ bot, lastAt }) => [bot, lastAt]));
  return {
    of,
    /** Brings a team up to date, and says who joined since the last look. The first look tells of nobody, and one that
     * cannot take a subject yet is told of once it can. */
    meet(channel: string, slot: string, now: readonly string[], ready: (bot: string) => boolean): string[] {
      const known = of(channel, slot), joined = known.size ? now.filter((bot) => !known.has(bot) && ready(bot)) : [];
      for (const bot of known.size ? joined : now) rows.add.run(channel, slot, bot);
      for (const bot of known.keys()) if (!now.includes(bot)) rows.drop.run(channel, slot, bot);
      return joined;
    },
    gave(channel: string, slot: string, bot: string, at: number): void { rows.gave.run(channel, slot, bot, at); },
    /** Others fill the slot now. */
    forget(channel: string, slot: string): void { rows.forget.run(channel, slot); },
  };
}

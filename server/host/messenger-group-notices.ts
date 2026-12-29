// Tells who has to look of what happens to the groups of a messenger, in their inbox (2026-12-27-96, section 1).
import type { MessengerDb } from "../messengers/db.ts";
import { groupTitle } from "../messengers/group-view.ts";
import { personKeyOf } from "../person-key.ts";
import { serverLine, type LineLanguage, type ServerLineKey } from "../server-lines.ts";
import type { PersonInbox } from "./person-inbox.ts";

/** "out": it was taken out, or the group is no more. "joined": the service made it one with another group. "silenced": someone there asked it to be quiet. "endless": it stopped
 * answering a conversation without end. "lapsed": who answered for the group may no longer. */
export type GroupNotice = "out" | "joined" | "silenced" | "endless" | "lapsed" | "unintroduced";
const NOTICES = {
  out: "server.messengers.group.outNotice", joined: "server.messengers.group.joinedNotice", silenced: "server.messengers.group.silencedNotice", endless: "server.messengers.group.endlessNotice", lapsed: "server.messengers.group.lapsedNotice", unintroduced: "server.messengers.group.unintroducedNotice",
} as const satisfies Record<GroupNotice, ServerLineKey>;
const HOUR_MS = 60 * 60_000, DAY_MS = 24 * HOUR_MS;

export interface MessengerGroupNoticesDeps {
  db: MessengerDb["db"];
  inbox(): Pick<PersonInbox, "tellOnce" | "deliver">;
  channelOf(group: string): { id: string; name: string } | null;
  /** Ids of people. */
  toTell(group: string): string[];
  /** The groups of the channel nobody decided on. */
  pendingIn(channel: string): readonly string[];
  nameOf(group: string): string | null;
  language: LineLanguage;
  log?(line: string): void;
}

export function createMessengerGroupNotices({ db, inbox, channelOf, toTell, pendingIn, nameOf, language, log = console.warn }: MessengerGroupNoticesDeps) {
  const notice = (title: string, text: string) => ({ kind: "notice", from: { name: "DmzBot" }, notify: "incident", title, text }) as const;
  const timers = new Map<string, NodeJS.Timeout>();

  function later(channel: string, ms: number): void {
    clearTimeout(timers.get(channel));
    const timer = setTimeout(() => { timers.delete(channel); look(channel); }, ms);
    timer.unref();
    timers.set(channel, timer);
  }

  /** Tells what is owed of a channel, or waits for its day. */
  function look(id: string): void {
    try {
      const last = db.prepare("SELECT at FROM group_notices WHERE channel = ? AND owed = 1").get(id)?.at as number | undefined, now = Date.now();
      if (last === undefined) return;
      // A clock set back does not hold it for longer than that.
      if (last <= now && now - last < DAY_MS) { later(id, last + DAY_MS - now); return; }
      const groups = pendingIn(id), channel = groups.length ? channelOf(groups[0]!) : null, people = channel ? toTell(groups[0]!) : [];
      for (const one of people) {
        const person = personKeyOf(one), lang = language(person), params = { channel: channel!.name, count: groups.length };
        // By the notice before it: stopped before the next line, the server does not tell it twice.
        inbox().tellOnce(person, `messenger-groups:${id}:${last}`, notice(
          serverLine(lang, "server.messengers.group.pendingTitle", params), serverLine(lang, groups.length === 1 ? "server.messengers.group.pendingNotice.one" : "server.messengers.group.pendingNotice", params),
        ));
      }
      if (!channel) db.prepare("UPDATE group_notices SET owed = 0 WHERE channel = ?").run(id);
      else db.prepare("UPDATE group_notices SET at = ?, owed = ? WHERE channel = ?").run(now, people.length ? 0 : 1, id);
      if (channel && !people.length) later(id, DAY_MS);
    } catch (error) {
      log(`messengers: the groups that wait for a decision could not be told (${error instanceof Error ? error.name : "unknown"}); it is tried again`);
      later(id, HOUR_MS);
    }
  }

  return {
    /** The bot was put in a group. Security: anyone can put a number in as many as they like, so a channel tells it once a
     * day, with how many there are and not what they are called. Those that come later that day are in the next one. */
    pending(group: string): void {
      const channel = channelOf(group);
      if (!channel) return;
      db.prepare("INSERT INTO group_notices (channel, at, owed) VALUES (?, 0, 1) ON CONFLICT (channel) DO UPDATE SET owed = 1").run(channel.id);
      look(channel.id);
    },
    /** What was owed when the server stopped. Call it once there is an inbox to tell. */
    start(): void {
      for (const { channel } of db.prepare("SELECT channel FROM group_notices WHERE owed = 1").all()) look(String(channel));
    },
    close(): void {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    },

    /** `once`: what tells this time apart, for one that may be told of again. */
    tell(group: string, what: GroupNotice, once?: number): void {
      const channel = channelOf(group);
      if (!channel) return;
      const name = groupTitle(nameOf(group));
      for (const id of toTell(group)) {
        const person = personKeyOf(id), lang = language(person), params = { channel: channel.name, group: name === null ? serverLine(lang, "server.messengers.group.unnamed") : `"${name}"` };
        const line = notice(serverLine(lang, "server.messengers.group.title", params), serverLine(lang, NOTICES[what], params));
        if (once === undefined) inbox().deliver(person, line);
        else inbox().tellOnce(person, `messenger-group:${group}:${what}:${once}`, line);
      }
    },
  };
}

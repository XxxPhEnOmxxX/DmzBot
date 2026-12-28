// Tells who has to look of what happens to the groups of a messenger, in their inbox (2026-12-27-96, section 1).
import { groupTitle } from "../messengers/group-view.ts";
import { personKeyOf } from "../person-key.ts";
import { serverLine, type LineLanguage, type ServerLineKey } from "../server-lines.ts";
import type { PersonInbox } from "./person-inbox.ts";

/** "out": it was taken out, or the group is no more. "silenced": someone there asked it to be quiet. "endless": it stopped
 * answering a conversation without end. "lapsed": who answered for the group may no longer. */
export type GroupNotice = "out" | "silenced" | "endless" | "lapsed";
const NOTICES = {
  out: "server.messengers.group.outNotice", silenced: "server.messengers.group.silencedNotice", endless: "server.messengers.group.endlessNotice", lapsed: "server.messengers.group.lapsedNotice",
} as const satisfies Record<GroupNotice, ServerLineKey>;
const DAY_MS = 24 * 60 * 60_000;

export interface MessengerGroupNoticesDeps {
  inbox(): Pick<PersonInbox, "tellOnce" | "deliver">;
  channelOf(group: string): { id: string; name: string } | null;
  /** Ids of people. */
  toTell(group: string): string[];
  /** How many groups of the channel nobody decided on. */
  pendingIn(channel: string): number;
  nameOf(group: string): string | null;
  language: LineLanguage;
  now?(): number;
}

export function createMessengerGroupNotices({ inbox, channelOf, toTell, pendingIn, nameOf, language, now = Date.now }: MessengerGroupNoticesDeps) {
  const notice = (title: string, text: string) => ({ kind: "notice", from: { name: "DmzBot" }, notify: "incident", title, text }) as const;
  return {
    /** The bot was put in a group. Security: anyone can put a number in as many as they like, so a channel tells it once a
     * day, with how many there are and not what they are called. */
    pending(group: string): void {
      const channel = channelOf(group);
      if (!channel) return;
      const count = pendingIn(channel.id), day = Math.floor(now() / DAY_MS);
      for (const id of toTell(group)) {
        const person = personKeyOf(id), lang = language(person), params = { channel: channel.name, count };
        inbox().tellOnce(person, `messenger-groups:${channel.id}:${day}`, notice(
          serverLine(lang, "server.messengers.group.pendingTitle", params), serverLine(lang, count === 1 ? "server.messengers.group.pendingNotice.one" : "server.messengers.group.pendingNotice", params),
        ));
      }
    },

    tell(group: string, what: GroupNotice): void {
      const channel = channelOf(group);
      if (!channel) return;
      const name = groupTitle(nameOf(group));
      for (const id of toTell(group)) {
        const person = personKeyOf(id), lang = language(person), params = { channel: channel.name, group: name === null ? serverLine(lang, "server.messengers.group.unnamed") : `"${name}"` };
        inbox().deliver(person, notice(serverLine(lang, "server.messengers.group.title", params), serverLine(lang, NOTICES[what], params)));
      }
    },
  };
}

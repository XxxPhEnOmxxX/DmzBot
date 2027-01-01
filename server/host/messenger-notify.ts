// Tells a user something by the channel they prefer, beside the web, where it always is (spec 2026-12-27-97, section 8).
// They chose one channel: when that one does not take it, no other is tried. Who chose none is answered where they wrote.
import type { DatabaseSync } from "node:sqlite";

import type { ServerLineKey } from "../server-lines.ts";
import type { Outbox } from "../messengers/outbox.ts";
import type { NotStarted, StartRequest, Starts } from "../messengers/starts.ts";

export interface NotifyDeps {
  /** The channel the person prefers, by its kind; "web" is the web alone. */
  preferred(personKey: string): string | undefined;
  /** When the quiet hours this moment falls in end; null outside them. */
  quietUntil(personKey: string, at: number): number | null;
  /** The direct conversations they have on channels of that kind which this bot serves, the one it talks in first. */
  placesOf(person: { id: string }, kind: string, bot: string): readonly string[];
  start: Starts["start"];
  answer: Outbox["enqueue"];
}
export interface Told extends Pick<StartRequest, "bot" | "origin" | "text" | "files" | "from"> {
  person: { key: string; id: string };
  /** The messenger conversation their last message in this thread came by; none: it came by the web, or nobody wrote it. */
  wrote?: string;
}
/** `web`: they asked for nowhere else. `kept`: only there, and why. */
export type Notified = { is: "going" } | { is: "web" } | { is: "kept"; channel: string; why: NotStarted };

export function createMessengerNotify({ preferred, quietUntil, placesOf, start, answer }: NotifyDeps) {
  return function notify({ person, bot, origin, text, files, from, wrote }: Told): Notified {
    const channel = preferred(person.key), until = quietUntil(person.key, Date.now());
    if (channel === undefined && wrote !== undefined) {
      // An answer to nothing: no start, so it takes no leave to write first and counts for no limit.
      answer({ conversation: wrote, purpose: "reply", bot, person: person.id, answering: null, unprompted: true, text, ...(files?.length ? { files } : {}), ...(from ? { from } : {}), ...(until === null ? {} : { waitsUntil: until }) });
      return { is: "going" };
    }
    if (channel === undefined || channel === "web") return { is: "web" };
    if (origin === null) return { is: "kept", channel, why: "no-permission" };
    let why: NotStarted | undefined;
    for (const conversation of placesOf(person, channel, bot)) {
      const done = start({
        conversation, purpose: "notify-user", bot, person: person.id, origin, text, ...(files?.length ? { files } : {}), ...(from ? { from } : {}), ...(until === null ? {} : { notBefore: until }),
      });
      if (done.ok) return { is: "going" };
      why ??= done.why;
    }
    return { is: "kept", channel, why: why ?? "not-linked" };
  };
}
export type MessengerNotify = ReturnType<typeof createMessengerNotify>;

/** What the person reads on the web when it stayed there. Any other reason is the rule of who administers the channel. */
export const WHY_KEPT: Partial<Record<NotStarted, ServerLineKey>> = {
  "not-linked": "server.messengers.notToldUnlinked", "never-wrote": "server.messengers.notToldUnlinked", asked: "server.messengers.notToldAsked", "channel-off": "server.messengers.notToldOff",
};

export interface PlacesDeps {
  channels(): readonly { id: string; kind: string; on: boolean }[];
  serves(channel: string, bot: string, personId: string): boolean;
  spaceOf(channel: string): string;
  refsOf(personId: string): readonly { space: string; ref: string }[];
}
/** Where it may be told is only where they were already spoken with; whether it leaves is for the gate to say. */
export function toldPlacesOf(db: DatabaseSync, { channels, serves, spaceOf, refsOf }: PlacesDeps): NotifyDeps["placesOf"] {
  const find = db.prepare("SELECT v.id, v.owner = ? AS theirs, ifnull(v.last_at, 0) AS at FROM conversations v JOIN contacts k ON k.id = v.contact WHERE v.channel = ? AND v.kind = 'direct' AND k.ref = ?");
  return (person, kind, bot) => {
    const refs = refsOf(person.id);
    return channels().filter((one) => one.kind === kind && serves(one.id, bot, person.id))
      .flatMap(({ id }) => { const space = spaceOf(id); return refs.filter((one) => one.space === space).flatMap(({ ref }) => find.all(bot, id, ref)); })
      .sort((one, other) => Number(other.theirs) - Number(one.theirs) || Number(other.at) - Number(one.at)).map(({ id }) => String(id));
  };
}

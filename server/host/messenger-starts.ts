// What bots start on the messengers, as the server keeps it and tells of it: who had it done in the audit, whoever has to
// look when a link was stopped, and the yes that lets starts go on (spec 2026-12-27-97). Security invariant: the audit never
// has a phone, a name of someone outside nor a text, and nothing goes on before who let it is written down.
import type { AuditEntry } from "../identity/audit.ts";
import { channelNamed, type MessengerChannel, type MessengerLink } from "../identity/messengers.ts";
import type { MessengerDb } from "../messengers/db.ts";
import { createRestored } from "../messengers/restored.ts";
import type { StartOrigin } from "../messengers/start-rule.ts";
import { createStartLimits, type StartRecord } from "../messengers/starts.ts";
import { personKeyOf } from "../person-key.ts";
import { serverLine, type LineLanguage } from "../server-lines.ts";
import type { PersonInbox } from "./person-inbox.ts";

export interface MessengerStartsDeps {
  dataDir: string;
  store: Pick<MessengerDb, "db">;
  channels: { channel(id: string): Pick<MessengerChannel, "id" | "name"> | null; /** Ids of people. */ toTell(id: string): string[]; administers(personId: string): boolean };
  inbox(): Pick<PersonInbox, "tellOnce" | "over">;
  language: LineLanguage;
  botName(id: string): string | null;
  /** The id of who has this key. */
  idOf(key: string): string | null;
  recordAudit: (entry: AuditEntry) => void;
  /** What waited may go now: of this channel, or of all. */
  resumed(channel: string | null): void;
}

const about = (link: string) => `messenger-starts:${link}`;
/** What it was for, by an id of the server's own. */
const sourceOf = (origin: StartOrigin): { source?: string } => (origin.way === "order" ? {} : { source: origin.way === "own" ? origin.demand : origin.automation });

export function createMessengerStarts({ dataDir, store, channels, inbox, language, botName, idOf, recordAudit, resumed }: MessengerStartsDeps) {
  const at = (channel: string) => channelNamed(channels.channel(channel) ?? { id: channel, name: "" });
  const botAt = (id: string) => ({ bot: botName(id) ?? "", botId: id });
  const linked = ({ to }: MessengerLink) => ("bot" in to ? botAt(to.bot) : { scope: "own" });
  const restored = createRestored({ dataDir, administers: channels.administers, record: (actor) => recordAudit({ actor, event: "agents.messenger-starts-released" }) });
  const limits = createStartLimits({ store, restored: restored.heldAfterRestore });

  return {
    limits,
    heldAfterRestore: restored.heldAfterRestore,

    record(entry: StartRecord): void {
      const { channel, bot } = entry;
      if (entry.event === "stopped") return recordAudit({ actor: "system", event: "agents.messenger-starts-stopped", details: { ...at(channel), ...botAt(bot), link: entry.link } });
      if (entry.event === "settled") return recordAudit({ actor: "system", event: "agents.messenger-start-settled", details: { ...at(channel), ...botAt(bot), start: entry.start, result: entry.state, ...(entry.why ? { why: entry.why } : {}) } });
      const { origin, start, contact, fresh, relation } = entry, by = origin.person === undefined ? null : idOf(origin.person);
      recordAudit({ actor: by ?? "system", event: "agents.messenger-started", details: { ...at(channel), ...botAt(bot), start, contact, fresh, way: origin.way, ...(relation ? { relation } : {}), ...sourceOf(origin) } });
    },

    /** A link sent one text to many people who never wrote. */
    stopped(link: MessengerLink): void {
      const channel = channels.channel(link.channel)?.name ?? "";
      for (const id of channels.toTell(link.channel)) {
        const person = personKeyOf(id), words = language(person), bot = "bot" in link.to ? botName(link.to.bot) ?? "" : serverLine(words, "server.messengers.change.ownBot");
        inbox().tellOnce(person, about(link.id), {
          kind: "notice", from: { name: "DmzBot" }, notify: "incident",
          title: serverLine(words, "server.messengers.startsStoppedTitle", { channel, bot }), text: serverLine(words, "server.messengers.startsStoppedNotice", { channel, bot }),
        });
      }
    },

    /** Whoever asks may manage the channel: that was seen to (operations.ts). */
    letLink(by: string, link: MessengerLink): void {
      recordAudit({ actor: by, event: "agents.messenger-starts-resumed", details: { ...at(link.channel), ...linked(link), link: link.id } });
      limits.release(link.id);
      inbox().over(about(link.id));
      resumed(link.channel);
    },
    letAll(by: string): void {
      if (restored.release(by) === "released") resumed(null);
    },
  };
}
export type MessengerStarts = ReturnType<typeof createMessengerStarts>;

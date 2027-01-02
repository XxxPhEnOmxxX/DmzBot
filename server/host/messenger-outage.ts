// Tells who has to look that a channel is out or limited, in their inbox, and ends the notice when the channel is back.
import { serverLine, type LineLanguage, type ServerLineKey } from "../server-lines.ts";
import type { Outage } from "../messengers/supervisor.ts";
import { personKeyOf } from "../person-key.ts";
import type { PersonInbox } from "./person-inbox.ts";

const NOTICES = {
  down: "server.messengers.downNotice", banned: "server.messengers.bannedNotice",
  "signed-out": "server.messengers.signedOutNotice", credentials: "server.messengers.credentialsNotice", "in-use": "server.messengers.inUseNotice", limited: "server.messengers.limitedNotice", unpaid: "server.messengers.unpaidNotice",
} as const satisfies Record<Outage, ServerLineKey>;
const WHYS = Object.keys(NOTICES) as Outage[];
const about = (channel: string, why: Outage) => `messenger:${channel}:${why}`;

export interface MessengerOutageDeps {
  inbox(): Pick<PersonInbox, "tellOnce" | "over">;
  channels: { channel(id: string): { name: string } | null; /** Ids of people. */ toTell(id: string): string[] };
  language: LineLanguage;
}

export function createMessengerOutage(deps: MessengerOutageDeps) {
  const over = (channel: string, but?: Outage) => { for (const why of WHYS) if (why !== but) deps.inbox().over(about(channel, why)); };
  return {
    out(channel: string, why: Outage): void {
      const name = deps.channels.channel(channel)?.name;
      if (name === undefined) return;
      over(channel, why);
      for (const id of deps.channels.toTell(channel)) {
        const person = personKeyOf(id), language = deps.language(person);
        deps.inbox().tellOnce(person, about(channel, why), {
          kind: "notice", from: { name: "DmzBot" }, notify: "incident",
          // Connecting again ends neither a limit nor a missing payment.
          ...(why === "limited" || why === "unpaid" ? {} : { channel }),
          title: serverLine(language, why === "limited" || why === "unpaid" ? "server.messengers.limitedTitle" : "server.messengers.outTitle", { channel: name }), text: serverLine(language, NOTICES[why], { channel: name }),
        });
      }
    },
    over: (channel: string): void => over(channel),
  };
}

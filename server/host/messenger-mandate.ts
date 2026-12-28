// A channel's link that answers whoever is linked to nobody, as an automation of whoever opened it (ADR 0021, ADR 0035):
// it does what its mandate allows, in their name, and answers nobody unknown while they may not open one.
import type { Mandate } from "../../shared/mandate.ts";
import type { MessengerLink, Messengers } from "../identity/messengers.ts";
import type { MessengerDb } from "../messengers/db.ts";
import { personKeyOf } from "../person-key.ts";
import { type AutomationAuthority, type AutomationItem, savedPause } from "./automation-authority.ts";

export interface MessengerMandateDeps {
  messengers: Pick<Messengers, "channels" | "linksOf">;
  authority: Pick<AutomationAuthority, "register" | "check" | "blocked">;
  db: MessengerDb["db"];
}
type Open = MessengerLink & { to: { bot: string }; mandate: Mandate; mandateBy: string };
const isOpen = (link: MessengerLink): link is Open => link.strangers && "bot" in link.to && link.mandate !== null && link.mandateBy !== null;

export function createMessengerMandate({ messengers, authority, db }: MessengerMandateDeps) {
  const itemOf = (link: Open, name: string): AutomationItem => {
    const why = db.prepare("SELECT why FROM pauses WHERE link = ?").get(link.id)?.why, pausedReason = savedPause(why);
    return { id: link.id, name, botId: link.to.bot, createdBy: personKeyOf(link.mandateBy), enabled: why === undefined, ...(pausedReason ? { pausedReason } : {}) };
  };
  const open = () => messengers.channels().flatMap((channel) => messengers.linksOf(channel.id).filter(isOpen).map((link) => ({ link, name: channel.name })));
  const find = (id: string) => open().find(({ link }) => link.id === id);

  authority.register({
    kind: "messenger",
    list: () => open().map(({ link, name }) => itemOf(link, name)),
    pause(id, reason) { db.prepare("INSERT INTO pauses (link, why, at) VALUES (?, ?, ?) ON CONFLICT (link) DO UPDATE SET why = excluded.why").run(id, reason, Date.now()); },
    resume(id) { db.prepare("DELETE FROM pauses WHERE link = ?").run(id); },
    // A message that came meanwhile is refused as it is read; none waits here.
    cancelQueued() {},
  });

  return {
    /** What the link lets whoever is unknown ask for, and in whose name; undefined for any that is not open. */
    standing(id: string): { mandate: Mandate; by: string } | undefined {
      const found = find(id);
      return found && { mandate: found.link.mandate, by: personKeyOf(found.link.mandateBy) };
    },
    /** Who answers for what is done by this link, read at every use. Null when nobody may now. */
    responsible(id: string): string | null {
      const found = find(id), item = found && itemOf(found.link, found.name);
      return item?.createdBy && !authority.blocked("messenger", item) ? item.createdBy : null;
    },
    /** Whether it answers someone unknown now. Pauses it, or takes the pause back, and tells of it. */
    takes: (id: string): boolean => find(id) !== undefined && authority.check("messenger", id) === undefined,
  };
}
export type MessengerMandate = ReturnType<typeof createMessengerMandate>;

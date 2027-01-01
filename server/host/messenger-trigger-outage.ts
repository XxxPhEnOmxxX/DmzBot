// A channel that fell wakes the bots whose triggers wait for that (2026-12-27-99), at the very moment who has to look is
// told (messenger-outage.ts). An outage is written down until the channel is back, with the reason that was told, so it
// wakes each of them once and says each reason once, also when the server restarts in the middle of it: the start of the
// server says again what the channel is refused for, and here it is found to have been told, or not.
import { randomUUID } from "node:crypto";

import type { MessengerTrigger } from "../identity/messenger-triggers.ts";
import type { MessengerDb } from "../messengers/db.ts";
import type { Outage } from "../messengers/supervisor.ts";
import type { TriggerEvents } from "../messengers/trigger-events.ts";
import type { TriggerContent } from "./messenger-trigger-prompt.ts";

export interface TriggerOutageDeps {
  store: Pick<MessengerDb, "db" | "transaction">;
  events: Pick<TriggerEvents, "add">;
  triggersOf(channel: string): readonly Pick<MessengerTrigger, "id" | "kind" | "enabled">[];
  /** Who has to look hears whatever becomes of the triggers. */
  notice: { out(channel: string, why: Outage): void; over(channel: string): void };
  /** Something was added. */
  changed(): void;
  /** Lets go of the work about this channel that did not begin. */
  cancel(channel: string): void;
}

export function createTriggerOutage({ store: { db, transaction }, events, triggersOf, notice, changed, cancel }: TriggerOutageDeps) {
  function guarded(channel: string, work: () => void): void {
    try { work(); } catch (error) { console.error(`channel triggers: the outage of ${channel} was not followed (${error instanceof Error ? error.name : "error"})`); }
  }
  const wasTold = (channel: string, why: Outage) => db.prepare("SELECT 1 FROM trigger_outages WHERE channel = ? AND why = ?").get(channel, why) !== undefined;
  /** `said` is empty when who has to look could not be told, for the next time to try again. */
  function fell(channel: string, why: Exclude<Outage, "limited">, said: Outage | ""): void {
    const at = Date.now(), content: TriggerContent = { is: "fell", why };
    transaction(() => {
      if (db.prepare("INSERT INTO trigger_outages (channel, why, at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING").run(channel, said, at).changes === 0) {
        db.prepare("UPDATE trigger_outages SET why = ? WHERE channel = ?").run(said, channel);
        return;
      }
      for (const { id, kind, enabled } of triggersOf(channel)) if (kind === "down" && enabled) events.add(id, channel, { id: randomUUID(), sender: null, at, content });
    });
    changed();
  }
  function back(channel: string): void {
    if (db.prepare("DELETE FROM trigger_outages WHERE channel = ?").run(channel).changes > 0) cancel(channel);
  }
  return {
    out(channel: string, why: Outage): void {
      let told = false;
      guarded(channel, () => { told = wasTold(channel, why); });
      if (told) return;
      let said: Outage | "" = "";
      // Limited, it still answers.
      try { notice.out(channel, why); said = why; } finally { guarded(channel, () => { if (why === "limited") back(channel); else fell(channel, why, said); }); }
    },
    over(channel: string): void {
      try { notice.over(channel); } finally { guarded(channel, () => { back(channel); }); }
    },
  };
}

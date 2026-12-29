// What wakes a bot from a channel (identity/messenger-triggers.ts) as an automation of whoever answers for it (ADR 0021).
// Security invariant: every change a person makes goes through here, since one that changes hands loses its mandate and
// its waiting runs with it, and the former responsible does not find the mandate there on taking it back.
import type { Mandate } from "../../shared/mandate.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import type { TriggerInput, TriggerPatch } from "../../shared/messenger-triggers.ts";
import type { AutomationPause } from "../../shared/routines.ts";
import type { AuditEntry } from "../identity/audit.ts";
import type { MessengerTrigger, MessengerTriggers } from "../identity/messenger-triggers.ts";
import type { Messengers } from "../identity/messengers.ts";
import { personKeyOf } from "../person-key.ts";
import type { AutomationAuthority, AutomationItem } from "./automation-authority.ts";

const KIND = "messenger-trigger";

export interface MessengerTriggerAuthorityDeps {
  triggers: MessengerTriggers;
  messengers: Pick<Messengers, "channel" | "channels">;
  authority: Pick<AutomationAuthority, "register" | "check" | "claim" | "removed">;
  /** Drops the runs of it that did not start. */
  cancelQueued(id: string): void;
  mandateOf(id: string): Mandate | undefined;
  audit(entry: AuditEntry): void;
}

export function createMessengerTriggerAuthority({ triggers, messengers, authority, cancelQueued, mandateOf, audit }: MessengerTriggerAuthorityDeps) {
  const itemOf = ({ id, name, bot, responsible, enabled, pausedReason, channel }: MessengerTrigger): AutomationItem => {
    const owner = messengers.channel(channel)?.owner ?? null, needs: Permission = owner === null ? "connectors.manage" : "connections.own";
    return { id, name, botId: bot, createdBy: personKeyOf(responsible), enabled, ...(pausedReason ? { pausedReason } : {}), needs, ...(owner === null ? {} : { home: personKeyOf(owner) }) };
  };
  authority.register({
    kind: KIND,
    list: () => messengers.channels().flatMap(({ id }) => triggers.forChannel(id)).map(itemOf),
    pause(id, reason) { triggers.pause(id, reason); cancelQueued(id); },
    resume: (id) => { triggers.resume(id); },
    cancelQueued,
  });

  /** Runs a change of `by`, and tells the automations when it left it with somebody else. */
  function changing(by: string, id: string, change: () => MessengerTrigger): MessengerTrigger {
    const before = triggers.byId(id), mandate = mandateOf(id), after = change();
    if (before && before.responsible !== after.responsible) {
      authority.claim(KIND, { ...itemOf(after), createdBy: personKeyOf(before.responsible) }, { createdBy: personKeyOf(after.responsible) });
      cancelQueued(id);
      if (mandate) audit({ actor: by, event: "agents.mandate-changed", details: { automation: id, kind: KIND, changed: "removed" } });
    }
    return after;
  }

  return {
    add: (by: string, link: string, input: TriggerInput): MessengerTrigger => triggers.add(by, link, input),
    change: (by: string, id: string, revision: number, patch: TriggerPatch): MessengerTrigger => changing(by, id, () => triggers.change(by, id, revision, patch)),
    take: (by: string, id: string, revision: number): MessengerTrigger => changing(by, id, () => triggers.take(by, id, revision)),
    turn(by: string, id: string, revision: number, on: boolean): MessengerTrigger {
      const after = changing(by, id, () => triggers.turn(by, id, revision, on));
      if (!on) cancelQueued(id);
      return after;
    },
    remove(by: string, id: string, revision: number): void {
      triggers.remove(by, id, revision);
      authority.removed(id);
      cancelQueued(id);
    },
    /** Why it may not run now, asked right before it does. One that is gone, by itself or with its link, answers for
     * nobody. */
    check: (id: string): AutomationPause | undefined => (triggers.byId(id) ? authority.check(KIND, id) : "no-author"),
  };
}
export type MessengerTriggerAuthority = ReturnType<typeof createMessengerTriggerAuthority>;

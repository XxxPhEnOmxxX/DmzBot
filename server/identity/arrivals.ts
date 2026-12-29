// What whoever invites asked for a person before they come in (2026-12-27-90): a group with a role, and channels. It is
// kept apart from the groups themselves, so nobody who only reads a group meets someone who has not accepted yet, and is
// carried out once they have (host/arrival-host.ts). Security: the authority is asked for here and again as it is done.
import type { DatabaseSync } from "node:sqlite";

import type { Arrival } from "../../shared/identity/types.ts";
import { appendAudit } from "./audit.ts";
import { withTransaction } from "./db.ts";
import { authorityOf, holds } from "./delegation.ts";
import { managesUnitAs } from "./manages.ts";
import type { createMessengers } from "./messengers.ts";
import type { createOrg, UnitRole } from "./org.ts";

/** What of the request cannot be asked by this person, and whether it is not theirs to give or is not there. */
export interface ArrivalRefusal { status: "arrival-denied" | "arrival-missing"; reason: "unit" | "role" | "channels" }

/** `waits`, `done`, or why it was not done. */
export type ArrivalState = string;
export interface KeptArrival {
  /** Who asked last: it is done in their name. */
  by: string;
  unit: string | null;
  role: UnitRole | null;
  unitState: ArrivalState | null;
  channels: { id: string; state: ArrivalState }[];
}

export interface ArrivalDeps {
  org: Pick<ReturnType<typeof createOrg>, "read">;
  messengers: Pick<ReturnType<typeof createMessengers>, "channel" | "maySee" | "mayManage">;
  now?: () => number;
}

export type Arrivals = ReturnType<typeof createArrivals>;

export function createArrivals(db: DatabaseSync, { org, messengers, now = Date.now }: ArrivalDeps) {
  const drop = (personId: string): boolean => Number(db.prepare("DELETE FROM person_arrivals WHERE person_id = ?").run(personId).changes) > 0;

  return {
    /** Null when `by` may ask for all of it now: the rules of org.setPerson and of the channels. */
    check(by: string, wish: Arrival): ArrivalRefusal | null {
      if (wish.unit !== undefined) {
        const snapshot = org.read(), unit = snapshot.units.get(wish.unit), authority = authorityOf(db, by);
        if (!unit || unit.archived) return { status: "arrival-missing", reason: "unit" };
        if (wish.role === "responsible") {
          if (!holds(authority, "org.manage")) return { status: "arrival-denied", reason: "role" };
        } else if (!managesUnitAs(db, snapshot, authority, unit.id)) return { status: "arrival-denied", reason: "unit" };
      }
      for (const id of wish.channels ?? []) {
        // Security: a person's own channel is not there for anybody, its owner included: it serves nobody else.
        if (messengers.channel(id)?.owner !== null || !messengers.maySee(by, id)) return { status: "arrival-missing", reason: "channels" };
        if (!messengers.mayManage(by, id)) return { status: "arrival-denied", reason: "channels" };
      }
      return null;
    },

    /** Puts `wish` in the place of what was asked before; with null, or nothing in it, nothing is asked. Whoever calls has
     * checked it, in the same turn of the server. */
    keep(by: string, personId: string, wish: Arrival | null): void {
      withTransaction(db, () => {
        const dropped = drop(personId), { unit, role = "member", channels = [] } = wish ?? {};
        if (unit === undefined && !channels.length) {
          if (dropped) appendAudit(db, { actor: by, event: "invite.arrival-dropped", target: personId }, now());
          return;
        }
        db.prepare(`INSERT INTO person_arrivals (person_id, unit_id, role, unit_state, "by", created_at) VALUES (?, ?, ?, ?, ?, ?)`)
          .run(personId, unit ?? null, unit === undefined ? null : role, unit === undefined ? null : "waits", by, now());
        const add = db.prepare("INSERT INTO person_arrival_channels (person_id, channel, state) VALUES (?, ?, 'waits')");
        for (const channel of channels) add.run(personId, channel);
        appendAudit(db, {
          actor: by, event: "invite.arrival-asked", target: personId,
          details: { ...(unit === undefined ? {} : { unit, role }), ...(channels.length ? { channels: channels.join(", ") } : {}) },
        }, now());
      });
    },

    of(personId: string): KeptArrival | null {
      const row = db.prepare(`SELECT unit_id, role, unit_state, "by" FROM person_arrivals WHERE person_id = ?`).get(personId);
      if (!row) return null;
      return {
        by: String(row.by), unit: row.unit_id as string | null, role: row.role as UnitRole | null, unitState: row.unit_state as string | null,
        channels: db.prepare("SELECT channel, state FROM person_arrival_channels WHERE person_id = ? ORDER BY rowid").all(personId)
          .map(({ channel, state }) => ({ id: String(channel), state: String(state) })),
      };
    },

    /** Keeps how a part that waited ended, and audits it with that. False when it no longer waited. */
    settle(personId: string, part: { unit: ArrivalState } | { channel: string; state: ArrivalState }): boolean {
      return withTransaction(db, () => {
        const kept = db.prepare(`SELECT unit_id, role, "by" FROM person_arrivals WHERE person_id = ?`).get(personId);
        if (!kept) return false;
        const state = "unit" in part ? part.unit : part.state;
        const { changes } = "unit" in part
          ? db.prepare("UPDATE person_arrivals SET unit_state = ? WHERE person_id = ? AND unit_state = 'waits'").run(state, personId)
          : db.prepare("UPDATE person_arrival_channels SET state = ? WHERE person_id = ? AND channel = ? AND state = 'waits'").run(state, personId, part.channel);
        if (!Number(changes)) return false;
        appendAudit(db, {
          actor: String(kept.by), event: state === "done" ? "invite.arrival-done" : "invite.arrival-refused", target: personId,
          details: { ...("unit" in part ? { unit: String(kept.unit_id), role: String(kept.role) } : { channel: part.channel }), ...(state === "done" ? {} : { reason: state }) },
        }, now());
        return true;
      });
    },

    /** Who has come in and still has a part of it to be done. */
    waiting(): string[] {
      return db.prepare(`SELECT a.person_id AS id FROM person_arrivals a JOIN people p ON p.id = a.person_id
        WHERE p.state = 'active' AND (a.unit_state = 'waits'
          OR EXISTS (SELECT 1 FROM person_arrival_channels c WHERE c.person_id = a.person_id AND c.state = 'waits'))
        ORDER BY a.created_at, a.rowid`).all().map(({ id }) => String(id));
    },
  };
}

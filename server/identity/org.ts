// The groups of people and bots (ADR 0014). Every write checks who asks, and shares one transaction with the version of
// the structure and its audit line. Reads come from a snapshot in memory, rebuilt when the version moves.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import type { AuditEventName } from "../../shared/identity/audit-events.ts";
import { appendAudit, type AuditEntry } from "./audit.ts";
import { transactionMark, withTransaction } from "./db.ts";
import { authorityOf, holds, type Authority } from "./delegation.ts";
import { managesUnitAs } from "./manages.ts";
import { getPerson } from "./people.ts";

/** Technical ceilings (ADR 0014, item 1.3). `units` counts the living groups; `people` counts one group's list. */
export const ORG_LIMITS = { depth: 5, units: 500, people: 2000, name: 60, label: 40 } as const;

export type UnitRole = "member" | "responsible";
export type UnitLevel = "view" | "chat";

export interface Unit {
  id: string;
  parentId: string | null;
  name: string;
  /** Free text such as "Branch" or "Shift": no rule reads it. */
  label: string;
  defaultLevel: UnitLevel;
  archived: boolean;
  /** Still being put together, and never activated: not a pause, which is paused-bots.json's. */
  assembling: boolean;
}

export interface OrgSnapshot {
  version: number;
  units: ReadonlyMap<string, Unit>;
  /** Group id to person id to role. Disabled people stay listed. */
  people: ReadonlyMap<string, ReadonlyMap<string, UnitRole>>;
  /** Group id to the bot that coordinates it. */
  coordinators: ReadonlyMap<string, string>;
}

export type OrgRefusal = "denied" | "missing" | "person" | "name" | "cycle" | "depth" | "units" | "people" | "not-empty" | "outside" | "responsible" | "bot";

const REFUSALS: Record<OrgRefusal, string> = {
  denied: "you do not manage this",
  missing: "there is no such group",
  person: "there is no such active person",
  name: "the name or label is empty, too long or already used beside it",
  cycle: "a group cannot be inside itself",
  depth: `groups go ${ORG_LIMITS.depth} deep at most`,
  units: `there are already ${ORG_LIMITS.units} groups`,
  people: `the group already has ${ORG_LIMITS.people} people`,
  "not-empty": "the group still has groups or bots in it",
  outside: "the bot is not in the group",
  responsible: "a group with bots and no members needs a responsible",
  bot: "there is no such bot",
};

export class OrgError extends Error {
  readonly code: OrgRefusal;
  /** Whoever asks may do it, and only what it would go to is not there, or is not theirs to see. */
  readonly gone: boolean;
  // No parameter properties: Node's strip-only TypeScript mode only erases types.
  constructor(code: OrgRefusal, { gone = false }: { gone?: boolean } = {}) {
    super(REFUSALS[code]);
    this.name = "OrgError";
    this.code = code;
    this.gone = gone;
  }
}

export interface UnitInput {
  name: string;
  parentId?: string | null;
  label?: string;
  defaultLevel?: UnitLevel;
}

function load(db: DatabaseSync, version: number): OrgSnapshot {
  const units = new Map<string, Unit>();
  for (const row of db.prepare("SELECT id, parent_id, name, label, default_level, archived_at, assembling FROM org_units ORDER BY created_at, rowid").all()) {
    units.set(String(row.id), { id: String(row.id), parentId: row.parent_id as string | null, name: String(row.name), label: String(row.label), defaultLevel: row.default_level as UnitLevel, archived: row.archived_at !== null, assembling: row.assembling === 1 });
  }
  const people = new Map<string, Map<string, UnitRole>>();
  for (const row of db.prepare("SELECT unit_id, person_id, role FROM org_unit_people ORDER BY created_at, rowid").all()) {
    const list = people.get(String(row.unit_id)) ?? new Map<string, UnitRole>();
    people.set(String(row.unit_id), list.set(String(row.person_id), row.role as UnitRole));
  }
  const coordinators = new Map(db.prepare("SELECT unit_id, bot_id FROM org_coordinators").all().map((row) => [String(row.unit_id), String(row.bot_id)]));
  return { version, units, people, coordinators };
}

const living = (snapshot: OrgSnapshot): Unit[] => [...snapshot.units.values()].filter((unit) => !unit.archived);
const childrenOf = (snapshot: OrgSnapshot, id: string): Unit[] => living(snapshot).filter((unit) => unit.parentId === id);
/** How many levels the group and what is under it take. */
const heightOf = (snapshot: OrgSnapshot, id: string): number => 1 + Math.max(0, ...childrenOf(snapshot, id).map((child) => heightOf(snapshot, child.id)));
/** 1 at the top. */
const depthOf = (snapshot: OrgSnapshot, id: string | null): number => (id === null ? 0 : 1 + depthOf(snapshot, snapshot.units.get(id)!.parentId));

export function createOrg(db: DatabaseSync) {
  let cached: OrgSnapshot | null = null;
  let open: { mark: string; snapshot: OrgSnapshot } | null = null;
  let held: OrgSnapshot | null = null;

  /** What an open transaction shows is kept apart, and only until its next write: a rollback would take it back. */
  function read(): OrgSnapshot {
    if (held && !db.isTransaction) return held;
    const version = Number(db.prepare("SELECT version FROM org_version WHERE id = 1").get()!.version);
    if (db.isTransaction) {
      const mark = transactionMark(db);
      if (open?.mark !== mark) open = { mark, snapshot: load(db, version) };
      return open.snapshot;
    }
    open = null;
    if (cached?.version !== version) cached = load(db, version);
    return cached;
  }

  /** `work` asks for the structure many times of one moment: the version is asked once. Security invariant: nothing is held
   * once `work` returns, so no other reading, nor the rest of one that waits, sees a structure that is no longer there. */
  function reading<T>(work: () => T): T {
    if (held || db.isTransaction) return work();
    held = read();
    try {
      return work();
    } finally {
      held = null;
    }
  }

  function livingUnit(snapshot: OrgSnapshot, id: string): Unit {
    const unit = snapshot.units.get(id);
    if (!unit || unit.archived) throw new OrgError("missing");
    return unit;
  }

  function structure(actor: string): void {
    if (!holds(authorityOf(db, actor), "org.manage")) throw new OrgError("denied");
  }

  function mayManage(by: Authority, snapshot: OrgSnapshot, unitId: string): void {
    if (!managesUnitAs(db, snapshot, by, unitId)) throw new OrgError("denied");
  }

  const record = (actor: string, event: AuditEventName, target: string, details: AuditEntry["details"], now: number): void => {
    db.prepare("UPDATE org_version SET version = version + 1 WHERE id = 1").run();
    held = null;
    appendAudit(db, { actor, event, target, details }, now);
  };

  /** The name as stored, refused when empty, too long or used by a living group beside it. */
  function cleanName(snapshot: OrgSnapshot, raw: string, parentId: string | null, exceptId?: string): string {
    const name = raw.trim().normalize("NFC");
    const taken = living(snapshot).some((unit) => unit.id !== exceptId && unit.parentId === parentId && unit.name.toLocaleLowerCase() === name.toLocaleLowerCase());
    if (name.length < 1 || name.length > ORG_LIMITS.name || taken) throw new OrgError("name");
    return name;
  }

  function cleanLabel(raw: string): string {
    const label = raw.trim().normalize("NFC");
    if (label.length > ORG_LIMITS.label) throw new OrgError("name");
    return label;
  }

  return {
    read,
    reading,

    /** Several writes that land together or not at all. */
    transaction: <T>(work: () => T): T => withTransaction(db, work),

    /** It is born being put together, in the insert itself: at no moment does it exist and work. */
    createUnit(actor: string, input: UnitInput, now: number = Date.now()): Unit {
      return withTransaction(db, () => {
        structure(actor);
        const snapshot = read();
        const parentId = input.parentId ?? null;
        if (parentId !== null) livingUnit(snapshot, parentId);
        if (living(snapshot).length >= ORG_LIMITS.units) throw new OrgError("units");
        if (depthOf(snapshot, parentId) >= ORG_LIMITS.depth) throw new OrgError("depth");
        const name = cleanName(snapshot, input.name, parentId);
        const id = randomUUID();
        db.prepare("INSERT INTO org_units (id, parent_id, name, label, default_level, assembling, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)")
          .run(id, parentId, name, cleanLabel(input.label ?? ""), input.defaultLevel ?? "chat", now, now);
        record(actor, "org.unit-created", id, { name }, now);
        return read().units.get(id)!;
      });
    },

    changeUnit(actor: string, id: string, patch: Partial<UnitInput>, now: number = Date.now()): Unit {
      return withTransaction(db, () => {
        structure(actor);
        const snapshot = read();
        const before = livingUnit(snapshot, id);
        const parentId = patch.parentId === undefined ? before.parentId : patch.parentId;
        const moved = parentId !== before.parentId;
        if (moved && parentId !== null) {
          livingUnit(snapshot, parentId);
          for (let at: string | null = parentId; at !== null; at = snapshot.units.get(at)!.parentId) {
            if (at === id) throw new OrgError("cycle");
          }
          if (depthOf(snapshot, parentId) + heightOf(snapshot, id) > ORG_LIMITS.depth) throw new OrgError("depth");
        }
        const name = cleanName(snapshot, patch.name ?? before.name, parentId, id);
        const label = cleanLabel(patch.label ?? before.label);
        const level = patch.defaultLevel ?? before.defaultLevel;
        if (!moved && name === before.name && label === before.label && level === before.defaultLevel) return before;
        db.prepare("UPDATE org_units SET parent_id = ?, name = ?, label = ?, default_level = ?, updated_at = ? WHERE id = ?")
          .run(parentId, name, label, level, now, id);
        record(actor, "org.unit-changed", id, {
          name,
          ...(name !== before.name ? { previousName: before.name } : {}),
          ...(label !== before.label ? { label } : {}),
          ...(level !== before.defaultLevel ? { level } : {}),
          ...(moved ? { parent: parentId } : {}),
        }, now);
        return read().units.get(id)!;
      });
    },

    /** Ends the putting together of this group, or puts the mark back: the groups below keep their own. */
    setAssembling(actor: string, id: string, assembling: boolean, now: number = Date.now()): void {
      withTransaction(db, () => {
        const snapshot = read();
        const unit = livingUnit(snapshot, id);
        mayManage(authorityOf(db, actor), snapshot, id);
        if (unit.assembling === assembling) return;
        db.prepare("UPDATE org_units SET assembling = ?, updated_at = ? WHERE id = ?").run(assembling ? 1 : 0, now, id);
        record(actor, assembling ? "org.unit-held" : "org.unit-activated", id, { name: unit.name }, now);
      });
    },

    /** `bots` is how many bots are in the group: they live in the bot registry, outside identity.db. */
    archiveUnit(actor: string, id: string, { bots }: { bots: number }, now: number = Date.now()): void {
      withTransaction(db, () => {
        structure(actor);
        const snapshot = read();
        const unit = livingUnit(snapshot, id);
        if (bots > 0 || childrenOf(snapshot, id).length > 0) throw new OrgError("not-empty");
        db.prepare("UPDATE org_units SET archived_at = ?, updated_at = ? WHERE id = ?").run(now, now, id);
        db.prepare("DELETE FROM org_coordinators WHERE unit_id = ?").run(id);
        db.prepare("DELETE FROM org_unit_work WHERE unit_id = ?").run(id);
        record(actor, "org.unit-archived", id, { name: unit.name }, now);
      });
    },

    /** Runs `write`, the installation's setting about bots of different groups, only for `org.manage`. */
    reachChange(actor: string, reach: string, write: () => void, now: number = Date.now()): void {
      withTransaction(db, () => {
        structure(actor);
        write();
        record(actor, "org.reach-changed", "org", { reach }, now);
      });
    },

    /** Runs `write`, the group's context, only for who manages the living group in this same transaction. The text stays
     * out of the audit, and the structure's version does not move. */
    contextChange(actor: string, unitId: string, write: () => { bytes: number; version?: number }, now: number = Date.now()): void {
      withTransaction(db, () => {
        const snapshot = read();
        const unit = livingUnit(snapshot, unitId);
        mayManage(authorityOf(db, actor), snapshot, unitId);
        appendAudit(db, { actor, event: "org.context-changed", target: unitId, details: { name: unit.name, ...write() } }, now);
      });
    },

    /** The defaults for a group's new bots, under the same rule; the audit names the fields, never their text. */
    defaultsChange(actor: string, unitId: string, write: () => string[], now: number = Date.now()): void {
      withTransaction(db, () => {
        const snapshot = read();
        const unit = livingUnit(snapshot, unitId);
        mayManage(authorityOf(db, actor), snapshot, unitId);
        const fields = write();
        if (fields.length) appendAudit(db, { actor, event: "org.defaults-changed", target: unitId, details: { name: unit.name, fields: fields.join(",") } }, now);
      });
    },

    /** Runs `write`, whom the group's blocked work goes to (unit-work.ts), only for who manages the living group. What it
     * returns is the audit's; null when nothing changed. */
    workChange(actor: string, unitId: string, write: () => AuditEntry["details"] | null, now: number = Date.now()): void {
      withTransaction(db, () => {
        const snapshot = read();
        const unit = livingUnit(snapshot, unitId);
        mayManage(authorityOf(db, actor), snapshot, unitId);
        const details = write();
        if (details) record(actor, "org.work-changed", unitId, { name: unit.name, ...details }, now);
      });
    },

    /** A responsible is named and unnamed only by `org.manage` (ADR 0014, item 2.5). */
    setPerson(actor: string, unitId: string, personId: string, role: UnitRole, now: number = Date.now()): void {
      withTransaction(db, () => {
        const snapshot = read();
        const unit = livingUnit(snapshot, unitId);
        const before = snapshot.people.get(unitId)?.get(personId);
        if (role === "responsible" || before === "responsible") structure(actor);
        else mayManage(authorityOf(db, actor), snapshot, unitId);
        if (before === role) return;
        if ((!before || role === "responsible") && getPerson(db, personId)?.state !== "active") throw new OrgError("person", { gone: true });
        if (!before && (snapshot.people.get(unitId)?.size ?? 0) >= ORG_LIMITS.people) throw new OrgError("people");
        db.prepare("INSERT INTO org_unit_people (unit_id, person_id, role, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (unit_id, person_id) DO UPDATE SET role = excluded.role")
          .run(unitId, personId, role, now);
        record(actor, "org.person-set", personId, { name: unit.name, unit: unitId, role }, now);
      });
    },

    removePerson(actor: string, unitId: string, personId: string, now: number = Date.now()): void {
      withTransaction(db, () => {
        const snapshot = read();
        const unit = livingUnit(snapshot, unitId);
        const before = snapshot.people.get(unitId)?.get(personId);
        if (before === "responsible") structure(actor);
        else mayManage(authorityOf(db, actor), snapshot, unitId);
        if (!before) return;
        db.prepare("DELETE FROM org_unit_people WHERE unit_id = ? AND person_id = ?").run(unitId, personId);
        record(actor, "org.person-removed", personId, { name: unit.name, unit: unitId }, now);
      });
    },

    /** The bot changed group (the registry is the caller's): it coordinates none of the ones it left, and the change is
     * audited with what the bot gets by it. No authority is asked here, the move's was (routes/bot-unit.ts). */
    moveBot(actor: string, bot: { id: string; name: string }, to: string | null, now: number = Date.now(), gained: readonly string[] = []): void {
      withTransaction(db, () => {
        db.prepare("DELETE FROM org_coordinators WHERE bot_id = ? AND unit_id IS NOT ?").run(bot.id, to);
        record(actor, "org.bot-moved", bot.id, { bot: bot.name, ...(gained.length ? { resources: gained.join(", ") } : {}) }, now);
      });
    },

    /** The bot is gone from the registry: no group keeps it as coordinator. No authority is asked here, the delete's
     * was. Returns whether it coordinated one. */
    botDeleted(botId: string, now: number = Date.now()): boolean {
      return withTransaction(db, () => {
        const led = [...read().coordinators].find(([, id]) => id === botId)?.[0];
        if (led === undefined) return false;
        db.prepare("DELETE FROM org_coordinators WHERE bot_id = ?").run(botId);
        record("system", "org.coordinator-changed", led, { name: read().units.get(led)!.name, bot: null }, now);
        return true;
      });
    },

    /** `botUnitId` is the group the bot is in, read from the bot registry. `null` as the bot takes the coordinator away. */
    setCoordinator(actor: string, unitId: string, botId: string | null, { botUnitId }: { botUnitId?: string | null } = {}, now: number = Date.now()): void {
      withTransaction(db, () => {
        const snapshot = read();
        const unit = livingUnit(snapshot, unitId);
        const by = authorityOf(db, actor);
        if (!holds(by, "org.manage")) mayManage(by, snapshot, unitId);
        if (botId !== null && botUnitId !== unitId) throw new OrgError("outside");
        if ((snapshot.coordinators.get(unitId) ?? null) === botId) return;
        db.prepare("DELETE FROM org_coordinators WHERE unit_id = ? OR bot_id = ?").run(unitId, botId);
        if (botId !== null) db.prepare("INSERT INTO org_coordinators (unit_id, bot_id, created_at) VALUES (?, ?, ?)").run(unitId, botId, now);
        record(actor, "org.coordinator-changed", unitId, { name: unit.name, bot: botId }, now);
      });
    },
  };
}

export type Org = ReturnType<typeof createOrg>;

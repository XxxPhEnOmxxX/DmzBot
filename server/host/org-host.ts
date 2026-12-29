// The groups as the other contexts use them: every question is asked by a person's key, and what identity.db does not know
// (how many bots a group holds) comes in from outside. The rules of the structure itself are server/identity/org.ts.
import type { OrgBot, OrgReach, OrgRole, OrgUnitView, OrgView, UnitDefaults } from "../../shared/org.ts";
import type { createManages } from "../identity/manages.ts";
import { OrgError, type Org, type Unit, type UnitInput } from "../identity/org.ts";
import type { PeopleDirectory } from "../identity/people-directory.ts";
import type { GroupWork, UnitWork } from "../identity/unit-work.ts";
import { UNIT_CONTEXT_MAX_BYTES, type UnitContexts } from "../unit-context.ts";
import type { UnitReachStore } from "../unit-reach.ts";
import type { UnitDefaultsStore } from "../unit-defaults.ts";
import type { AutomationLog } from "./automation-log.ts";

export interface OrgHostDeps {
  org: Org;
  manages: ReturnType<typeof createManages>;
  people: PeopleDirectory;
  /** Each group's text (unit-context.ts), outside identity.db too. */
  contexts: UnitContexts;
  /** What each group's new bots start with (unit-defaults.ts). */
  defaults: UnitDefaultsStore;
  /** Bots live in the bot registry, outside identity.db. */
  botsIn(unitId: string): number;
  /** A group's context or defaults were written: the structure's version does not move with them. */
  contextWritten?(unitId: string): void;
  /** After a group's coordinator changed, with the bots' ids; null is nobody. */
  coordinatorChanged?(unitId: string, former: string | null, next: string | null): void;
  /** The group this bot is in. */
  botUnit(botId: string): string | undefined;
  /** The names of the company's resources a bot gets by going from one group to another (unit-grants.ts). */
  gains?(botId: string, from: string | null, to: string): string[];
  /** The same for every bot of a group and of those below, were it inside `parentId`. */
  gainsUnder?(unitId: string, parentId: string): string[];
  /** Whether this person may open the group\'s room. */
  roomFor?(person: string, unitId: string): boolean;
  /** What bots of different groups may do (unit-reach.ts). */
  reach: UnitReachStore;
  /** The bots this person may move between groups. */
  movable?(person: string): OrgBot[];
  /** Whom each group's blocked work goes to; absent while the single line is off. */
  work?: Pick<UnitWork, "change" | "current" | "resourceOf" | "turnsTo">;
  log: AutomationLog;
  /** The notice to one person who can fix a group left with no responsible. */
  tell(person: string, news: { unit: string; name: string }): void;
  now?(): number;
}

export function createOrgHost(deps: OrgHostDeps) {
  const { org, manages, people } = deps;

  const idOf = (key: string): string => {
    const found = people.byKey(key);
    if (found?.state !== "active") throw new OrgError("denied");
    return found.id;
  };
  const hasStructure = (key: string): boolean => people.permissionsOf(key)?.has("org.manage") === true;
  const living = (): Unit[] => [...org.read().units.values()].filter((unit) => !unit.archived);

  /** Q769: a group of bots alone answers to someone. Checked on what the change leaves, in the same transaction. */
  function keepAnswerable(unitId: string): void {
    const roles = [...(org.read().people.get(unitId)?.values() ?? [])];
    if (deps.botsIn(unitId) > 0 && roles.length === 0) throw new OrgError("responsible");
  }

  /** Q769, for a change to a group's people: what releases a group from having an active responsible is a member, and
   * `demoted`, who just stopped being its responsible, does not count as one. */
  function keepResponsible(unitId: string, demoted?: string): void {
    if (deps.botsIn(unitId) === 0) return;
    const active = new Set(people.active().map((person) => person.id));
    const answered = [...(org.read().people.get(unitId) ?? [])].some(([id, role]) => id !== demoted && (role === "member" || active.has(id)));
    if (!answered) throw new OrgError("responsible");
  }

  /** The living group, to who manages it. */
  const managed = (key: string, id: string): void => {
    idOf(key);
    const unit = org.read().units.get(id);
    if (!unit || unit.archived) throw new OrgError("missing");
    if (!manages.managesUnit(key, id)) throw new OrgError("denied");
  };
  const startsWith = (id: string): UnitDefaults => deps.defaults.effective(org.read().units, id);

  function view(key: string): OrgView {
    const me = idOf(key);
    const snapshot = org.read();
    const byId = new Map(people.everyone().map((person) => [person.id, person]));
    const units = living().map((unit): OrgUnitView => {
      const list = snapshot.people.get(unit.id) ?? new Map<string, OrgRole>();
      const mine = manages.managesUnit(key, unit.id);
      const coordinator = mine || hasStructure(key) ? snapshot.coordinators.get(unit.id) : undefined;
      const told = mine ? deps.work?.turnsTo(unit.id) : null;
      const turnsTo = told && manages.managesUnit(key, told.unit) ? { id: told.person, name: byId.get(told.person)?.name ?? "" } : undefined;
      return {
        id: unit.id, parentId: unit.parentId, name: unit.name, label: unit.label, defaultLevel: unit.defaultLevel, manages: mine,
        ...(mine && unit.assembling ? { assembling: true as const } : {}),
        ...(coordinator ? { coordinatorId: coordinator } : {}),
        ...(deps.roomFor?.(key, unit.id) ? { room: true as const } : {}),
        ...(mine && deps.work ? { work: { ...deps.work.current(unit.id), resource: deps.work.resourceOf(unit.id) !== null, ...(turnsTo ? { turnsTo } : {}) } } : {}),
        ...(mine || list.has(me) ? {
          people: [...list].map(([id, role]) => ({ id, role, name: byId.get(id)?.name ?? "", active: byId.get(id)?.state === "active" })),
        } : {}),
      };
    });
    const structure = hasStructure(key);
    return {
      version: snapshot.version, structure, units, reach: deps.reach.read(),
      ...(structure || units.some((unit) => unit.manages)
        ? { candidates: people.active().map(({ id, name, email }) => ({ id, name, email })), movable: deps.movable?.(key) ?? [] } : {}),
    };
  }

  return {
    view,
    version: (): number => org.read().version,
    people: () => people.everyone(),
    managesAny: (key: string): boolean => hasStructure(key) || living().some((unit) => manages.managesUnit(key, unit.id)),
    hasStructure,
    /** Who may choose the group's coordinator. */
    leads: (key: string, unitId: string): boolean => hasStructure(key) || manages.managesUnit(key, unitId),
    isBotOf: (unitId: string, botId: string): boolean => deps.botUnit(botId) === unitId,
    units: living,
    /** Null when no active person has this id or address. */
    personId(reference: string): string | null {
      const wanted = reference.trim().toLowerCase();
      return people.active().find((person) => person.id === reference.trim() || person.email.toLowerCase() === wanted)?.id ?? null;
    },
    transaction: org.transaction,
    /** Q769, for a change to where the bots are. */
    answerable: keepAnswerable,
    /** Records the move from `from`, and returns what it brings the bot: the one place that asks. */
    gainsUnder: (unitId: string, parentId: string): string[] => deps.gainsUnder?.(unitId, parentId) ?? [],
    moveBot(key: string, bot: { id: string; name: string }, to: string | null, from: string | null): string[] {
      const gained = to === null ? [] : deps.gains?.(bot.id, from, to) ?? [];
      org.moveBot(idOf(key), bot, to, deps.now?.(), gained);
      return gained;
    },
    createUnit: (key: string, input: UnitInput): Unit => org.createUnit(idOf(key), input, deps.now?.()),
    changeUnit: (key: string, id: string, patch: Partial<UnitInput>): Unit => org.changeUnit(idOf(key), id, patch, deps.now?.()),
    setAssembling: (key: string, id: string, assembling: boolean): void => org.setAssembling(idOf(key), id, assembling, deps.now?.()),
    archiveUnit(key: string, id: string): void {
      org.archiveUnit(idOf(key), id, { bots: deps.botsIn(id) }, deps.now?.());
    },
    /** One group's text, to who manages it; of the groups above, only how much room they take. */
    context(key: string, id: string) {
      managed(key, id);
      const own = deps.contexts.read(id);
      return { text: own?.text ?? "", updatedAt: own?.updatedAt ?? null, previous: deps.contexts.previous(id), inheritedBytes: deps.contexts.inheritedBytes(org.read().units, id), maxBytes: UNIT_CONTEXT_MAX_BYTES };
    },
    setContext(key: string, id: string, text: string): void {
      const person = idOf(key);
      org.contextChange(person, id, () => {
        const version = deps.contexts.write(id, text, person, deps.now?.());
        return { bytes: Buffer.byteLength(deps.contexts.read(id)?.text ?? "", "utf8"), ...(version ? { version } : {}) };
      }, deps.now?.());
      deps.contextWritten?.(id);
    },
    reach: (): OrgReach => deps.reach.read(),
    setReach(key: string, reach: OrgReach): void {
      if (reach === deps.reach.read()) return;
      org.reachChange(idOf(key), reach, () => deps.reach.write(reach), deps.now?.());
    },
    /** `null` takes the coordinator away. Without `tell`, whoever asks says it with `coordinatorTold` once the change holds. */
    setCoordinator(key: string, unitId: string, botId: string | null, { tell = true }: { tell?: boolean } = {}): { unitId: string; former: string | null; next: string | null } | null {
      const former = org.read().coordinators.get(unitId) ?? null;
      org.setCoordinator(idOf(key), unitId, botId, { botUnitId: botId === null ? null : deps.botUnit(botId) ?? null }, deps.now?.());
      if (former === botId) return null;
      if (tell) deps.coordinatorChanged?.(unitId, former, botId);
      return { unitId, former, next: botId };
    },
    /** Everyone in the group, by id: for the server's own reading, never an answer. */
    peopleOf: (unitId: string): ReadonlyMap<string, OrgRole> => org.read().people.get(unitId) ?? new Map(),
    coordinatorOf: (unitId: string): string | null => org.read().coordinators.get(unitId) ?? null,
    coordinatorTold: (unitId: string, former: string | null, next: string | null): void => deps.coordinatorChanged?.(unitId, former, next),
    /** Absent while the single line is off. */
    work: deps.work && {
      change: (key: string, unitId: string, patch: Partial<GroupWork>) => deps.work!.change(idOf(key), unitId, patch, deps.now?.()),
      current: deps.work.current,
      resourceOf: deps.work.resourceOf,
    },
    /** What this group sets, and what a new bot here starts with once the groups above are counted. */
    defaults(key: string, id: string) {
      managed(key, id);
      return { own: deps.defaults.read(id), effective: startsWith(id) };
    },
    setDefaults(key: string, id: string, value: UnitDefaults): void {
      org.defaultsChange(idOf(key), id, () => deps.defaults.write(id, value), deps.now?.());
      deps.contextWritten?.(id);
    },
    /** For making a bot here, after whoever makes it was allowed to. */
    startsWith,
    setPerson(key: string, unitId: string, personId: string, role: OrgRole): void {
      org.transaction(() => {
        const demoted = role === "member" && org.read().people.get(unitId)?.get(personId) === "responsible";
        org.setPerson(idOf(key), unitId, personId, role, deps.now?.());
        keepResponsible(unitId, demoted ? personId : undefined);
      });
    },
    removePerson(key: string, unitId: string, personId: string): void {
      org.transaction(() => {
        org.removePerson(idOf(key), unitId, personId, deps.now?.());
        keepResponsible(unitId);
      });
    },

    /** Q772: a group with no active responsible, in it or above, falls to `org.manage`, who is told once. One that never
     * had a responsible counts only when it has bots. */
    noticeOrphans(): void {
      const snapshot = org.read();
      const state = new Map(people.everyone().map((person) => [person.id, person.state]));
      const responsibles = (unitId: string) => [...(snapshot.people.get(unitId) ?? [])].filter(([, role]) => role === "responsible").map(([id]) => id);
      for (const unit of living()) {
        const own = responsibles(unit.id);
        if (!own.length && deps.botsIn(unit.id) === 0) continue;
        let covered = false;
        for (let at: string | null = unit.id; at !== null && !covered; at = snapshot.units.get(at)!.parentId) {
          covered = responsibles(at).some((id) => state.get(id) === "active");
        }
        if (covered || !deps.log.claimNotice(`org-orphan:${unit.id}:${own.sort().join(",")}`)) continue;
        deps.log.record({ at: deps.now?.() ?? Date.now(), type: "group-without-responsible", subject: { kind: "group", id: unit.id }, needsAttention: true });
        for (const person of people.active()) {
          if (hasStructure(person.key)) deps.tell(person.key, { unit: unit.id, name: unit.name });
        }
      }
    },
  };
}

export type OrgHost = ReturnType<typeof createOrgHost>;

// What a bot's group gives each person (ADR 0014, item 2; 2026-12-13-11 F4): its people get the group's default level,
// and its responsibles, those above included, edit. Read at check time like a group's list (unit-audience.ts,
// which adds this to its own), so a person who joins or leaves gains or loses the bot at once.
// Security invariant: nobody here comes from a permission. `bots.manage` alone reads no conversation (ADR 0011), and a
// person's own DmzBot is in no group.
import { higherLevel, type BotAccessLevel } from "../shared/bot-access.ts";
import { personKeyOf } from "./person-key.ts";

export type Grouped = { unitId?: string; unitSubgroups?: boolean; hidden?: boolean; defaultBot?: unknown };

type ActivePeople = Pick<ReadonlySet<string>, "has">;

export interface UnitAccessSource {
  /** The structure as it is now (identity/org.ts): the same object until something changes. */
  read(): {
    units: ReadonlyMap<string, { parentId: string | null; defaultLevel: "view" | "chat"; archived: boolean; name?: string }>;
    people: ReadonlyMap<string, ReadonlyMap<string, "member" | "responsible">>;
    /** Group id to the id of its coordinator. */
    coordinators?: ReadonlyMap<string, string>;
  };
  /** Which ids are of active people. Asked one by one: a server may have thousands. */
  active(): ActivePeople;
  /** The name the person chose; a prompt never carries one made from their address. */
  name?(personId: string): string | null;
}

type Levels = Map<string, BotAccessLevel>;
const NOBODY: Levels = new Map();

let source: UnitAccessSource | null = null;
let built: { structure: object; active: ActivePeople; byBot: Map<string, Levels> } | null = null;

/** Set once by the server; called again when a person changes. */
export function configureUnitAccess(next: UnitAccessSource | null): void {
  source = next;
  built = null;
}

/** The structure as it is now; null before the server set it. */
export const unitStructure = () => source?.read() ?? null;

/** Whether this bot is the coordinator of the group it is in. */
export function coordinatesGroup(bot: { id?: string; unitId?: string; hidden?: boolean }): boolean {
  return !bot.hidden && Boolean(bot.unitId) && source?.read().coordinators?.get(bot.unitId!) === bot.id;
}

/** The name of a group that is there now; null otherwise. */
export function unitName(unitId: string): string | null {
  const unit = source?.read().units.get(unitId);
  return unit && !unit.archived ? unit.name ?? "" : null;
}

/** By person key, which is what a bot's sharing names on a server. */
export function unitPeople(bot: Grouped): ReadonlyMap<string, BotAccessLevel> {
  const { unitId } = bot;
  if (!source || !unitId || bot.defaultBot || bot.hidden) return NOBODY;
  const structure = source.read(), { units, people } = structure;
  const unit = units.get(unitId);
  if (!unit || unit.archived) return NOBODY;
  if (built?.structure !== structure) built = { structure, active: source.active(), byBot: new Map() };
  const key = `${unitId}:${bot.unitSubgroups ? "sub" : ""}`;
  let levels = built.byBot.get(key);
  if (!levels) {
    levels = new Map();
    built.byBot.set(key, levels);
    const give = (personId: string, level: BotAccessLevel) => {
      if (!built!.active.has(personId)) return;
      const key = personKeyOf(personId);
      levels!.set(key, higherLevel(levels!.get(key) ?? "none", level));
    };
    const line = (from: string): string[] => {
      const out: string[] = [];
      for (let id: string | null = from; id !== null; id = units.get(id)?.parentId ?? null) out.push(id);
      return out;
    };
    for (const above of line(unitId)) {
      for (const [personId, role] of people.get(above) ?? []) if (role === "responsible") give(personId, "edit");
    }
    for (const [id, under] of units) {
      if (under.archived || (id !== unitId && !(bot.unitSubgroups && line(id).includes(unitId)))) continue;
      for (const personId of (people.get(id) ?? new Map()).keys()) give(personId, unit.defaultLevel);
    }
  }
  return levels;
}

/** Who reads the group's room (ADR 0014, item 3.1): its own people and who answers for it from above, by person key. */
export function unitReaders(unitId: string): string[] {
  if (!source) return [];
  const { units, people } = source.read(), active = source.active();
  if (!units.get(unitId) || units.get(unitId)!.archived) return [];
  const readers = new Set<string>();
  for (let id: string | null = unitId; id !== null; id = units.get(id)?.parentId ?? null) {
    for (const [personId, role] of people.get(id) ?? []) {
      if (active.has(personId) && (id === unitId || role === "responsible")) readers.add(personKeyOf(personId));
    }
  }
  return [...readers];
}

/** The group's own active people by name, for the prompt: those above who answer for it are not listed. */
export function unitMembers(unitId: string): { name: string; responsible: boolean }[] {
  if (!source || unitName(unitId) === null) return [];
  const active = source.active();
  return [...(source.read().people.get(unitId) ?? [])].flatMap(([personId, role]) => {
    const name = active.has(personId) ? source!.name?.(personId)?.trim() : "";
    return name ? [{ name, responsible: role === "responsible" }] : [];
  }).sort((a, b) => a.name.localeCompare(b.name));
}

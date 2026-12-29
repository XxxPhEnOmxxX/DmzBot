// Bots that take no new work: those the person paused, and those of a group still being put together. The person pauses one bot, every bot in a group, or every bot there is takes no new work until it
// is resumed. <data>/paused-bots.json keeps which are paused; a bot is paused when it is named, its
// group or a group above it is (ADR 0014: a pause goes down the tree), or all are. A group being put together
// (2026-12-27-88) holds its branch the same way, but the mark is the group's own (identity/org.ts): no resume ends it, only
// activating the group. Every way work starts asks here, beside the Starter plan's own pause (starter-caps.ts): a person's
// message, the bot API, a routine or webhook run, a hand-off from another bot, and its turn in a room.
import { join } from "node:path";

import { writeFileAtomic } from "../atomic.ts";
import { studioChanged } from "../studio/live.ts";
import { assertKeptAside, readKeptFile } from "../unreadable-aside.ts";

export interface PausedState {
  bots: string[];
  /** Paused groups, by id. */
  units?: string[];
  /** Every bot is paused, whatever else is. Ending it leaves the bots and groups paused by name paused. */
  all?: true;
}

export type PauseKind = "bot" | "unit" | "all";

type Held = { id: string; name: string; unitId?: string };
type Unit = { parentId: string | null; name: string; assembling?: boolean };
type Units = ReadonlyMap<string, Unit>;

export interface BotHolds {
  /** The bot takes no new work: it, its group or one above, or every bot is paused, or one of those groups is being put
   * together. */
  held(botId: string): boolean;
  /** Every bot that takes no new work, whatever holds it. */
  heldBots(): string[];
  state(): PausedState;
  /** The words a held bot's turn is refused with, in this language; null when it is not held. Security: that a group is
   * still being put together is said only to who manages it; without `manages`, or to anyone else, its bots are paused. */
  text(botId: string, language?: string, reader?: { manages(unitId: string): boolean }): string | null;
  /** The group being put together that holds this bot, when no pause does. */
  assemblingOf(botId: string): string | null;
  /** What a bot that tried to hand it work is told; null when it is not paused. */
  handoff(botId: string): string | null;
  /** Pauses or resumes one bot, one group, or all bots (`id` is then unused); the bots that became paused, so their running work can be stopped. */
  set(kind: PauseKind, id: string, paused: boolean): { state: PausedState; newlyHeld: string[] };
  /** Whether this group is paused by name, and the name of the closest paused group above it. */
  groupPause(unitId: string): { paused: boolean; above: string | null };
  /** The groups changed, or who is in them: the screens are told when that holds or lets go of a bot. */
  groupsChanged(): void;
  /** A bot that is gone stops being remembered. */
  forget(botId: string): void;
}

/** The groups as the pause route asks about them. */
export const holdGroups = (identity: {
  org: { read(): { units: ReadonlyMap<string, { name: string; archived: boolean }> } };
  manages: { managesUnit(person: string, unitId: string): boolean };
}) => ({
  name: (unitId: string): string | null => {
    const unit = identity.org.read().units.get(unitId);
    return unit && !unit.archived ? unit.name : null;
  },
  manages: (person: string, unitId: string): boolean => identity.manages.managesUnit(person, unitId),
});

export function createBotHolds(deps: {
  dataDir: string;
  bots(): ReadonlyArray<Held>;
  /** The groups, by id; absent on a server without them. */
  units?(): Units;
  /** serverLine(language, key, params) */
  line(language: string | undefined, key: "server.botHeld" | "server.botHeldGroup" | "server.botHeldAll" | "server.botAssembling", params: Record<string, string>): string;
  changed(): void;
}): BotHolds {
  const file = join(deps.dataDir, "paused-bots.json");
  // Security invariant: a pause file that cannot be read pauses every bot, until a person resumes them all or repairs it.
  const read = readKeptFile(file, parse, "every bot is paused until it is repaired or an admin resumes all bots");
  let unreadable = read.state === "unreadable";
  let state: PausedState = read.value ?? { bots: [], ...(unreadable ? { all: true as const } : {}) };

  function parse(data: unknown): PausedState | undefined {
    if (!data || typeof data !== "object" || Array.isArray(data)) return undefined;
    const raw = data as Partial<Record<keyof PausedState, unknown>>;
    if ([raw.bots, raw.units].some((value) => value !== undefined && !Array.isArray(value)) || (raw.all !== undefined && typeof raw.all !== "boolean")) return undefined;
    const list = (value: unknown) => (Array.isArray(value) ? [...new Set(value.filter((item): item is string => typeof item === "string" && item.length > 0 && item.length <= 200))] : []);
    const units = list(raw.units);
    return { bots: list(raw.bots), ...(units.length ? { units } : {}), ...(raw.all === true ? { all: true } : {}) };
  }

  const save = (next: PausedState) => {
    if (unreadable) assertKeptAside(file);
    writeFileAtomic(file, `${JSON.stringify({ v: 1, ...next }, null, 2)}\n`, { mode: 0o600 });
    unreadable = false;
    state = next;
    deps.changed();
    studioChanged();
  };
  const bot = (botId: string) => deps.bots().find((candidate) => candidate.id === botId);
  /** The closest group of this branch that is so, from `from` up. */
  const closest = (from: string | null | undefined, is: (id: string, unit: Unit) => boolean, read = deps.units): { id: string; name: string } | null => {
    if (!from) return null;
    const units = read?.();
    for (let id: string | null = from, steps = 0; id && steps <= (units?.size ?? 0); steps++) {
      const unit: Unit | undefined = units?.get(id);
      if (!unit) return null;
      if (is(id, unit)) return { id, name: unit.name };
      id = unit.parentId;
    }
    return null;
  };
  const pausedFrom = (from: string | null | undefined, read = deps.units) => (state.units ? closest(from, (id) => state.units!.includes(id), read) : null);
  /** The group that holds this bot, its own first: one that is paused, and only then one being put together. */
  const group = (found: Held | undefined, read = deps.units) => {
    const paused = pausedFrom(found?.unitId, read);
    if (paused) return { ...paused, assembling: false };
    const assembling = closest(found?.unitId, (_id, unit) => unit.assembling === true, read);
    return assembling && { ...assembling, assembling: true };
  };
  const heldNow = (botId: string, found: Held | undefined, read = deps.units) => state.all === true || state.bots.includes(botId) || group(found, read) !== null;
  const held = (botId: string) => heldNow(botId, bot(botId));

  /** One reading of the groups serves every bot: asking them again for each one is a query per bot. */
  const heldBots = () => {
    let units: Units | undefined;
    const once = deps.units && (() => (units ??= deps.units!()));
    return deps.bots().filter((candidate) => heldNow(candidate.id, candidate, once)).map((candidate) => candidate.id);
  };
  /** The held bots the screens were last told of; null until the first change. */
  let told: string | null = null;

  return {
    held,
    groupsChanged() {
      const now = heldBots().join();
      if (now === told) return;
      told = now;
      deps.changed();
    },
    groupPause: (unitId) => ({ paused: state.units?.includes(unitId) === true, above: pausedFrom(deps.units?.().get(unitId)?.parentId)?.name ?? null }),
    heldBots,
    state: () => ({ bots: [...state.bots], ...(state.units ? { units: [...state.units] } : {}), ...(state.all ? { all: true as const } : {}) }),
    assemblingOf(botId) {
      if (state.all || state.bots.includes(botId)) return null;
      const by = group(bot(botId));
      return by?.assembling ? by.id : null;
    },
    text(botId, language, reader) {
      const found = bot(botId);
      if (!found || !held(botId)) return null;
      if (state.all) return deps.line(language, "server.botHeldAll", { bot: found.name });
      const own = state.bots.includes(botId);
      const unit = own ? null : group(found);
      if (unit) return deps.line(language, unit.assembling && reader?.manages(unit.id) ? "server.botAssembling" : "server.botHeldGroup", { bot: found.name, group: unit.name });
      return deps.line(language, "server.botHeld", { bot: found.name });
    },
    handoff(botId) {
      const found = bot(botId);
      if (!found || !held(botId)) return null;
      if (state.all) return `@${found.name} is paused by the person (every bot is paused), so nothing was handed to it. `
        + "Tell the person in one line that they can resume every bot from any bot's menu in the sidebar. Do not retry, and do not hand this to another bot to work around the pause.";
      const unit = group(found);
      const why = state.bots.includes(botId) || !unit ? "" : ` (its ${unit.name} group is paused)`;
      return `@${found.name} is paused by the person${why}, so nothing was handed to it. `
        + "Tell the person in one line that they can resume it from its menu in the sidebar. Do not retry, and do not hand this to another bot to work around the pause.";
    },
    set(kind, id, paused) {
      const before = new Set(this.heldBots());
      if (kind === "all") {
        const { all: _all, ...rest } = state;
        save({ ...rest, ...(paused ? { all: true as const } : {}) });
      } else if (kind === "unit") {
        const { units = [], ...rest } = state;
        const next = paused ? [...new Set([...units, id])] : units.filter((item) => item !== id);
        save({ ...rest, ...(next.length ? { units: next } : {}) });
      } else {
        save({ ...state, bots: paused ? [...new Set([...state.bots, id])] : state.bots.filter((item) => item !== id) });
      }
      return { state: this.state(), newlyHeld: this.heldBots().filter((botId) => !before.has(botId)) };
    },
    forget(botId) {
      if (!state.bots.includes(botId)) return;
      save({ ...state, bots: state.bots.filter((item) => item !== botId) });
    },
  };
}

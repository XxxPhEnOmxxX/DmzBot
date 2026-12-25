// Bots the person paused: one bot, every bot in a department or group, or every bot there is takes no new work until it
// is resumed. <data>/paused-bots.json keeps which are paused; a bot is paused when it is named, its department is, its
// group or a group above it is (ADR 0014: a pause goes down the tree), or all are. Every way work starts asks here, beside the Starter plan's own pause (starter-caps.ts): a person's
// message, the bot API, a routine or webhook run, a hand-off from another bot, and its turn in a room.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { writeFileAtomic } from "../atomic.ts";
import { sectionKey } from "../store.ts";

export interface PausedState {
  bots: string[];
  departments: string[];
  /** Paused groups, by id. */
  units?: string[];
  /** Every bot is paused, whatever else is. Ending it leaves the bots and departments above paused. */
  all?: true;
}

export type PauseKind = "bot" | "department" | "unit" | "all";

type Held = { id: string; name: string; section?: string; unitId?: string };
type Units = ReadonlyMap<string, { parentId: string | null; name: string }>;

export interface BotHolds {
  /** The bot takes no new work: it, its department, its group or one above, or every bot is paused. */
  held(botId: string): boolean;
  /** Every paused bot, by itself, with its department or with all. */
  heldBots(): string[];
  state(): PausedState;
  /** The words a paused bot's turn is refused with, in this language; null when it is not paused. */
  text(botId: string, language?: string): string | null;
  /** What a bot that tried to hand it work is told; null when it is not paused. */
  handoff(botId: string): string | null;
  /** Pauses or resumes one bot, one department, one group, or all bots (`id` is then unused); the bots that became paused, so their running work can be stopped. */
  set(kind: PauseKind, id: string, paused: boolean): { state: PausedState; newlyHeld: string[] };
  /** Whether this group is paused by name, and the name of the closest paused group above it. */
  groupPause(unitId: string): { paused: boolean; above: string | null };
  /** A bot or department that is gone stops being remembered. */
  forget(kind: "bot" | "department", id: string): void;
  /** A paused department that is renamed stays paused under its new name. */
  rename(from: string, to: string): void;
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
  line(language: string | undefined, key: "server.botHeld" | "server.botHeldDepartment" | "server.botHeldGroup" | "server.botHeldAll", params: Record<string, string>): string;
  changed(): void;
}): BotHolds {
  const file = join(deps.dataDir, "paused-bots.json");
  let state: PausedState = load();

  function load(): PausedState {
    try {
      const raw = JSON.parse(readFileSync(file, "utf8")) as Partial<PausedState>;
      const list = (value: unknown) => (Array.isArray(value) ? [...new Set(value.filter((item): item is string => typeof item === "string" && item.length > 0 && item.length <= 200))] : []);
      const units = list(raw.units);
      return { bots: list(raw.bots), departments: list(raw.departments), ...(units.length ? { units } : {}), ...(raw.all === true ? { all: true } : {}) };
    } catch {
      return { bots: [], departments: [] };
    }
  }

  const save = () => {
    writeFileAtomic(file, `${JSON.stringify({ v: 1, ...state }, null, 2)}\n`, { mode: 0o600 });
    deps.changed();
  };
  const bot = (botId: string) => deps.bots().find((candidate) => candidate.id === botId);
  /** The department that pauses this bot, if one does. */
  const department = (found: { section?: string } | undefined) => {
    const key = sectionKey(found?.section);
    return key && state.departments.includes(key) ? key : null;
  };
  /** The paused group this bot is under, its own first: its name. */
  const group = (found: Held | undefined) => pausedFrom(found?.unitId);
  const pausedFrom = (from: string | null | undefined) => {
    if (!state.units || !from) return null;
    const units = deps.units?.();
    for (let id: string | null = from, steps = 0; id && steps <= (units?.size ?? 0); steps++) {
      const unit: { parentId: string | null; name: string } | undefined = units?.get(id);
      if (!unit) return null;
      if (state.units.includes(id)) return unit.name;
      id = unit.parentId;
    }
    return null;
  };
  const held = (botId: string) => {
    if (state.all === true || state.bots.includes(botId)) return true;
    const found = bot(botId);
    return department(found) !== null || group(found) !== null;
  };

  return {
    held,
    groupPause: (unitId) => ({ paused: state.units?.includes(unitId) === true, above: pausedFrom(deps.units?.().get(unitId)?.parentId) }),
    heldBots: () => deps.bots().filter((candidate) => held(candidate.id)).map((candidate) => candidate.id),
    state: () => ({ bots: [...state.bots], departments: [...state.departments], ...(state.units ? { units: [...state.units] } : {}), ...(state.all ? { all: true as const } : {}) }),
    text(botId, language) {
      const found = bot(botId);
      if (!found || !held(botId)) return null;
      if (state.all) return deps.line(language, "server.botHeldAll", { bot: found.name });
      const own = state.bots.includes(botId);
      const unit = own ? null : group(found);
      if (unit) return deps.line(language, "server.botHeldGroup", { bot: found.name, group: unit });
      const by = own ? null : department(found);
      return by ? deps.line(language, "server.botHeldDepartment", { bot: found.name, department: by }) : deps.line(language, "server.botHeld", { bot: found.name });
    },
    handoff(botId) {
      const found = bot(botId);
      if (!found || !held(botId)) return null;
      if (state.all) return `@${found.name} is paused by the person (every bot is paused), so nothing was handed to it. `
        + "Tell the person in one line that they can resume every bot from any bot's menu in the sidebar. Do not retry, and do not hand this to another bot to work around the pause.";
      const unit = group(found);
      const why = state.bots.includes(botId) ? "" : unit ? ` (its ${unit} group is paused)` : ` (its ${department(found)} department is paused)`;
      return `@${found.name} is paused by the person${why}, so nothing was handed to it. `
        + "Tell the person in one line that they can resume it from its menu in the sidebar. Do not retry, and do not hand this to another bot to work around the pause.";
    },
    set(kind, id, paused) {
      const before = new Set(this.heldBots());
      if (kind === "all") {
        const { all: _all, ...rest } = state;
        state = { ...rest, ...(paused ? { all: true as const } : {}) };
      } else if (kind === "unit") {
        const { units = [], ...rest } = state;
        const next = paused ? [...new Set([...units, id])] : units.filter((item) => item !== id);
        state = { ...rest, ...(next.length ? { units: next } : {}) };
      } else {
        const key = kind === "department" ? sectionKey(id) : id;
        const list = kind === "bot" ? state.bots : state.departments;
        const next = paused ? [...new Set([...list, key])] : list.filter((item) => item !== key);
        state = kind === "bot" ? { ...state, bots: next } : { ...state, departments: next };
      }
      save();
      return { state: this.state(), newlyHeld: this.heldBots().filter((botId) => !before.has(botId)) };
    },
    forget(kind, id) {
      const list = kind === "bot" ? state.bots : state.departments;
      const key = kind === "department" ? sectionKey(id) : id;
      if (!list.includes(key)) return;
      state = kind === "bot" ? { ...state, bots: list.filter((item) => item !== key) } : { ...state, departments: list.filter((item) => item !== key) };
      save();
    },
    rename(from, to) {
      const key = sectionKey(from);
      if (!state.departments.includes(key)) return;
      state = { ...state, departments: [...new Set(state.departments.map((item) => (item === key ? sectionKey(to) : item)))] };
      save();
    },
  };
}

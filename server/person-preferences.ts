// What a person asks of every bot: when not to be written to, and where. Kept per person (people/<person>/preferences.json).
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import { writeFileAtomic } from "./atomic.ts";
import { validZone, wallOf, zonedInstant } from "./host/check-back-time.ts";

export interface QuietHours { from: string; to: string }
export interface PersonPreferences { quiet?: QuietHours | "off"; channel?: string; /** How their own bot introduces itself outside; empty: it says nothing. */ introduction?: string; introductionAsked?: true }
/** null takes a choice back; an absent field is kept. */
export interface PreferencePatch { quiet?: QuietHours | "off" | null; channel?: string | null; introduction?: string | null; introductionAsked?: true }

/** For whoever chose nothing. */
export const USUAL_QUIET: QuietHours = { from: "22:00", to: "07:00" };

export const quietHoursSchema = z.object({ from: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/), to: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/) })
  .strict().refine(({ from, to }) => from !== to);
export const QUIET_HOURS_HELP = 'from and to must be two different times of the day as HH:MM, such as {"from":"21:30","to":"08:00"}';

// Loose: what a newer build wrote stays when this one saves.
const fileSchema = z.looseObject({ quiet: z.union([z.literal("off"), quietHoursSchema]).optional(), channel: z.string().min(1).max(40).optional(), introduction: z.string().max(200).optional(), introductionAsked: z.literal(true).optional() });
type Saved = z.infer<typeof fileSchema>;

const PERSON = /^p_[\w-]{22}$/;

export interface PersonPreferencesDeps {
  dataDir: string;
  /** The zone of the person's last visit. */
  zone(person: string): string | undefined;
  hostZone(): string;
  /** The channels an answer can leave by. */
  channels(): readonly string[];
  warn(line: string): void;
}

export interface PeoplePreferences {
  read(person: string): PersonPreferences;
  /** What was refused, or null once saved. */
  save(person: string, patch: PreferencePatch): string | null;
  /** When the quiet hours `at` falls in end; null outside them. */
  quietUntil(person: string, at: number): number | null;
  channels(): readonly string[];
}

export function createPersonPreferences(deps: PersonPreferencesDeps): PeoplePreferences {
  const warned = new Set<string>();
  const folder = (person: string): string => {
    if (!PERSON.test(person)) throw new Error("not a person key");
    return join(deps.dataDir, "people", person);
  };
  /** null when the file is there and cannot be read. */
  const load = (person: string): Saved | null => {
    const path = join(folder(person), "preferences.json");
    try {
      return fileSchema.parse(JSON.parse(readFileSync(path, "utf8")));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
      if (!warned.has(person)) deps.warn(`${path} can't be read, so it counts as no choice; repair or remove it`);
      warned.add(person);
      return null;
    }
  };
  const read = (person: string): PersonPreferences => {
    const { quiet, channel, introduction, introductionAsked } = load(person) ?? {};
    return { ...(quiet === undefined ? {} : { quiet }), ...(channel === undefined ? {} : { channel }), ...(introduction === undefined ? {} : { introduction }), ...(introductionAsked ? { introductionAsked } : {}) };
  };
  const clock = (text: string) => ({ hour: Number(text.slice(0, 2)), minute: Number(text.slice(3)) });

  return {
    read,
    save(person, patch) {
      const saved = load(person);
      if (saved === null) return "These preferences can't be read on the server, so nothing was changed. Whoever runs the server has to repair or remove the file.";
      if (patch.quiet && patch.quiet !== "off" && !quietHoursSchema.safeParse(patch.quiet).success) return `Nothing was changed: ${QUIET_HOURS_HELP}.`;
      if (patch.channel && !deps.channels().includes(patch.channel)) return `There is no channel ${JSON.stringify(patch.channel)} here. Channels: ${deps.channels().join(", ")}.`;
      const next: Saved = { ...saved };
      for (const key of ["quiet", "channel", "introduction", "introductionAsked"] as const) {
        if (patch[key] === undefined) continue;
        if (patch[key] === null) delete next[key];
        else Object.assign(next, { [key]: patch[key] });
      }
      mkdirSync(folder(person), { recursive: true, mode: 0o700 });
      writeFileAtomic(join(folder(person), "preferences.json"), `${JSON.stringify(next)}\n`, { mode: 0o600 });
      return null;
    },
    quietUntil(person, at) {
      const quiet = read(person).quiet ?? USUAL_QUIET;
      if (quiet === "off") return null;
      const visited = deps.zone(person);
      const zone = visited !== undefined && validZone(visited) ? visited : deps.hostZone();
      const today = wallOf(at, zone);
      // The hours in force began today or, past midnight, yesterday.
      for (const back of [0, 1]) {
        const night = { ...today, day: today.day - back };
        const from = zonedInstant({ ...night, ...clock(quiet.from) }, zone);
        const to = zonedInstant({ ...night, day: night.day + (quiet.to > quiet.from ? 0 : 1), ...clock(quiet.to) }, zone);
        if (from <= at && at < to) return to;
      }
      return null;
    },
    channels: deps.channels,
  };
}

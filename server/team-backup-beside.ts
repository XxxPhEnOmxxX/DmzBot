// The limits of a bot kept outside its record, as a team backup takes and brings them: its pause, the skills switched off
// for it and its own usage cap. Security invariant: a restored bot never starts with more than the original had, so these
// are written before its first save, and one the file is silent about comes back paused.
import type { BackupBot } from "../shared/team-backup.ts";
import { importedSkillsSwitchedOff, removedImportedSkills, removeImportedSkillForBot, setImportedSkillEnabled } from "./imported-skills.ts";
import { disabledNativeSkillNames, setNativeSkillEnabled } from "./native-skill-choices.ts";
import { librarySkillOptOuts, setLibrarySkillOptOut } from "./skill-library.ts";
import { CAP_FIELDS, type CapLimits, type UsageCapsConfig } from "./usage-caps.ts";

type Beside = Pick<BackupBot, "paused" | "skillsOff" | "usageCap">;
export interface LimitsBeside {
  /** `capHidden`: it has a cap the exporter may not see, so it goes out paused instead. */
  read(botId: string): Beside & { capHidden?: true };
  write(botId: string, source: Beside): void;
  /** Takes back the cap of a bot whose restore failed; the rest goes with the bot. */
  forget(botId: string): void;
}

export interface LimitsBesideDeps {
  holds: { held(botId: string): boolean; set(kind: "bot", botId: string, paused: boolean): unknown };
  caps(): UsageCapsConfig | undefined;
  saveCaps(caps: UsageCapsConfig): void;
}

export function createLimitsBeside({ holds, caps, saveCaps }: LimitsBesideDeps): (seesCaps: boolean) => LimitsBeside {
  const saveCap = (botId: string, cap: CapLimits | undefined) => {
    const now = caps(), { [botId]: had, ...bots } = now?.bots ?? {};
    if (cap || had) saveCaps({ ...now, bots: { ...bots, ...(cap ? { [botId]: cap } : {}) } });
  };
  return (seesCaps) => ({
    read(botId) {
      const off = {
        library: [...librarySkillOptOuts(botId)],
        engine: disabledNativeSkillNames(botId),
        imported: [...new Set([...importedSkillsSwitchedOff(botId), ...removedImportedSkills(botId)])],
      };
      const limits = caps()?.bots?.[botId], cap = Object.fromEntries(CAP_FIELDS.flatMap(({ field }) => (limits?.[field] ? [[field, limits[field]]] : []))) as CapLimits;
      const capped = Object.keys(cap).length > 0, capHidden = capped && !seesCaps;
      return {
        // Its group's pause and everyone's count: neither is in the file by itself.
        paused: capHidden || holds.held(botId),
        ...(Object.values(off).some((names) => names.length) ? { skillsOff: off } : {}),
        ...(capHidden ? { capHidden: true as const } : capped ? { usageCap: cap } : {}),
      };
    },
    write(botId, source) {
      if (source.paused !== false) holds.set("bot", botId, true);
      for (const name of source.skillsOff?.library ?? []) setLibrarySkillOptOut(botId, name, true);
      for (const name of source.skillsOff?.engine ?? []) setNativeSkillEnabled(botId, name, false);
      // One not brought in here yet stays out when it is.
      for (const name of source.skillsOff?.imported ?? []) if ("error" in setImportedSkillEnabled(botId, name, false)) removeImportedSkillForBot(botId, name);
      if (source.usageCap) saveCap(botId, { ...source.usageCap });
    },
    forget: (botId) => saveCap(botId, undefined),
  });
}

/** Gives a new bot what `from` have outside their records: each skill any of them has off, and the lowest of their caps. */
export function inheritLimitsBeside({ read, write }: Pick<LimitsBeside, "read" | "write">, from: readonly string[], botId: string): void {
  const held = from.map(read), off = (kind: "library" | "engine" | "imported") => [...new Set(held.flatMap(({ skillsOff }) => skillsOff?.[kind] ?? []))];
  const cap = Object.fromEntries(CAP_FIELDS.flatMap(({ field }) => {
    const set = held.flatMap(({ usageCap }) => usageCap?.[field] ?? []);
    return set.length ? [[field, Math.min(...set)]] : [];
  })) as CapLimits;
  write(botId, { paused: false, skillsOff: { library: off("library"), engine: off("engine"), imported: off("imported") }, ...(Object.keys(cap).length ? { usageCap: cap } : {}) });
}

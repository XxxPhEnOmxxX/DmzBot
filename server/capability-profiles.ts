// The capability profiles as this installation has them, and what each bot goes without by its own. The three are in the
// code; the file holds only the ones an admin adjusted. It is read once, when the server starts: a turn never waits on it.
import { readFileSync } from "node:fs";

import { CAPABILITY_IDS, type CapabilityId } from "../shared/capabilities.ts";
import {
  CAPABILITY_PROFILE_IDS, CAPABILITY_PROFILES, isCapabilityProfileId, parseProfileList, type CapabilityProfileId,
} from "../shared/capability-profiles.ts";
import { writeFileAtomic } from "./atomic.ts";

export interface ProfiledBot { capabilityProfile?: string; toolsOn?: readonly string[]; toolsOff?: readonly string[]; memoryEnabled?: boolean }

export interface CapabilityProfileState {
  id: CapabilityProfileId;
  label: string;
  off: CapabilityId[];
  /** What it turns off before any adjustment. */
  original: CapabilityId[];
  suggests?: { browser: false };
  /** Its original list passed a run with a real model. An altered one was not measured, whatever this says. */
  measured: boolean;
  altered: boolean;
  alteredAt?: string;
}

interface Adjusted { off: CapabilityId[]; at: string }

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id) => b.includes(id));

function load(file: string): Map<CapabilityProfileId, Adjusted> {
  const adjusted = new Map<CapabilityProfileId, Adjusted>();
  try {
    const saved = JSON.parse(readFileSync(file, "utf8")) as { profiles?: Record<string, { off?: unknown; at?: unknown }> };
    for (const id of CAPABILITY_PROFILE_IDS) {
      const row = saved.profiles?.[id], off = parseProfileList(row?.off);
      if (row && off && typeof row.at === "string") adjusted.set(id, { off, at: row.at });
      else if (row) console.warn(`[capability-profiles] the adjustment of ${id} cannot be read; its original list is used`);
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.warn(`[capability-profiles] could not read the adjusted profiles; the original ones are used: ${error instanceof Error ? error.message : String(error)}`);
  }
  return adjusted;
}

export function createCapabilityProfiles({ file, now = Date.now }: { file: string; now?: () => number }) {
  let adjusted = load(file);

  function state(id: CapabilityProfileId): CapabilityProfileState {
    const { label, off, suggests, measured } = CAPABILITY_PROFILES[id], change = adjusted.get(id);
    return {
      id, label, off: [...change?.off ?? off], original: [...off], ...(suggests ? { suggests } : {}),
      measured: measured !== undefined, altered: change !== undefined, ...(change ? { alteredAt: change.at } : {}),
    };
  }

  /** What `bot`'s profile turns off, its exceptions included. */
  const profileOff = (bot: ProfiledBot): readonly CapabilityId[] =>
    isCapabilityProfileId(bot.capabilityProfile) ? adjusted.get(bot.capabilityProfile)?.off ?? CAPABILITY_PROFILES[bot.capabilityProfile].off : [];

  return {
    list: (): CapabilityProfileState[] => CAPABILITY_PROFILE_IDS.map(state),
    get: state,
    profileOff,
    /** `bot` with its profile's part added to what it has off itself, less its exceptions. The same object without a profile. */
    effective<T extends ProfiledBot>(bot: T): T {
      const off = profileOff(bot).filter((id) => !bot.toolsOn?.includes(id));
      if (!off.length) return bot;
      return {
        ...bot, toolsOff: CAPABILITY_IDS.filter((id) => id !== "memory" && (off.includes(id) || bot.toolsOff?.includes(id))),
        ...(off.includes("memory") ? { memoryEnabled: false } : {}),
      };
    },
    /** Sets what a profile turns off for every bot of it; null puts the original list back. */
    adjust(id: CapabilityProfileId, off: readonly CapabilityId[] | null): CapabilityProfileState {
      const next = new Map(adjusted);
      if (off === null || same(off, CAPABILITY_PROFILES[id].off)) next.delete(id);
      else next.set(id, { off: CAPABILITY_IDS.filter((one) => off.includes(one)), at: new Date(now()).toISOString() });
      writeFileAtomic(file, JSON.stringify({ profiles: Object.fromEntries(next) }), { mode: 0o600 });
      adjusted = next;
      return state(id);
    },
  };
}

export type CapabilityProfiles = ReturnType<typeof createCapabilityProfiles>;

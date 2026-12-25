// What a new bot of a group starts with (ADR 0014; 2026-12-13-11 F6a3): model, approval level, starting instructions and
// capability profile, kept by the group's id and handed down the tree field by field. Tools and connectors are never a
// group's default (Q276); a profile only takes capabilities away (Q704).
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import { writeFileAtomic } from "./atomic.ts";
import { DATA_DIR } from "./config.ts";
import { isCapabilityProfileId } from "../shared/capability-profiles.ts";
import type { UnitDefaults } from "../shared/org.ts";
import { UNIT_CONTEXT_MAX_BYTES } from "./unit-context.ts";

export const UNIT_DEFAULTS_FILE = join(DATA_DIR, "unit-defaults.json");

export const unitDefaultsSchema = z.object({
  modelSelection: z.object({ instanceId: z.string().min(1).max(200), model: z.string().min(1).max(200), effort: z.enum(["low", "medium", "high", "max", "xhigh"]).optional() }).strict().optional(),
  approvalMode: z.enum(["ask", "auto"]).optional(),
  soul: z.string().refine((value) => Buffer.byteLength(value, "utf8") <= UNIT_CONTEXT_MAX_BYTES, "too long").optional(),
  capabilityProfile: z.string().refine(isCapabilityProfileId, "no such profile").optional(),
}).strict();
const fileSchema = z.object({ version: z.literal(1), defaults: z.record(z.string(), unitDefaultsSchema) }).strict();

type Units = ReadonlyMap<string, { parentId: string | null; archived: boolean }>;

export function createUnitDefaults(file: string = UNIT_DEFAULTS_FILE) {
  function load(): Record<string, UnitDefaults> {
    if (!statSync(file, { throwIfNoEntry: false })) return {};
    return fileSchema.parse(JSON.parse(readFileSync(file, "utf8"))).defaults as Record<string, UnitDefaults>;
  }
  const read = (unitId: string): UnitDefaults => load()[unitId] ?? {};
  return {
    read,
    /** The names of the fields that changed. A blank soul is no default. */
    write(unitId: string, value: UnitDefaults): string[] {
      const parsed = unitDefaultsSchema.parse(value) as UnitDefaults;
      if (!parsed.soul?.trim()) delete parsed.soul;
      const { [unitId]: held = {}, ...others } = load();
      const kept = Object.fromEntries(Object.entries(parsed).filter(([, field]) => field !== undefined)) as UnitDefaults;
      const changed = (["modelSelection", "approvalMode", "soul", "capabilityProfile"] as const).filter((key) => JSON.stringify(held[key]) !== JSON.stringify(kept[key]));
      if (changed.length) writeFileAtomic(file, JSON.stringify({ version: 1, defaults: Object.keys(kept).length ? { ...others, [unitId]: kept } : others }, null, 2), { mode: 0o600 });
      return changed;
    },
    /** From the widest group down to this one, the nearest winning each field; an archived group counts for nothing. */
    effective(units: Units, unitId: string): UnitDefaults {
      const all = load();
      let found: UnitDefaults = {};
      for (let id: string | null = unitId; id !== null && units.has(id); id = units.get(id)!.parentId) {
        if (!units.get(id)!.archived) found = { ...all[id], ...found };
      }
      return found;
    },
  };
}

export type UnitDefaultsStore = ReturnType<typeof createUnitDefaults>;

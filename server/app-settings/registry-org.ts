// What bots of different groups may do, changed by asking (2026-12-13-11 F5): the same write as Settings → Groups.
import { z } from "zod";

import { OrgError } from "../identity/org.ts";
import { unitReachSetting } from "../unit-reach.ts";
import { UNIT_REACH_DEFAULT, UNIT_REACHES, type UnitReach } from "../unit-wall.ts";
import { settingsAs } from "./owner-scope.ts";
import type { SettingEntry, WritableSpec } from "./registry.ts";

const WIDTH: Record<UnitReach, number> = { closed: 0, coordinators: 1, open: 2 };
const SAID: Record<UnitReach, string> = {
  open: "Let the bots of any group reach each other",
  coordinators: "Let bots of different groups reach each other only through their coordinators",
  closed: "Keep the bots of different groups apart",
};

export function orgEntries(writable: (spec: WritableSpec) => SettingEntry): SettingEntry[] {
  const current = (): UnitReach => unitReachSetting()?.read() ?? UNIT_REACH_DEFAULT;
  return [writable({
    id: "org.botReach", label: "Bots of different groups", where: "page:groups",
    help: "What bots of different groups may do: open, coordinators (each group's coordinator reaches other groups' coordinators) or closed. A coordinator always reaches its group and those below; a registered link always passes.",
    synonyms: ["groups", "coordinator", "reach", "talk across groups", "departments"],
    value: z.enum(UNIT_REACHES), allowed: '"open", "coordinators" or "closed"', current, read: current,
    describe: (reach: UnitReach) => ({ change: SAID[reach] }),
    write: async (reach: UnitReach) => {
      const setting = unitReachSetting(), person = settingsAs.getStore()?.person;
      if (!setting || !person) return "This installation has no groups to change.";
      try {
        setting.write(person, reach);
      } catch (error) {
        if (error instanceof OrgError) return error.message;
        throw error;
      }
      return null;
    },
    widens: (reach: UnitReach) => WIDTH[reach] > WIDTH[current()]
      && "Nothing changed. This conversation read content from outside, so it can keep groups further apart but not bring them closer. The person can do it in Settings, Groups.",
  })];
}

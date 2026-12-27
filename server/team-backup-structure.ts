// The groups of a team backup (ADR 0014; 2026-12-13-11 R1c). A file carries the tree, coordinators, work, context and defaults,
// and never a person: who restores answers for the groups that get bots (Q769), so no file gives anyone access.
import type { BackupUnit } from "../shared/team-backup.ts";
import { takeImportName } from "../shared/import-name.ts";
import type { OrgHost } from "./host/org-host.ts";
import type { BotRecord } from "./store.ts";

interface RestoredBot {
  id: string;
  /** Its key in the file. */
  key: string;
  unitKey?: string;
  unitSubgroups?: boolean;
}

export interface BackupStructure {
  /** `key` is the group's id and `coordinatorKey` the bot's: a backup's keys are the ids of where it was made.
   * `withheld` is how many groups have context or defaults that are not the asker's to read. */
  read(): { units: BackupUnit[]; withheld: number };
  /** Makes the file's groups beside what is there, puts the restored bots in them and returns how many groups the asker
   * now answers for. */
  write(units: readonly BackupUnit[], bots: readonly RestoredBot[]): number;
}

export interface BackupStructureDeps {
  host: Pick<OrgHost, "units" | "view" | "context" | "defaults" | "transaction" | "createUnit" | "setPerson" | "setContext" | "setDefaults" | "setCoordinator" | "work">;
  /** The person asking, by key and by id; holds `org.manage`. */
  person: string;
  personId: string;
  bot(id: string): BotRecord | null | undefined;
  place(botId: string, unitId: string, subgroups: boolean): void;
}

/** Parents before their groups. */
function parentsFirst<T>(items: readonly T[], keyOf: (item: T) => string, parentOf: (item: T) => string | null | undefined): T[] {
  const byKey = new Map(items.map((item) => [keyOf(item), item]));
  const depth = (item: T): number => {
    const parent = byKey.get(parentOf(item) ?? "");
    return parent ? 1 + depth(parent) : 0;
  };
  return [...items].sort((a, b) => depth(a) - depth(b));
}

export function teamBackupStructure({ host, person, personId, bot, place }: BackupStructureDeps): BackupStructure {
  return {
    read() {
      const seen = new Map(host.view(person).units.map((unit) => [unit.id, unit]));
      let withheld = 0;
      const units = parentsFirst(host.units(), (unit) => unit.id, (unit) => unit.parentId).map((unit): BackupUnit => {
        const view = seen.get(unit.id)!;
        const { bot: resource, pick, types } = view.work ?? { bot: null, pick: "load", types: [] };
        const work = {
          ...(resource === null ? {} : { botKey: resource }), ...(pick === "load" ? {} : { pick }),
          ...(types.length ? { types: types.map((one) => ({ type: one.type, botKeys: one.bots })) } : {}),
        };
        const written: BackupUnit = {
          key: unit.id, ...(unit.parentId ? { parentKey: unit.parentId } : {}), name: unit.name, label: unit.label, defaultLevel: unit.defaultLevel,
          ...(view.coordinatorId && bot(view.coordinatorId) ? { coordinatorKey: view.coordinatorId } : {}),
          ...(Object.keys(work).length ? { work } : {}),
        };
        // A group's text is read by who manages it, and a backup is no other way in.
        if (!view.manages) {
          withheld++;
          return written;
        }
        const { text } = host.context(person, unit.id);
        // The model is this installation's, and an approval level that asks less never comes back from a file.
        const { soul, approvalMode, capabilityProfile } = host.defaults(person, unit.id).own;
        const defaults = { ...(soul ? { soul } : {}), ...(approvalMode === "ask" ? { approvalMode } : {}), ...(capabilityProfile ? { capabilityProfile } : {}) };
        return { ...written, ...(text ? { context: text } : {}), ...(Object.keys(defaults).length ? { defaults } : {}) };
      });
      return { units, withheld };
    },
    write(units, bots) {
      return host.transaction(() => {
        const made = new Map<string, string>();
        const taken = new Set(host.units().filter((unit) => !unit.parentId).map((unit) => unit.name.toLowerCase()));
        const namesUnder = new Map<string, Set<string>>([["", taken]]);
        for (const source of parentsFirst(units, (unit) => unit.key, (unit) => unit.parentKey)) {
          const beside = source.parentKey ?? "";
          if (!namesUnder.has(beside)) namesUnder.set(beside, new Set());
          const unit = host.createUnit(person, {
            name: takeImportName(source.name, namesUnder.get(beside)!, 60), label: source.label, defaultLevel: source.defaultLevel,
            parentId: source.parentKey === undefined ? null : made.get(source.parentKey)!,
          });
          made.set(source.key, unit.id);
        }
        const withBots = new Set(bots.flatMap((one) => (one.unitKey === undefined ? [] : [one.unitKey])));
        for (const unitKey of withBots) host.setPerson(person, made.get(unitKey)!, personId, "responsible");
        for (const one of bots) if (one.unitKey !== undefined) place(one.id, made.get(one.unitKey)!, one.unitSubgroups === true);
        const idOf = new Map(bots.map((one) => [one.key, one.id]));
        for (const source of units) {
          const id = made.get(source.key)!;
          if (source.context) host.setContext(person, id, source.context);
          if (source.defaults) host.setDefaults(person, id, source.defaults);
          const lead = bots.find((one) => one.key === source.coordinatorKey);
          if (lead) host.setCoordinator(person, id, lead.id);
          if (source.work) {
            const { botKey, pick, types } = source.work;
            host.work?.change(person, id, {
              ...(botKey === undefined ? {} : { bot: idOf.get(botKey)! }), ...(pick ? { pick } : {}),
              ...(types ? { types: types.map((one) => ({ type: one.type, bots: one.botKeys.map((key) => idOf.get(key)!) })) } : {}),
            });
          }
        }
        return withBots.size;
      });
    },
  };
}

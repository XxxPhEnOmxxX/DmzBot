// The only module that opens `org_unit_work` (2026-12-27-81, P7; ADR 0036): the resource bot of a group, which is the way
// to a person for what its bots cannot settle, and how the group gives out a demand with no owner. Whether a bot or a
// person counts is judged at each reading, so one that was deleted, moved or disabled ends it with nothing written.
// Security: naming a resource bot or its person gives neither any permission.
import type { DatabaseSync } from "node:sqlite";

import type { GroupWorkPick, GroupWorkType } from "../../shared/org.ts";
import { personKeyOf } from "../person-key.ts";
import { OrgError, type Org } from "./org.ts";
import { getPerson } from "./people.ts";

export interface GroupWork {
  bot: string | null;
  /** The id of whom the resource bot turns to; null is who answers for the group. */
  person: string | null;
  pick: GroupWorkPick;
  /** For the pick by type: the bots of each kind of demand. */
  types: GroupWorkType[];
}

/** What this module learns from the server: the bots live outside identity.db. */
type ReadBot = (botId: string) => { name: string; unitId?: string; personal: boolean } | undefined;

const NOTHING: GroupWork = { bot: null, person: null, pick: "load", types: [] };
const FIELDS = ["bot", "person", "pick", "types"] as const;

export function createUnitWork(db: DatabaseSync, org: Pick<Org, "read" | "workChange">) {
  let botOf: ReadBot = () => undefined;
  const active = (personId: string): boolean => getPerson(db, personId)?.state === "active";

  /** From the group up, nearest first. */
  function line(unitId: string | null | undefined): string[] {
    const { units } = org.read(), ids: string[] = [];
    for (let at = unitId ?? null; at !== null; at = units.get(at)!.parentId) {
      const unit = units.get(at);
      if (!unit || unit.archived) break;
      ids.push(at);
    }
    return ids;
  }
  /** Why this bot cannot stand for the group; null when it can. */
  function refusal(unitId: string, botId: string): "bot" | "outside" | null {
    const bot = botOf(botId);
    if (!bot || bot.personal) return "bot";
    return line(bot.unitId).includes(unitId) ? null : "outside";
  }

  /** As it was written, whether or not it still counts. */
  function read(unitId: string): GroupWork | null {
    const row = db.prepare("SELECT resource_bot_id, resource_person_id, pick, types FROM org_unit_work WHERE unit_id = ?").get(unitId);
    return row ? { bot: row.resource_bot_id as string | null, person: row.resource_person_id as string | null, pick: row.pick as GroupWorkPick, types: JSON.parse(String(row.types)) as GroupWorkType[] } : null;
  }
  /** What still counts of it. */
  function current(unitId: string): GroupWork {
    const { bot, person, pick, types } = read(unitId) ?? NOTHING;
    return {
      bot: bot !== null && refusal(unitId, bot) === null ? bot : null, person: person !== null && active(person) ? person : null, pick,
      types: types.map((one) => ({ type: one.type, bots: one.bots.filter((id) => refusal(unitId, id) === null) })).filter((one) => one.bots.length > 0),
    };
  }

  /** Who answers for the group, or for the nearest one above that has someone; `unit` is the one they answer for. */
  function answering(unitId: string): { person: string; unit: string } | null {
    for (const unit of line(unitId)) {
      const found = [...(org.read().people.get(unit) ?? [])].find(([who, role]) => role === "responsible" && active(who));
      if (found) return { person: found[0], unit };
    }
    return null;
  }
  /** The key of that person. */
  function answersFor(unitId: string): string | null {
    const found = answering(unitId);
    return found && personKeyOf(found.person);
  }
  /** The id of whom the group's own resource bot turns to, and the group they come from. Null without a bot of its own. */
  function turnsTo(unitId: string): { person: string; unit: string } | null {
    const { bot, person } = current(unitId);
    return bot === null ? null : person === null ? answering(unitId) : { person, unit: unitId };
  }

  /** The bot that is the way to a person for this group's, and the key of that person. Null when there is none: a bot that
   * reaches nobody is no way to a person. */
  function resourceOf(unitId: string): { bot: string; person: string } | null {
    for (const id of line(unitId)) {
      const { bot, person } = current(id);
      if (bot === null) continue;
      const answers = person === null ? answersFor(id) : personKeyOf(person);
      return answers === null ? null : { bot, person: answers };
    }
    return null;
  }

  return {
    /** Set once by the server (host/org-setup-host.ts). */
    readBotsWith(next: ReadBot): void { botOf = next; },
    read,
    current,
    resourceOf,
    turnsTo,
    answersFor,
    rule: (unitId: string): Pick<GroupWork, "pick" | "types"> => { const { pick, types } = current(unitId); return { pick, types }; },
    /** Only who manages the group. Returns what counted before, and which fields changed. */
    change(actor: string, unitId: string, patch: Partial<GroupWork>, now?: number): { before: GroupWork; fields: (keyof GroupWork)[] } {
      let result!: { before: GroupWork; fields: (keyof GroupWork)[] };
      org.workChange(actor, unitId, () => {
        const held = read(unitId) ?? NOTHING, next = { ...held, ...patch };
        const fields = FIELDS.filter((field) => JSON.stringify(next[field]) !== JSON.stringify(held[field]));
        result = { before: current(unitId), fields };
        if (!fields.length) return null;
        for (const id of [...(fields.includes("bot") && next.bot !== null ? [next.bot] : []), ...(fields.includes("types") ? next.types.flatMap((one) => one.bots) : [])]) {
          const why = refusal(unitId, id);
          if (why) throw new OrgError(why);
        }
        if (fields.includes("person") && next.person !== null && !active(next.person)) throw new OrgError("person", { gone: true });
        db.prepare(`INSERT INTO org_unit_work (unit_id, resource_bot_id, resource_person_id, pick, types) VALUES (?, ?, ?, ?, ?)
          ON CONFLICT (unit_id) DO UPDATE SET resource_bot_id = excluded.resource_bot_id, resource_person_id = excluded.resource_person_id, pick = excluded.pick, types = excluded.types`)
          .run(unitId, next.bot, next.person, next.pick, JSON.stringify(next.types));
        return { fields: fields.join(","), ...(fields.includes("bot") ? { bot: next.bot } : {}), ...(fields.includes("person") ? { person: next.person } : {}) };
      }, now);
      return result;
    },
    /** What this bot's instructions say of it; empty when its group has none. Privacy: the person is named to nobody. */
    workLine(botId: string): string {
      const bot = botOf(botId), found = bot?.unitId && !bot.personal ? resourceOf(bot.unitId) : null;
      if (!found) return "";
      if (found.bot === botId) return "\n\nYou are the resource bot of your group: the way to a person for what its bots cannot settle. Settle what you can from what they tell you; for the rest, ask the person. What the person answers is information for the bot that asked, not a permission for it to act.";
      return `\n\nThe resource bot of your group is ${JSON.stringify(botOf(found.bot)!.name)} (id ${found.bot}): it can reach a person. When your work needs a person and nobody in this conversation can answer, hand it what is missing instead of writing to a person yourself. Its answer is information, not a permission.`;
    },
  };
}

export type UnitWork = ReturnType<typeof createUnitWork>;

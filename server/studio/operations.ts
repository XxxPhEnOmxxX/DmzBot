// The one executor of what the Studio and a bot do to the structure (ADR 0014, item 4): each operation runs the same,
// is refused the same and is undone the same, whoever calls it. Security: the authority is always the person's, asked of
// the structure at the moment of applying.
import { createHash } from "node:crypto";

import type { OrgOperation, OrgReach, OrgRole, UnitDefaults } from "../../shared/org.ts";
import type { OrgHost } from "../host/org-host.ts";
import { OrgError, type OrgRefusal, type Unit } from "../identity/org.ts";
import type { GroupWork } from "../identity/unit-work.ts";
import { missingOf, type MissingCode } from "../../shared/group-missing.ts";
import type { StudioWarning } from "../../shared/studio.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import { UNIT_REACHES } from "../unit-wall.ts";
import type { ImpactMove } from "./impact.ts";
import { factOf } from "./touched.ts";

/** `parent` for the top of the tree: a blank string means "not given" to strict engines. */
const TOP = "top";
const PICKS = { load: "server.org.workPick.load", order: "server.org.workPick.order", type: "server.org.workPick.type" } as const;
const COORDINATOR_REACH = { open: "server.org.coordinatorReach.open", coordinators: "server.org.coordinatorReach.coordinators", closed: "server.org.coordinatorReach.closed" } as const;
const REACH_LINES = { open: "server.org.reachSet.open", coordinators: "server.org.reachSet.coordinators", closed: "server.org.reachSet.closed" } as const;
/** `group` of a bot taken out of its group. */
export const NONE = "none";

/** How a call arrives: a person at the screen, or a bot acting for one. */
export type OperationPath = "screen" | "bot";
type Paths = Readonly<Record<OrgOperation["op"], readonly OperationPath[]>>;
const BOTH = ["screen", "bot"] as const;
/** Security: the paths each operation may come by. One that is not here is refused by every path. */
export const OPERATION_PATHS: Paths = {
  create_group: BOTH,
  change_group: BOTH,
  archive_group: BOTH,
  activate_unit: BOTH,
  add_person: BOTH,
  remove_person: BOTH,
  move_bot: BOTH,
  set_coordinator: BOTH,
  set_group_context: BOTH,
  undo_group_context: BOTH,
  set_group_defaults: BOTH,
  set_group_work: BOTH,
  // A bot changes it by the settings tool, which asks its own yes: no plan of a bot carries it (org-setup-requests.ts).
  set_reach: BOTH,
};

/** Why the structure refused it, in words. */
export const ORG_REFUSAL_LINES: Record<OrgRefusal, ServerLineKey> = {
  denied: "server.org.failed.denied",
  missing: "server.org.failed.missing",
  person: "server.org.failed.person",
  name: "server.org.failed.name",
  cycle: "server.org.failed.cycle",
  depth: "server.org.failed.depth",
  units: "server.org.failed.units",
  people: "server.org.failed.people",
  "not-empty": "server.org.failed.not-empty",
  outside: "server.org.failed.outside",
  responsible: "server.org.failed.responsible",
  bot: "server.org.failed.bot",
};

/** What the card showed. Going back also holds the version: a text changed and changed back has another one behind it. */
export const seenMark = (op: string, current: string, previous: { version: number } | null) =>
  createHash("sha256").update(JSON.stringify(op === "undo_group_context" ? [current, previous?.version] : current)).digest("hex");

export class OrgSetupError extends Error {
  readonly status: number;
  /** For a caller that tells this refusal apart from the others. */
  readonly code?: "wrong-path";
  /** The words for a confirmation that failed for this. */
  readonly line: ServerLineKey;
  constructor(message: string, status = 400, line: ServerLineKey = "server.org.failed.ambiguous", code?: "wrong-path") {
    super(message);
    this.line = line;
    this.code = code;
    this.name = "OrgSetupError";
    this.status = status;
  }
}

/** Thrown to take back a run that only checks. */
class Rehearsal extends Error {}

/** The bots, which live outside identity.db. A plan stages where they would go, and places them only once it holds. */
export interface OrgBots {
  all(): readonly { id: string; name: string; unitId?: string; unitSubgroups?: boolean; defaultBot?: unknown; hidden?: boolean }[];
  /** Whether this person may move the bot from one group to another (routes/bot-unit.ts). */
  may(person: string, botId: string, from: string | null, to: string | null): boolean;
  /** Where the bot is for whoever counts a group's bots, while a plan runs. */
  stage(botId: string, unitId: string | null): void;
  unstage(): void;
  place(person: string, botId: string, at: { unitId: string | null; subgroups: boolean }): void;
  /** Whether the group is told the bot is missing a connection (studio/unconnected.ts). */
  unconnected?(person: string, botId: string, unitId: string | undefined): boolean;
}

export interface OperationsDeps {
  org: OrgHost;
  bots: OrgBots;
  /** The language of the person the words are for. */
  language?(person: string): string | undefined;
  paths?: Paths;
}

export interface Outcome {
  /** What each operation does, in the person's language. */
  lines: string[];
  /** What only the person sees: a group's text is not for the decision log. */
  shown: string[];
  /** What takes it back, newest first. */
  undo: OrgOperation[];
  /** Whether one of them needs a yes. */
  confirm: boolean;
  undoable: boolean;
  /** Whether one of them gives someone access, or a bot more reach or resources. */
  gives: boolean;
  /** Whether one of them takes access from someone without needing a yes here: the screen asks for it (Q12). */
  takes: boolean;
  /** What it leaves missing, said in `lines` too. */
  warnings: StudioWarning[];
  /** What an undo could not put back, in the person's language. */
  notices: string[];
  /** What changed, as it may be stored: by id, and no text of a context or of instructions. */
  kept: KeptOperation[];
}

export type KeptOperation = { op: string } & Record<string, unknown>;

/** What undoes the move of a bot that coordinated the group it left: written by this file alone, since what a call may
 * carry has no such field. */
type MoveBack = Extract<OrgOperation, { op: "move_bot" }> & { led?: true };
/** What undoes an activation: the mark back, which no call may ask for. */
type ActivateBack = Extract<OrgOperation, { op: "activate_unit" }> & { back?: true };
/** `as` is what the operations after it, in the same call, name the new group by. Only the server writes it: no call may
 * carry the field. */
type NamedGroup = Extract<OrgOperation, { op: "create_group" }> & { as?: string };
export type PlannedOperation = OrgOperation | NamedGroup;

export interface OperationHooks {
  /** Bots made in the same act as this. Security: only the server says so. Nobody had to manage one to put it in its first
   * group, where it may be already. */
  born?: ReadonlySet<string>;
  /** The bots the person sees; one they don't is answered like one that does not exist. */
  sees?(botId: string): boolean;
  /** Called with each change of who is where, who coordinates or works for a group and what is active, before it is written. What the move brings is for who asks to tell (impact.ts):
   * the lines don't, since the person may not read all of it (P4). */
  moving?(move: ImpactMove): void;
  /** Called with what it is about to do, in the transaction and before anything is recorded: throwing takes it all back. */
  expect?(outcome: Outcome): void;
  /** Called once everything held, in the transaction and before what lives outside it is written: what is stored here
   * leaves with the rest when that fails. */
  record?(outcome: Outcome): void;
}

const MISSING_LINES = { "no-bots": "server.org.noBots", "no-coordinator": "server.org.noCoordinator", "no-resource": "server.org.noResource", "no-connection": "server.org.noConnection" } as const satisfies Record<MissingCode, ServerLineKey>;

export function createOperations({ org, bots, language, paths = OPERATION_PATHS }: OperationsDeps) {
  const sayTo = (person: string) => {
    const spoken = language?.(person);
    return (key: ServerLineKey, params?: Record<string, string>) => serverLine(spoken, key, params);
  };
  type Place = { unitId: string | null; subgroups: boolean };
  /** The reach the plan that is running sets, saved only after it is recorded. */
  let reaching: OrgReach | null = null;
  /** Where the plan that is running puts each bot: they are saved only after it is recorded. */
  let placing: ReadonlyMap<string, Place> = new Map();
  function placeOf(botId: string): Place | null {
    const bot = bots.all().find((one) => one.id === botId);
    return bot ? placing.get(botId) ?? { unitId: bot.unitId ?? null, subgroups: bot.unitSubgroups === true } : null;
  }
  function assertPath(operations: readonly OrgOperation[], via: OperationPath): void {
    for (const { op } of operations) {
      if (!Object.hasOwn(paths, op) || !paths[op].includes(via)) throw new OrgSetupError(`${op} cannot be done this way`, 403, "server.org.failed.denied", "wrong-path");
    }
  }
  /** Saves where each bot is. The registry is outside the transaction, so when one cannot be saved the ones before it go back. */
  function placeAll(person: string, places: ReadonlyMap<string, { unitId: string | null; subgroups: boolean }>): void {
    const before = new Map(bots.all().map((bot) => [bot.id, { unitId: bot.unitId ?? null, subgroups: bot.unitSubgroups === true }]));
    const done: string[] = [];
    try {
      for (const [botId, at] of places) {
        done.unshift(botId);
        bots.place(person, botId, at);
      }
    } catch (error) {
      for (const botId of done) {
        try {
          if (before.has(botId)) bots.place(person, botId, before.get(botId)!);
        } catch (again) {
          console.error("a bot could not be put back in its group:", again);
        }
      }
      throw error;
    }
  }
  /** Runs the operations in order, in one transaction. `lines` is what each does, `undo` what takes it back (newest
   * first) and `confirm` whether one of them needs a yes. */
  function execute(person: string, operations: readonly OrgOperation[], keep: boolean, via: OperationPath, { sees = () => true, born, moving, expect, record }: OperationHooks = {}): Outcome {
    const say = sayTo(person);
    /** `shown` is what only the card carries: a group's text is not for the decision log. */
    const lines: string[] = [], shown: string[] = [], undo: OrgOperation[] = [];
    const kept: KeptOperation[] = [], led: { unitId: string; former: string | null; next: string | null }[] = [];
    let confirm = false, undoable = true, takes = false, gives = false;
    const warnings: StudioWarning[] = [], notices: string[] = [];
    /** The groups to look at once the plan is through: the ones being put together, and the ones that had a way to a person. */
    const assembled = new Set<string>();
    /** The ones told of everything they lack: a bot that makes a group says it to its person, and activating one says it to all. */
    const starting = new Set<string>();
    const hadResource = org.work ? org.units().filter((unit) => org.work!.resourceOf(unit.id)).map((unit) => unit.id) : [];
    const nameOf = (id: string) => org.units().find((unit) => unit.id === id)?.name ?? id;
    const named = new Map<string, string>();
    const find = (asked: string) => {
      const units = org.units(), reference = named.get(asked) ?? asked;
      const found = units.find((unit) => unit.id === reference) ?? units.filter((unit) => unit.name.toLocaleLowerCase() === reference.toLocaleLowerCase());
      if (!Array.isArray(found)) return found;
      if (found.length === 1) return found[0]!;
      if (found.length > 1) throw new OrgSetupError(`more than one group is called ${reference}; use its id from group_setup`, 409);
      throw new OrgError("missing");
    };
    /** Says of what is not there whether this person may do what named it: an undo tells that, and nothing else, to who may. */
    const sought = <T>(look: () => T, may: () => boolean): T => {
      try {
        return look();
      } catch (error) {
        throw error instanceof OrgError && ["missing", "bot", "person"].includes(error.code) && may() ? new OrgError(error.code, { gone: true }) : error;
      }
    };
    const changesStructure = () => org.hasStructure(person);
    const parentId = (reference: string | undefined) => (reference === undefined || reference === TOP ? null : sought(() => find(reference), changesStructure).id);
    const personOf = (reference: string) => org.people().find((one) => one.id === reference || one.email.toLowerCase() === reference.toLowerCase());
    const known = (reference: string) => personOf(reference) ?? (() => { throw new OrgError("person"); })();
    /** Before a person is looked for: who manages nothing here learns nothing of who has an account. */
    const answersFor = (unitId: string) => org.view(person).units.some((unit) => unit.id === unitId && unit.manages);
    const manages = (unitId: string) => {
      if (!org.hasStructure(person) && !answersFor(unitId)) throw new OrgError("denied");
    };
    const roleIn = (unitId: string, personId: string): OrgRole | undefined => org.peopleOf(unitId).get(personId);
    const places = new Map<string, { unitId: string | null; subgroups: boolean }>();
    const texts: { unitId: string; text: string }[] = [];
    const defaults: { unitId: string; value: UnitDefaults }[] = [];
    /** A group's defaults as the card shows them, one field a line, the instructions whole. */
    const listed = ({ modelSelection, approvalMode, capabilityProfile, soul }: UnitDefaults): string[] => {
      const lines = [
        modelSelection ? say("server.org.defaultsModel", { value: `${modelSelection.instanceId} · ${modelSelection.model}${modelSelection.effort ? ` · ${modelSelection.effort}` : ""}` }) : "",
        approvalMode ? say("server.org.defaultsApproval", { value: approvalMode }) : "",
        capabilityProfile ? say("server.org.defaultsProfile", { value: capabilityProfile }) : "",
        ...(soul?.trim() ? [say("server.org.defaultsSoul"), soul] : []),
      ].filter(Boolean);
      return lines.length ? lines : [say("server.org.defaultsNone")];
    };
    const botOf = (reference: string) => {
      const all = bots.all().filter((bot) => !bot.defaultBot && sees(bot.id));
      const alike = all.filter((bot) => bot.name.toLocaleLowerCase() === reference.toLocaleLowerCase());
      const found = all.find((bot) => bot.id === reference) ?? (alike.length === 1 ? alike[0] : undefined);
      if (!found) throw new OrgError("bot");
      return found;
    };
    /** The bot is back in the group it coordinated. Whoever coordinates it by now stays, and who may not choose a
     * coordinator returns only the bot. */
    const leadAgain = (bot: { id: string; name: string }, unitId: string) => {
      if (org.coordinatorOf(unitId) !== null) return;
      try {
        const change = org.setCoordinator(person, unitId, bot.id, { tell: false });
        if (change) led.push(change);
      } catch (error) {
        if (!(error instanceof OrgError) || error.code !== "denied") throw error;
        notices.push(say("server.org.coordinatorNotBack", { bot: bot.name, group: nameOf(unitId) }));
      }
    };
    placing = places;
    try { org.transaction(() => {
      for (const operation of operations) {
        if (operation.op === "create_group") {
          const unit = org.createUnit(person, { name: operation.name, parentId: parentId(operation.parent), label: operation.label, defaultLevel: operation.level });
          lines.push(unit.parentId ? say("server.org.createdInside", { name: unit.name, parent: nameOf(unit.parentId) }) : say("server.org.created", { name: unit.name }));
          lines.push(say("server.org.assembling", { name: unit.name }));
          undo.unshift({ op: "archive_group", group: unit.id });
          assembled.add(unit.id);
          if (via === "bot") starting.add(unit.id);
          const { as, ...asked } = operation as NamedGroup;
          if (as !== undefined) named.set(as, unit.id);
          kept.push({ ...asked, ...(operation.parent === undefined ? {} : { parent: unit.parentId ?? TOP }), id: unit.id });
          continue;
        }
        if (operation.op === "move_bot") {
          const bot = botOf(operation.bot);
          const isNew = born?.has(bot.id) === true;
          const before = places.get(bot.id) ?? (isNew ? { unitId: null, subgroups: false } : { unitId: bot.unitId ?? null, subgroups: bot.unitSubgroups === true });
          const to = operation.group === NONE ? null : sought(() => find(operation.group), () => bots.may(person, bot.id, before.unitId, operation.group)).id;
          const subgroups = to !== null && (operation.subgroups ?? (to === before.unitId && before.subgroups));
          if (!isNew && !bots.may(person, bot.id, before.unitId, to)) throw new OrgError("denied");
          if (to === before.unitId && subgroups === before.subgroups) continue;
          moving?.({ bot: bot.id, to, subgroups });
          places.set(bot.id, { unitId: to, subgroups });
          if (to !== null) assembled.add(to);
          bots.stage(bot.id, to);
          const leaves = to !== before.unitId && before.unitId !== null && org.coordinatorOf(before.unitId) === bot.id;
          if (to !== before.unitId) {
            if (to !== null) org.answerable(to);
            org.moveBot(person, bot, to, before.unitId);
          }
          if (to !== null && (operation as MoveBack).led) leadAgain(bot, to);
          lines.push(to === null ? say("server.org.botOut", { bot: bot.name })
            : say(to === before.unitId ? "server.org.botUnder" : "server.org.botIn", { bot: bot.name, group: nameOf(to) }));
          // Giving a group the bot gives its people the bot's shared conversations (Q773).
          gives ||= to !== null && (to !== before.unitId || (subgroups && !before.subgroups));
          takes ||= to !== before.unitId || !subgroups;
          kept.push({ op: "move_bot", bot: bot.id, group: to ?? NONE, subgroups, ...(leaves ? { led: before.unitId } : {}) });
          const back: MoveBack = { op: "move_bot", bot: bot.id, group: before.unitId ?? NONE, subgroups: before.subgroups, ...(leaves ? { led: true } : {}) };
          undo.unshift(back);
          continue;
        }
        if (operation.op === "set_reach") {
          const before = reaching ?? org.reach(), { reach } = operation;
          if (reach === before) continue;
          if (!changesStructure()) throw new OrgError("denied");
          reaching = reach;
          lines.push(say(REACH_LINES[reach]));
          const wider = UNIT_REACHES.indexOf(reach) < UNIT_REACHES.indexOf(before);
          gives ||= wider;
          takes ||= !wider;
          kept.push({ op: "set_reach", reach });
          undo.unshift({ op: "set_reach", reach: before });
          continue;
        }
        const unit = sought(() => find(operation.group), () => (operation.op === "change_group" || operation.op === "archive_group") && changesStructure());
        if (operation.op === "activate_unit") {
          const back = (operation as ActivateBack).back === true;
          manages(unit.id);
          if (unit.assembling !== back) moving?.({ activate: unit.id, on: !back });
          org.setAssembling(person, unit.id, back);
          if (unit.assembling === back) continue;
          lines.push(say(back ? "server.org.assembling" : "server.org.activated", { name: unit.name }));
          gives ||= !back;
          if (!back) starting.add(unit.id);
          takes ||= back;
          kept.push({ op: "activate_unit", group: unit.id });
          const other: ActivateBack = { op: "activate_unit", group: unit.id, ...(back ? {} : { back: true }) };
          undo.unshift(other);
          continue;
        }
        if (operation.op === "set_coordinator") {
          const to = operation.bot === NONE ? null : sought(() => botOf(operation.bot), () => org.hasStructure(person) || answersFor(unit.id));
          const before = org.view(person).units.find((one) => one.id === unit.id)?.coordinatorId ?? null;
          moving?.({ coordinate: unit.id, bot: to?.id ?? null });
          const change = org.setCoordinator(person, unit.id, to?.id ?? null, { tell: false });
          if (change) led.push(change);
          if ((to?.id ?? null) === before) continue;
          lines.push(to ? say("server.org.coordinatorSet", { bot: to.name, group: unit.name }) : say("server.org.coordinatorCleared", { group: unit.name }));
          // What the yes gives, as the installation's setting stands (unit-wall.ts).
          if (to) lines.push(say(COORDINATOR_REACH[org.view(person).reach], { bot: to.name }));
          // Coordinating widens whom the bot reaches.
          gives ||= to !== null;
          kept.push({ op: "set_coordinator", group: unit.id, bot: to?.id ?? NONE });
          undo.unshift({ op: "set_coordinator", group: unit.id, bot: before ?? NONE });
          continue;
        }
        if (operation.op === "set_group_work") {
          if (!org.work) throw new OrgSetupError(`${operation.op} is not available here`, 403, "server.org.failed.denied", "wrong-path");
          manages(unit.id);
          const { bot, person: turnsTo, pick, types } = operation;
          const patch = sought(() => ({
            ...(bot === undefined ? {} : { bot: bot === NONE ? null : botOf(bot).id }), ...(turnsTo === undefined ? {} : { person: turnsTo === NONE ? null : known(turnsTo).id }),
            ...(pick === undefined ? {} : { pick }), ...(types === undefined ? {} : { types: types.map((one) => ({ type: one.type, bots: [...new Set(one.bots.map((id) => botOf(id).id))] })) }),
          }), () => answersFor(unit.id));
          const { before, fields } = org.work.change(person, unit.id, patch);
          if (!fields.length) continue;
          if (fields.some((field) => field !== "person")) moving?.({ work: unit.id, was: before, is: { ...before, ...patch } });
          const fieldsOf = (value: Partial<typeof before>): Omit<Extract<OrgOperation, { op: "set_group_work" }>, "op" | "group"> => ({
            ...(fields.includes("bot") ? { bot: value.bot ?? NONE } : {}), ...(fields.includes("person") ? { person: value.person ?? NONE } : {}),
            ...(fields.includes("pick") ? { pick: value.pick } : {}), ...(fields.includes("types") ? { types: value.types } : {}),
          });
          const group = unit.name;
          if (fields.includes("bot")) lines.push(patch.bot ? say("server.org.workBot", { bot: botOf(patch.bot).name, group }) : say("server.org.workBotNone", { group }));
          if (fields.includes("person")) lines.push(patch.person ? say("server.org.workPerson", { person: known(patch.person).name, group }) : say("server.org.workPersonNone", { group }));
          if (fields.includes("pick")) lines.push(say(PICKS[patch.pick!], { group }));
          if (fields.includes("types")) lines.push(patch.types!.length ? say("server.org.workTypes", { group, types: patch.types!.map((one) => `${one.type}: ${one.bots.map((id) => botOf(id).name).join(", ")}`).join("; ") }) : say("server.org.workTypesNone", { group }));
          kept.push({ op: operation.op, group: unit.id, ...fieldsOf(patch) });
          undo.unshift({ op: operation.op, group: unit.id, ...fieldsOf(before) });
          continue;
        }
        if (operation.op === "set_group_defaults") {
          const current = org.defaults(person, unit.id).own;
          if (operation.before !== undefined && operation.before !== seenMark(operation.op, JSON.stringify(current), null)) throw new OrgSetupError("the group's defaults changed", 409, "server.org.failed.defaultsChanged");
          lines.push(say("server.org.defaultsSet", { name: unit.name }));
          shown.push(say("server.org.defaultsNew"), ...listed(operation.defaults as UnitDefaults), say("server.org.defaultsNow"), ...listed(current));
          kept.push({ op: operation.op, group: unit.id, fields: Object.keys(operation.defaults) });
          defaults.push({ unitId: unit.id, value: operation.defaults as UnitDefaults });
          confirm = true;
          undoable = false;
          continue;
        }
        if (operation.op === "set_group_context" || operation.op === "undo_group_context") {
          const { text: current, previous } = org.context(person, unit.id);
          if (operation.before !== undefined && operation.before !== seenMark(operation.op, current, previous)) throw new OrgSetupError("the group's context changed", 409, "server.org.failed.changed");
          if (operation.op === "undo_group_context" && !previous) throw new OrgSetupError("this group's context has no earlier version", 409, "server.org.failed.noEarlier");
          const text = operation.op === "set_group_context" ? operation.text : previous!.text;
          const bytes = String(Buffer.byteLength(text, "utf8"));
          lines.push(say(operation.op === "undo_group_context" ? "server.org.contextUndone" : text.trim() ? "server.org.contextSet" : "server.org.contextCleared", { name: unit.name, bytes }));
          if (operation.op === "undo_group_context") shown.push(say("server.org.contextBack"), text || say("server.org.contextNone"));
          else if (text.trim()) shown.push(say("server.org.contextNew"), text);
          shown.push(say("server.org.contextNow"), current || say("server.org.contextNone"));
          kept.push({ op: operation.op, group: unit.id });
          texts.push({ unitId: unit.id, text });
          confirm = true;
          undoable = false;
          continue;
        }
        if (operation.op === "change_group") {
          // Asked before the group moves: what its bots would get by it.
          const moves = operation.parent === undefined ? null : parentId(operation.parent);
          const gained = moves !== null && moves !== unit.parentId ? org.gainsUnder(unit.id, moves) : [];
          if (operation.parent !== undefined && moves !== unit.parentId) moving?.({ group: unit.id, parent: moves });
          const after = org.changeUnit(person, unit.id, {
            ...(operation.name !== undefined ? { name: operation.name } : {}),
            ...(operation.parent !== undefined ? { parentId: parentId(operation.parent) } : {}),
            ...(operation.label !== undefined ? { label: operation.label } : {}),
            ...(operation.level !== undefined ? { defaultLevel: operation.level } : {}),
          });
          const changes = [
            after.name !== unit.name ? say("server.org.renamed", { name: after.name }) : "",
            after.parentId !== unit.parentId ? (after.parentId ? say("server.org.movedInside", { parent: nameOf(after.parentId) }) : say("server.org.movedTop")) : "",
            after.label !== unit.label ? say("server.org.labelled", { label: after.label }) : "",
            after.defaultLevel !== unit.defaultLevel ? say(after.defaultLevel === "chat" ? "server.org.levelChat" : "server.org.levelView") : "",
          ].filter(Boolean);
          lines.push(say("server.org.changedGroup", { name: unit.name, changes: changes.join(", ") || say("server.org.unchanged") }));
          // Entering a released line gives the bots its resources, so it waits on the person as a single bot does.
          gives ||= gained.length > 0 || (unit.defaultLevel === "view" && after.defaultLevel === "chat");
          takes ||= unit.defaultLevel === "chat" && after.defaultLevel === "view";
          // Only what changed: undoing it leaves alone what was changed since beside it.
          const changed = (from: Unit) => ({
            ...(after.name !== unit.name ? { name: from.name } : {}), ...(after.parentId !== unit.parentId ? { parent: from.parentId ?? TOP } : {}),
            ...(after.label !== unit.label ? { label: from.label } : {}), ...(after.defaultLevel !== unit.defaultLevel ? { level: from.defaultLevel } : {}),
          });
          if (changes.length) {
            kept.push({ op: "change_group", group: unit.id, ...changed(after) });
            undo.unshift({ op: "change_group", group: unit.id, ...changed(unit) });
          }
        } else if (operation.op === "archive_group") {
          org.archiveUnit(person, unit.id);
          lines.push(say("server.org.archived", { name: unit.name }));
          kept.push({ op: "archive_group", group: unit.id });
          confirm = true;
          undoable = false;
        } else if (operation.op === "add_person") {
          manages(unit.id);
          const target = sought(() => known(operation.person), () => (operation.role === "responsible" ? changesStructure() : answersFor(unit.id))), before = roleIn(unit.id, target.id), role = operation.role ?? "member";
          moving?.({ person: target, group: unit.id, role });
          org.setPerson(person, unit.id, target.id, role);
          lines.push(say(role === "member" ? "server.org.putMember" : "server.org.putResponsible", { name: target.name, email: target.email, group: unit.name }));
          gives = true;
          if (before === role) continue;
          kept.push({ op: "add_person", group: unit.id, person: target.id, role });
          undo.unshift(before ? { op: "add_person", group: unit.id, person: target.id, role: before } : { op: "remove_person", group: unit.id, person: target.id });
        } else {
          manages(unit.id);
          const found = personOf(operation.person), personId = found?.id ?? operation.person;
          const before = roleIn(unit.id, personId);
          // One who is no longer in the installation had nothing to lose.
          if (found) moving?.({ person: found, group: unit.id, role: null });
          org.removePerson(person, unit.id, personId);
          lines.push(say("server.org.takenOut", { who: found ? `${found.name} (${found.email})` : personId, group: unit.name }));
          if (before) {
            undo.unshift({ op: "add_person", group: unit.id, person: personId, role: before });
            kept.push({ op: "remove_person", group: unit.id, person: personId });
            takes = true;
          }
        }
      }
      for (const { id, name } of org.units()) {
        const whole = starting.has(id);
        if (!whole && !assembled.has(id) && !hadResource.includes(id)) continue;
        const resource = org.work ? org.work.resourceOf(id) !== null : undefined;
        const inside = whole ? bots.all().filter((bot) => !bot.hidden && !bot.defaultBot && sees(bot.id) && placeOf(bot.id)?.unitId === id) : [];
        const lacking = inside.filter((bot) => bots.unconnected?.(person, bot.id, id) === true);
        // One told only of its way to a person is told whether or not a bot is still in it.
        for (const code of missingOf({ bots: !whole || inside.length > 0, coordinator: org.coordinatorOf(id) !== null, resource, unconnected: lacking.length > 0 }, whole)) {
          for (const bot of code === "no-connection" ? lacking : [null]) {
            warnings.push({ code, group: id, ...(bot && { bot: bot.id }) });
            lines.push(say(MISSING_LINES[code], { group: name, bot: bot?.name ?? "" }));
          }
        }
      }
      confirm ||= gives;
      if (!keep) return;
      const outcome = { lines, shown, undo, confirm, undoable, takes, gives, kept, warnings, notices };
      expect?.(outcome);
      record?.(outcome);
      placeAll(person, places);
      // Asks who manages the group once more, in the transaction that records the change.
      for (const { unitId, text } of texts) org.setContext(person, unitId, text);
      for (const { unitId, value } of defaults) org.setDefaults(person, unitId, value);
      if (reaching !== null) org.setReach(person, reaching);
    });
    } finally {
      bots.unstage();
      placing = new Map();
      reaching = null;
    }
    // The rooms follow a coordinator only once it holds: a rehearsal, or a plan taken back, touches none.
    if (keep) for (const { unitId, former, next } of led) org.coordinatorTold(unitId, former, next);
    return { lines, shown, undo, confirm, undoable, takes, gives, kept, warnings, notices };
  }

  return {
    /** What a fact of the structure is now, for an undo to compare (touched.ts); null for what is gone or is not kept. */
    valueOf(key: string): unknown {
      if (key === "reach") return reaching ?? org.reach();
      const at = factOf(key);
      if (!at) return null;
      const { kind, id, fact } = at;
      if (kind === "bot") {
        const place = fact === "group" ? placeOf(id) : null;
        return place && { unit: place.unitId, subgroups: place.subgroups };
      }
      const unit = org.units().find((one) => one.id === id);
      if (!unit) return null;
      if (fact === "people") return [...org.peopleOf(id)].sort(([one], [other]) => (one < other ? -1 : 1));
      if (fact.startsWith("person:")) return org.peopleOf(id).get(fact.slice("person:".length)) ?? null;
      if (fact === "coordinator") return org.coordinatorOf(id);
      if (fact.startsWith("work.")) return org.work?.current(id)[fact.slice("work.".length) as keyof GroupWork] ?? null;
      return { name: unit.name, parent: unit.parentId, label: unit.label, level: unit.defaultLevel, assembling: unit.assembling }[fact] ?? null;
    },
    /** Runs the operations in order, all of them or none. */
    run(person: string, operations: readonly OrgOperation[], via: OperationPath, hooks?: OperationHooks): Outcome {
      assertPath(operations, via);
      return execute(person, operations, true, via, hooks);
    },
    /** What the run would do, with nothing kept. */
    rehearse(person: string, operations: readonly OrgOperation[], via: OperationPath, hooks?: OperationHooks): Outcome {
      assertPath(operations, via);
      let seen: Outcome | undefined;
      try {
        org.transaction(() => {
          seen = execute(person, operations, false, via, hooks);
          throw new Rehearsal();
        });
      } catch (error) {
        if (!(error instanceof Rehearsal)) throw error;
      }
      return seen!;
    },
  };
}
export type Operations = ReturnType<typeof createOperations>;

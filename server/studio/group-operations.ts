// The operations on the groups, as one family of the Studio's (apply.ts): what a call may carry, and what each does to
// the structure (operations.ts) with what a move gives and takes (impact.ts).
import { z } from "zod";

import type { OrgOperation } from "../../shared/org.ts";
import { ORG_LIMITS } from "../identity/org.ts";
import { UNIT_CONTEXT_MAX_BYTES } from "../unit-context.ts";
import { unitDefaultsSchema } from "../unit-defaults.ts";
import { UNIT_REACHES } from "../unit-wall.ts";
import type { FamilyOutcome, OperationFamily } from "./apply.ts";
import type { Impact, ImpactMove } from "./impact.ts";
import { OPERATION_PATHS, type Operations, type Outcome } from "./operations.ts";
import type { StudioViewer } from "./structure.ts";
import type { Touches } from "./touched.ts";

const group = z.string().trim().min(1).max(ORG_LIMITS.name * 4);
const fields = { name: z.string().max(ORG_LIMITS.name * 4), parent: z.string().max(ORG_LIMITS.name * 4), label: z.string().max(ORG_LIMITS.label * 4), level: z.enum(["view", "chat"]) };
/** What a bot's plan may carry (org-setup-requests.ts). */
export const plannedGroupSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("create_group"), name: fields.name, parent: fields.parent.optional(), label: fields.label.optional(), level: fields.level.optional() }).strict(),
  z.object({ op: z.literal("change_group"), group, name: fields.name.optional(), parent: fields.parent.optional(), label: fields.label.optional(), level: fields.level.optional() }).strict(),
  z.object({ op: z.literal("archive_group"), group }).strict(),
  z.object({ op: z.literal("activate_unit"), group }).strict(),
  z.object({ op: z.literal("add_person"), group, person: z.string().trim().min(1).max(254), role: z.enum(["member", "responsible"]).optional() }).strict(),
  z.object({ op: z.literal("remove_person"), group, person: z.string().trim().min(1).max(254) }).strict(),
  z.object({ op: z.literal("set_group_context"), group, text: z.string().refine((value) => Buffer.byteLength(value, "utf8") <= UNIT_CONTEXT_MAX_BYTES, `at most ${UNIT_CONTEXT_MAX_BYTES} bytes`) }).strict(),
  z.object({ op: z.literal("set_coordinator"), group, bot: z.string().trim().min(1).max(128) }).strict(),
  z.object({
    op: z.literal("set_group_work"), group, bot: z.string().trim().min(1).max(128).optional(), person: z.string().trim().min(1).max(254).optional(), pick: z.enum(["load", "order", "type"]).optional(),
    types: z.array(z.object({ type: z.string().trim().min(1).max(ORG_LIMITS.label), bots: z.array(z.string().trim().min(1).max(128)).min(1).max(20) }).strict()).max(20)
      .refine((all) => new Set(all.map(({ type }) => type.toLocaleLowerCase())).size === all.length, "each type once").optional(),
  }).strict(),
  z.object({ op: z.literal("undo_group_context"), group }).strict(),
  z.object({ op: z.literal("set_group_defaults"), group, defaults: unitDefaultsSchema }).strict(),
  z.object({ op: z.literal("move_bot"), bot: z.string().trim().min(1).max(128), group, subgroups: z.boolean().optional() }).strict(),
]);
/** With the reach between groups, which a bot changes by its settings tool alone. */
export const groupOperationSchema = z.discriminatedUnion("op", [...plannedGroupSchema.options, z.object({ op: z.literal("set_reach"), reach: z.enum(UNIT_REACHES) }).strict()]);
/** What it writes is a file outside identity.db, which the transaction of a call does not cover: it goes alone. */
export const isAlone = (one: { op: string }): boolean => ["set_group_context", "undo_group_context", "set_group_defaults", "set_reach"].includes(one.op);

/** What each touches (touched.ts). A group made and filled since is not taken away by undoing it, so its people count. */
export const GROUP_TOUCHES: Readonly<Record<OrgOperation["op"], Touches>> = {
  create_group: ({ id }) => ["name", "parent", "label", "level", "people"].map((fact) => `unit:${id}.${fact}`),
  change_group: ({ op: _op, group: unit, ...changed }) => Object.keys(changed).map((fact) => `unit:${unit}.${fact}`),
  archive_group: ({ group: unit }) => [`unit:${unit}.name`],
  activate_unit: ({ group: unit }) => [`unit:${unit}.assembling`],
  add_person: ({ group: unit, person }) => [`unit:${unit}.person:${person}`],
  remove_person: ({ group: unit, person }) => [`unit:${unit}.person:${person}`],
  move_bot: ({ bot, led }) => [`bot:${bot}.group`, ...(led ? [`unit:${led}.coordinator`] : [])],
  set_coordinator: ({ group: unit }) => [`unit:${unit}.coordinator`],
  set_reach: () => ["reach"],
  set_group_context: ({ group: unit }) => [`unit:${unit}.context`],
  undo_group_context: ({ group: unit }) => [`unit:${unit}.context`],
  set_group_defaults: ({ group: unit }) => [`unit:${unit}.defaults`],
  set_group_work: ({ op: _op, group: unit, ...changed }) => Object.keys(changed).map((fact) => `unit:${unit}.work.${fact}`),
};

export interface GroupFamilyDeps {
  operations: Operations;
  impact(viewer: StudioViewer, move: ImpactMove): Impact;
  /** The structure changed: who listens reads again. */
  changed(): void;
  /** The bots that take no new work, and what stops the work these are doing. */
  heldBots(): readonly string[];
  stop(botIds: readonly string[]): Promise<unknown>;
}

export function groupFamily({ operations, impact, changed, heldBots, stop }: GroupFamilyDeps): OperationFamily {
  const names = Object.keys(OPERATION_PATHS) as OrgOperation["op"][];
  const outcomeOf = (done: Outcome, moves: readonly Impact[]): FamilyOutcome => {
    const gains = moves.flatMap((one) => one.gains), losses = moves.flatMap((one) => one.losses), hidden = moves.some((one) => one.hidden), stays = moves.find((one) => one.stays)?.stays;
    return {
      ...(done.warnings.length ? { warnings: done.warnings } : {}), lines: done.lines, shown: done.shown, undo: done.undo, undoable: done.undoable, kept: done.kept, notices: done.notices, gains, losses, hidden,
      confirm: done.confirm || done.takes || gains.length > 0 || losses.length > 0 || hidden,
      ...(stays ? { stays } : {}),
    };
  };
  const sees = (viewer: StudioViewer) => (botId: string) => viewer.visible.bot(botId);
  return {
    name: "groups",
    operations: Object.fromEntries(names.map((op) => [op, { paths: OPERATION_PATHS[op], input: groupOperationSchema, touches: GROUP_TOUCHES[op] as Touches, ...(isAlone({ op }) ? { alone: true as const } : {}) }])),
    valueOf: operations.valueOf,
    rehearse(viewer, asked, via) {
      const moves: Impact[] = [];
      const done = operations.rehearse(viewer.person, asked as OrgOperation[], via, { sees: sees(viewer), moving: (move) => void moves.push(impact(viewer, move)) });
      return outcomeOf(done, moves);
    },
    async run(viewer, asked, { expect, record }, via) {
      const moves: Impact[] = [], held = new Set(heldBots());
      operations.run(viewer.person, asked as OrgOperation[], via, {
        sees: sees(viewer), moving: (move) => void moves.push(impact(viewer, move)),
        expect: (done) => expect(outcomeOf(done, moves)), record: (done) => record(outcomeOf(done, moves)),
      });
      changed();
      // As a pause does: a group put back stops what its bots are doing now.
      const stopped = asked.some((one) => one.op === "activate_unit") ? heldBots().filter((id) => !held.has(id)) : [];
      if (stopped.length) await stop(stopped);
    },
  };
}

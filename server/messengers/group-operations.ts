// The operations of the Studio on the groups of a messenger, as one family of its executor (server/studio/apply.ts).
// Security invariants: a group is decided on by a person at the screen and never by a bot (N3), so every operation has that
// one path; and what a connection may read there is the list that was on the screen, never one that was read after the yes.
import { z } from "zod";

import { GROUP_MARKS, GROUP_MODES, type GroupMode } from "../../shared/messengers.ts";
import type { GroupDecision, MessengerGroup, MessengerGroups } from "../identity/messenger-groups.ts";
import { MessengerError } from "../identity/messengers.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import type { FamilyOutcome, OperationFamily } from "../studio/apply.ts";
import type { StoredOperation } from "../studio/changes.ts";
import type { StudioViewer } from "../studio/structure.ts";
import type { ConnectionView } from "./group-connections.ts";
import { groupTitle } from "./group-view.ts";

const id = z.string().min(1).max(200);
const mode = z.enum(GROUP_MODES), bots = z.array(id).min(1).max(20);
const tools = z.array(z.strictObject({ bot: id, connection: id, mark: z.enum(GROUP_MARKS) })).max(200);
const batch = z.strictObject({ size: z.number().int(), minutes: z.number().int() });
/** The group, by the channels' own id, and the revision its author saw; 0 while nobody decided on it. */
const seen = { group: id, revision: z.number().int().nonnegative() };

const operationSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("activate_messenger_group"), ...seen, mode, bots, tools, batch: batch.optional() }),
  z.strictObject({ op: z.literal("change_messenger_group"), ...seen, mode: mode.optional(), bots: bots.optional(), tools: tools.optional(), batch: batch.optional() }),
  z.strictObject({ op: z.literal("stop_messenger_group"), ...seen }),
  z.strictObject({ op: z.literal("refuse_messenger_group"), ...seen }),
  z.strictObject({ op: z.literal("take_out_messenger_group"), ...seen }),
  z.strictObject({ op: z.literal("resume_messenger_initiative"), ...seen }),
  z.strictObject({ op: z.literal("resend_messenger_presentation"), ...seen }),
  z.strictObject({ op: z.literal("forget_messenger_group"), ...seen }),
  /** `found`: one the service lists and nothing is kept of yet (GET /api/messengers/:id/groups). */
  z.strictObject({ op: z.literal("add_messenger_group"), channel: id, found: id }),
]);
type GroupOperation = z.infer<typeof operationSchema>;
const OPERATIONS = operationSchema.options.map((option) => option.shape.op.value);

const MODES: Record<GroupMode, ServerLineKey> = { called: "server.messengers.group.called", follows: "server.messengers.group.follows", acts: "server.messengers.group.acts" };

/** A group of a channel as its service lists it; `id` is the service's own, which never leaves the server. */
export interface ListedGroup { found: string; id: string; name?: string }

export interface MessengerGroupFamilyDeps {
  groups: MessengerGroups;
  connectionView(bot: string): Promise<readonly ConnectionView[]>;
  /** Has the bot leave the group; false when the service did not let it. */
  leave(group: string): Promise<boolean>;
  /** Has the bot leave, and deletes all that is kept of the group. Rejects when it could not, to be asked again. */
  forget(group: string, by: string): Promise<void>;
  /** Whether the group's channel is down: it can still be deleted, and the bot leaves it later. */
  offline(group: string): boolean;
  /** Tells the group that the bot reads it, where it is to; `again`: also when it was told. */
  present(group: string, again: boolean): void;
  /** Whether the service shows the bot all that is written there. */
  readsAll(group: string): boolean;
  /** Those the service lists and nothing is kept of. */
  list(channel: string): Promise<readonly ListedGroup[]>;
  /** Keeps one, as a group the bot was just put in, and gives its id. */
  keep(channel: string, group: ListedGroup): string;
  /** On the database of the groups' registry. */
  transaction<T>(work: () => T): T;
  /** The id of who has this key. */
  personId(person: string): string;
  names: { bot(id: string): string | null; group(id: string): string | null };
  language?(person: string): string | undefined;
  changed(): void;
  /** A group was let in, or is no longer: the connections go by it at once. */
  regrouped?(): void;
}

/** Thrown to take back a run that only looks. */
class Rehearsal extends Error {}
type Done = Pick<FamilyOutcome, "lines" | "confirm"> & { shown?: string[]; kept: StoredOperation[]; undo?: StoredOperation[] };
/** By bot. */
type Views = ReadonlyMap<string, readonly ConnectionView[]>;

export function messengerGroupFamily({ groups, connectionView, leave, forget, offline, present, readsAll, list, keep, transaction, personId, names, language, changed, regrouped }: MessengerGroupFamilyDeps): OperationFamily {
  /** What the connections were seen to do when each operation was looked at: the run that follows goes by the same. */
  const looked = new WeakMap<object, Views>();
  /** The same for the group the service listed. */
  const picked = new WeakMap<object, ListedGroup>();

  async function look(by: string, asked: GroupOperation): Promise<Views> {
    if (asked.op === "add_messenger_group") {
      // Security: the service is asked for nothing by whoever may not decide here.
      groups.adding(by, asked.channel);
      const one = (await list(asked.channel)).find(({ found }) => found === asked.found);
      if (!one) throw new MessengerError("group");
      picked.set(asked, one);
      looked.set(asked, new Map());
      return new Map();
    }
    const marked = "tools" in asked ? new Set(asked.tools?.map(({ bot }) => bot)) : new Set<string>();
    // Listing the tools of a connection starts it, which is not for whoever may not decide here.
    const views: Views = new Map(groups.mayDecide(by, asked.group) ? await Promise.all([...marked].map(async (bot) => [bot, await connectionView(bot)] as const)) : []);
    looked.set(asked, views);
    return views;
  }

  /** Does one operation, inside a transaction. */
  function perform(viewer: StudioViewer, by: string, asked: GroupOperation, views: Views): Done {
    const say = (key: ServerLineKey, params?: Record<string, string | number>) => serverLine(language?.(viewer.person), key, params);
    if (asked.op === "add_messenger_group") {
      groups.adding(by, asked.channel);
      const name = groupTitle(picked.get(asked)!.name ?? null);
      return { lines: [say("server.messengers.group.added", { group: name === null ? say("server.messengers.group.unnamed") : `"${name}"` })], confirm: false, kept: [{ op: asked.op, channel: asked.channel, found: asked.found }] };
    }
    const title = groupTitle(names.group(asked.group)), group = title === null ? say("server.messengers.group.unnamed") : `"${title}"`;
    const botNamed = (bot: string) => (viewer.visible.bot(bot) ? names.bot(bot) : null) ?? say("server.messengers.change.anotherBot");
    const viewOf = (bot: string, connection: string) => views.get(bot)?.find((one) => one.connection === connection);
    const at = { op: asked.op, group: asked.group };
    // The bot cannot leave through a channel that is down; it does once the channel is back.
    const owed = (id: string): string[] => (offline(id) ? [say("server.messengers.group.leavesLater")] : []);

    /** The marks with the reads that were shown, once whoever asks is known to be one who may. */
    const withReads = (marks: z.infer<typeof tools>): GroupDecision["tools"] => marks.map((one) => ({ ...one, reads: viewOf(one.bot, one.connection)?.reads ?? null }));
    const inSight = (chosen: readonly string[]) => { if (groups.mayDecide(by, asked.group) && chosen.some((bot) => !viewer.visible.bot(bot))) throw new MessengerError("target"); };
    const listed = (list: readonly string[]) => list.join(", ") || say("server.messengers.group.nothing");
    const marksShown = ({ tools: marks }: MessengerGroup): string[] => marks.map(({ bot, connection, mark, reads }) => {
      const view = viewOf(bot, connection), acts = view && view.reads === null ? say("server.messengers.group.unlisted") : listed(view?.acts ?? []);
      return say(mark === "act" ? "server.messengers.group.onlyActs" : "server.messengers.group.readsToo", { connection, bot: botNamed(bot), reads: listed(reads), acts });
    });
    const keptOf = ({ mode: kept, bots: chosen, tools: marks, batch: size }: MessengerGroup): StoredOperation[] =>
      [{ ...at, mode: kept, bots: chosen, tools: marks.map(({ bot, connection, mark }) => ({ bot, connection, mark })), batch: size }];
    const modeLines = ({ mode: now, bots: chosen }: MessengerGroup) => chosen.map((bot) => say(MODES[now!], { group, bot: botNamed(bot) }));
    /** Said of a change that leaves the group waiting to be told, where it can be. */
    const introduces = ({ mode: now, bots: chosen, readsSince }: MessengerGroup): string[] =>
      (now !== "called" && readsSince === null && readsAll(asked.group) ? [say("server.messengers.group.introducesFirst", { bot: botNamed(chosen[0]!) })] : []);

    switch (asked.op) {
      case "activate_messenger_group": {
        inSight(asked.bots);
        const made = groups.activate(by, asked.group, asked.revision, { mode: asked.mode, bots: asked.bots, tools: withReads(asked.tools), ...(asked.batch ? { batch: asked.batch } : {}) });
        return { lines: [...modeLines(made), ...introduces(made), say("server.messengers.group.everyone")], shown: marksShown(made), confirm: true, kept: keptOf(made), undo: [{ op: "stop_messenger_group", group: asked.group, revision: made.revision }] };
      }
      case "change_messenger_group": {
        const before = groups.group(asked.group);
        inSight([...(asked.bots ?? []), ...(asked.tools ?? []).map(({ bot }) => bot)]);
        const after = groups.change(by, asked.group, asked.revision, {
          ...(asked.mode ? { mode: asked.mode } : {}), ...(asked.bots ? { bots: asked.bots } : {}), ...(asked.tools ? { tools: withReads(asked.tools) } : {}), ...(asked.batch ? { batch: asked.batch } : {}),
        });
        if (!before || after.revision === before.revision) return { lines: [], confirm: false, kept: [] };
        const markOf = (one: MessengerGroup, bot: string, connection: string) => one.tools.find((tool) => tool.bot === bot && tool.connection === connection);
        const came = after.bots.filter((bot) => !before.bots.includes(bot)), went = before.bots.filter((bot) => !after.bots.includes(bot));
        const wider = after.tools.filter(({ bot, connection, mark, reads }) => {
          const had = markOf(before, bot, connection);
          return !had || (mark === "read-act" && (had.mark === "act" || reads.some((tool) => !had.reads.includes(tool))));
        });
        const unmarked = before.tools.filter(({ bot, connection }) => !markOf(after, bot, connection)), narrower = after.tools.filter((one) => !wider.includes(one) && markOf(before, one.bot, one.connection)?.mark !== one.mark);
        const opens = GROUP_MODES.indexOf(after.mode!) > GROUP_MODES.indexOf(before.mode!) || came.length > 0 || wider.length > 0;
        return {
          lines: [
            ...(after.mode !== before.mode ? [...modeLines(after), ...introduces(after)] : modeLines({ ...after, bots: came })), ...went.map((bot) => say("server.messengers.group.botLeaves", { group, bot: botNamed(bot) })),
            ...(after.bots[0] !== before.bots[0] && after.bots.length > 1 ? [say("server.messengers.group.main", { group, bot: botNamed(after.bots[0]!) })] : []),
            ...unmarked.map(({ bot, connection }) => say("server.messengers.group.unmarked", { group, bot: botNamed(bot), connection })),
            ...(after.batch.size !== before.batch.size || after.batch.minutes !== before.batch.minutes ? [say("server.messengers.group.batch", { group, ...after.batch })] : []),
            ...(opens ? [say("server.messengers.group.everyone")] : []),
          ],
          shown: marksShown({ ...after, tools: [...wider, ...narrower] }), confirm: opens, kept: keptOf(after),
        };
      }
      case "stop_messenger_group":
      case "take_out_messenger_group": {
        const before = groups.group(asked.group), after = groups.stop(by, asked.group, asked.revision), out = asked.op === "take_out_messenger_group";
        if (!out && before?.revision === after.revision) return { lines: [], confirm: false, kept: [] };
        return { lines: [say(out ? "server.messengers.group.takenOut" : "server.messengers.group.stopped", { group }), ...(out ? owed(asked.group) : [])], confirm: out, kept: [at] };
      }
      case "refuse_messenger_group":
        groups.refuse(by, asked.group, asked.revision);
        return { lines: [say("server.messengers.group.refused", { group }), ...owed(asked.group)], confirm: true, kept: [at] };
      case "resend_messenger_presentation":
        groups.presentable(by, asked.group, asked.revision);
        return { lines: [say("server.messengers.group.resent", { group })], confirm: true, kept: [at] };
      case "forget_messenger_group":
        // Asked again of one that is gone, it is done already.
        return groups.forgettable(by, asked.group, asked.revision) ? { lines: [say("server.messengers.group.forgetting", { group }), ...(offline(asked.group) ? [say("server.messengers.group.forgettingLater")] : [])], confirm: true, kept: [at] } : { lines: [], confirm: false, kept: [] };
      case "resume_messenger_initiative": {
        const after = groups.resumeInitiative(by, asked.group, asked.revision);
        return after.revision === asked.revision ? { lines: [], confirm: false, kept: [] } : { lines: [say("server.messengers.group.initiative", { group })], confirm: false, kept: [at] };
      }
    }
  }

  const outcomeOf = ({ lines, shown = [], confirm, kept, undo = [] }: Done): FamilyOutcome => ({ lines, shown, confirm, gains: [], losses: [], hidden: false, undoable: undo.length > 0, undo, kept });
  const one = (asked: readonly { op: string }[]) => asked[0] as GroupOperation;

  return {
    name: "messenger-groups",
    operations: Object.fromEntries(OPERATIONS.map((op) => [op, { paths: ["screen"], input: operationSchema, alone: true, touches: ({ group, found }) => [`messenger-group:${String(group ?? found)}`] }])),
    valueOf: (key) => groups.group(key.slice("messenger-group:".length))?.revision ?? null,

    async rehearse(viewer, operations) {
      const asked = one(operations), by = personId(viewer.person), views = await look(by, asked);
      let done: Done | undefined;
      try {
        transaction(() => {
          done = perform(viewer, by, asked, views);
          throw new Rehearsal();
        });
      } catch (error) { if (!(error instanceof Rehearsal)) throw error; }
      return outcomeOf(done!);
    },

    async run(viewer, operations, { expect, record }, _via, by) {
      const asked = one(operations), views = looked.get(asked) ?? await look(by, asked);
      if (asked.op === "forget_messenger_group") {
        const outcome = outcomeOf(perform(viewer, by, asked, views));
        expect(outcome);
        // What the connection holds of it goes too, also when the deletion stopped with the bot already out.
        if (outcome.kept.length) await forget(asked.group, by).finally(() => regrouped?.());
        record(outcome);
        changed();
        return;
      }
      transaction(() => {
        const outcome = outcomeOf(perform(viewer, by, asked, views));
        expect(outcome);
        record(outcome);
      });
      // Before the bot presents itself, or is taken out.
      regrouped?.();
      if (asked.op === "add_messenger_group") {
        groups.added(by, asked.channel, keep(asked.channel, picked.get(asked)!));
        changed();
        return;
      }
      if (asked.op === "refuse_messenger_group" || asked.op === "take_out_messenger_group") {
        // It is silent there already: one the service keeps in the group is shown as stopped, or refused.
        const left = await leave(asked.group).catch(() => false);
        if (left && asked.op === "take_out_messenger_group") groups.left(asked.group);
      }
      const resent = asked.op === "resend_messenger_presentation";
      if (resent || asked.op === "activate_messenger_group" || asked.op === "change_messenger_group") present(asked.group, resent);
      changed();
    },
  };
}

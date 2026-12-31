// The operations of the Studio on what wakes a bot from a channel, as one family of its executor (server/studio/apply.ts).
// Security invariants: a trigger is configured by a person at the screen and never by a bot (N3), so every operation has
// that one path; what it may do alone is written before it goes on; and the history keeps ids and the names of fields: the
// text an undo puts back waits here, in memory, and for a day.
import { randomUUID } from "node:crypto";
import { z } from "zod";

import { mandateSchema, type Mandate } from "../../shared/mandate.ts";
import { triggerInputSchema, type TriggerInput, type TriggerPatch } from "../../shared/messenger-triggers.ts";
import type { MessengerTrigger, MessengerTriggers } from "../identity/messenger-triggers.ts";
import type { Messengers } from "../identity/messengers.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import { StudioRefusal, type FamilyOutcome, type OperationFamily } from "../studio/apply.ts";
import type { StoredOperation } from "../studio/changes.ts";
import type { StudioViewer } from "../studio/structure.ts";
import { mandateWords } from "./mandate-words.ts";

const KEPT_MS = 24 * 60 * 60_000, KEPT_MAX = 500;

const id = z.string().min(1).max(200);
/** The trigger and the revision its author saw. */
const seen = { trigger: id, revision: z.number().int().positive() };
/** Null: nothing alone. Left out: as it is. */
const mandate = mandateSchema.nullable().optional();
/** What each may be is the registry's to say. */
const patch = z.strictObject({
  name: z.string().max(400), instructions: z.string().max(20_000), groups: z.array(id).max(200), words: z.array(z.string().max(400)).max(200), perPerson: z.number(), perGroup: z.number(),
}).partial();

const operationSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("add_trigger"), link: id, trigger: triggerInputSchema }),
  z.strictObject({ op: z.literal("change_trigger"), ...seen, patch }),
  z.strictObject({ op: z.literal("turn_trigger"), ...seen, on: z.boolean(), mandate }),
  z.strictObject({ op: z.literal("take_trigger"), ...seen, mandate }),
  z.strictObject({ op: z.literal("remove_trigger"), ...seen }),
  // What undoes a change and a removal: `kept` names the text that waits here.
  z.strictObject({ op: z.literal("revert_trigger"), ...seen, kept: id }),
  z.strictObject({ op: z.literal("restore_trigger"), link: id, kept: id }),
]);
type TriggerOperation = z.infer<typeof operationSchema>;
const OPERATIONS = operationSchema.options.map((option) => option.shape.op.value);

const FIELDS = ["name", "words", "groups", "instructions", "perPerson", "perGroup"] as const;
type Field = (typeof FIELDS)[number];
const FIELD_LINES: Record<Field, ServerLineKey> = {
  name: "server.messengers.trigger.field.name", words: "server.messengers.trigger.field.words", groups: "server.messengers.trigger.field.groups",
  instructions: "server.messengers.trigger.field.instructions", perPerson: "server.messengers.trigger.field.perPerson", perGroup: "server.messengers.trigger.field.perGroup",
};
/** A name says nothing of what it does. */
const matters = (fields: readonly Field[]) => fields.some((field) => field !== "name");
const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);

export interface TriggerFamilyDeps {
  triggers: MessengerTriggers;
  messengers: Pick<Messengers, "channel" | "channels" | "linksOf">;
  /** What follows a change by a person (host/messenger-trigger-authority.ts); null for one that was not, or is no more.
   * `had`: it had a mandate before. */
  followed(by: string, before: MessengerTrigger | null, after: MessengerTrigger | null, had: boolean): void;
  mandates: {
    get(id: string): Mandate | undefined;
    /** Throws what `give` would. */
    check(id: string, mandate: Mandate, by: { person: string; unattended: boolean }): void;
    give(id: string, mandate: Mandate, by: { person: string; unattended: boolean }): void;
  };
  /** On the database of the triggers' registry. */
  transaction<T>(work: () => T): T;
  /** The id of who has this key. */
  personId(person: string): string;
  botName(id: string): string | null;
  language?(person: string): string | undefined;
  changed(): void;
  /** Of one group a trigger watches, for this bot: its name, whether a connection of the bot is marked there, and whether
   * the bot may speak first there. */
  group(id: string, bot: string): { name: string | null; marked: boolean; speaks: boolean };
  /** Of the work about a channel that falls: whether this bot may hand work to other bots, and whether that work's
   * conversation can be read on this server. */
  down(bot: string): { teamwork: boolean; read: boolean };
}

/** Thrown to take back a run that only looks. */
class Rehearsal extends Error {}

interface Done {
  lines: string[];
  shown?: string[];
  confirm: boolean;
  kept: StoredOperation[];
  undo: StoredOperation[];
  before: MessengerTrigger | null;
  after: MessengerTrigger | null;
  mandate?: Mandate | null | undefined;
  /** The text that waits for an undo. */
  text?: { key: string; value: TriggerInput | TriggerPatch };
}

const NONE: Mandate = { classes: [], native: "refused", outside: "refuse" };

export function triggerFamily({ triggers, messengers, followed, mandates, transaction, personId, botName, language, changed, group, down }: TriggerFamilyDeps): OperationFamily {
  const texts = new Map<string, { at: number; value: TriggerInput | TriggerPatch }>();
  function wait(key: string, value: TriggerInput | TriggerPatch): void {
    const now = Date.now();
    for (const [old, { at }] of texts) if (now - at > KEPT_MS || texts.size >= KEPT_MAX) texts.delete(old);
    texts.set(key, { at: now, value });
  }
  function textOf(key: string): TriggerInput | TriggerPatch {
    const found = texts.get(key);
    if (!found || Date.now() - found.at > KEPT_MS) throw new StudioRefusal(409, "gone", "server.studio.refused.gone");
    return found.value;
  }

  /** Does one operation, inside a transaction, and nothing outside it. */
  function perform(viewer: StudioViewer, by: string, asked: TriggerOperation): Done {
    const say = (key: ServerLineKey, params?: Record<string, string | number>) => serverLine(language?.(viewer.person), key, params);
    const where = (one: MessengerTrigger) => ({ name: one.name, channel: messengers.channel(one.channel)?.name ?? "", bot: (viewer.visible.bot(one.bot) ? botName(one.bot) : null) ?? say("server.messengers.change.anotherBot") });
    /** Of one that changed hands there is none: what the former gave is not read any more. */
    const alone = (one: MessengerTrigger, given: Mandate | null | undefined): string => {
      const now = (given === undefined ? mandates.get(one.id) : given) ?? NONE;
      return `${say("server.messengers.trigger.alone", { what: mandateWords(now, say) })} ${say(now.outside === "wait" ? "server.messengers.trigger.waits" : "server.messengers.mandate.refused")}`;
    };
    /** The work of one of a group runs confined there (spec 2026-12-27-99, section 5), which is said before the yes. */
    function confined(one: MessengerTrigger, given: Mandate | null | undefined): string[] {
      if (one.kind === "down") {
        const { teamwork, read } = down(one.bot);
        return [...(teamwork ? [] : [say("server.messengers.trigger.noTeamwork", { bot: botName(one.bot) ?? "" })]), ...(read ? [] : [say("server.messengers.trigger.unread")])];
      }
      const now = (given === undefined ? mandates.get(one.id) : given) ?? NONE, groups = one.groups.map((id) => group(id, one.bot));
      const bare = groups.filter(({ marked }) => !marked).map(({ name }) => name ?? say("server.messengers.group.unnamed"));
      return [
        say("server.messengers.trigger.confined"),
        ...(bare.length ? [say("server.messengers.trigger.noConnections", { groups: bare.join(", ") })] : []),
        ...(now.classes.includes("send-pay") && groups.some(({ speaks }) => speaks) ? [say("server.messengers.trigger.mayShow")] : []),
        ...(now.native === "free" ? [say("server.messengers.trigger.noCommands")] : []),
      ];
    }
    /** Asked once the trigger is of who gives it. */
    function mayGive(trigger: string, given: Mandate | null | undefined): void {
      if (!given) return;
      try { mandates.check(trigger, given, { person: viewer.person, unattended: false }); }
      catch (error) {
        if ((error as { status?: unknown }).status !== 403) throw error;
        throw new StudioRefusal(403, "mandate", "server.messengers.trigger.mayNotGive");
      }
    }

    function made(link: string, input: TriggerInput): Done {
      const after = triggers.add(by, link, input);
      return {
        lines: [say("server.messengers.trigger.added", where(after))], confirm: false, before: null, after,
        kept: [{ op: "add_trigger", trigger: after.id, link, kind: after.kind }], undo: [{ op: "remove_trigger", trigger: after.id, revision: after.revision }],
      };
    }
    function patched(trigger: string, revision: number, to: TriggerPatch): Done {
      const before = triggers.byId(trigger), after = triggers.change(by, trigger, revision, to);
      if (!before || after.revision === before.revision) return { lines: [], confirm: false, kept: [], undo: [], before, after };
      const fields = FIELDS.filter((field) => !same(before[field], after[field])), key = randomUUID(), taken = after.responsible !== before.responsible;
      return {
        lines: [say("server.messengers.trigger.changed", { ...where(after), what: fields.map((field) => say(FIELD_LINES[field])).join(", ") }), ...(taken ? [say("server.messengers.trigger.yours", where(after))] : [])],
        confirm: before.enabled && matters(fields), before, after,
        kept: [{ op: "change_trigger", trigger, changed: fields }], undo: [{ op: "revert_trigger", trigger, revision: after.revision, kept: key }],
        text: { key, value: Object.fromEntries(fields.map((field) => [field, before[field]])) as TriggerPatch },
      };
    }

    switch (asked.op) {
      case "add_trigger": return made(asked.link, asked.trigger);
      case "restore_trigger": {
        // Who may not is told so before whether the text is still there.
        const channel = messengers.channels().find((one) => messengers.linksOf(one.id).some((link) => link.id === asked.link));
        triggers.mayWire(by, channel?.id ?? "", asked.link);
        return made(asked.link, textOf(asked.kept) as TriggerInput);
      }
      case "change_trigger": return patched(asked.trigger, asked.revision, asked.patch);
      case "revert_trigger": {
        // The same, by a change of nothing.
        triggers.change(by, asked.trigger, asked.revision, {});
        return patched(asked.trigger, asked.revision, textOf(asked.kept) as TriggerPatch);
      }
      case "turn_trigger": {
        const before = triggers.byId(asked.trigger), after = triggers.turn(by, asked.trigger, asked.revision, asked.on), given = asked.on ? asked.mandate : undefined;
        mayGive(asked.trigger, given);
        const turned = after.revision !== before?.revision;
        if (!turned && given === undefined) return { lines: [], confirm: false, kept: [], undo: [], before, after };
        return {
          lines: [...(turned ? [say(asked.on ? "server.messengers.trigger.on" : "server.messengers.trigger.off", where(after))] : [say("server.messengers.trigger.mandate", where(after))]), ...(after.responsible !== before?.responsible ? [say("server.messengers.trigger.yours", where(after))] : [])],
          shown: asked.on ? [alone(after, given), ...confined(after, given)] : [], confirm: asked.on, before, after, mandate: given,
          kept: [{ op: "turn_trigger", trigger: asked.trigger, on: asked.on }], undo: turned ? [{ op: "turn_trigger", trigger: asked.trigger, revision: after.revision, on: !asked.on }] : [],
        };
      }
      case "take_trigger": {
        const before = triggers.byId(asked.trigger), after = triggers.take(by, asked.trigger, asked.revision);
        if (after.revision === before?.revision) return { lines: [], confirm: false, kept: [], undo: [], before, after };
        mayGive(asked.trigger, asked.mandate);
        return {
          lines: [say("server.messengers.trigger.yours", where(after))], shown: [alone(after, asked.mandate ?? null), ...(after.enabled ? confined(after, asked.mandate ?? null) : [])], confirm: true, before, after, mandate: asked.mandate,
          kept: [{ op: "take_trigger", trigger: asked.trigger }], undo: [],
        };
      }
      case "remove_trigger": {
        const before = triggers.byId(asked.trigger);
        triggers.remove(by, asked.trigger, asked.revision);
        const { kind, name, instructions, groups, words, perPerson, perGroup, link } = before!, key = randomUUID();
        const text = { kind, name, instructions, ...(kind === "down" ? {} : { groups, perPerson, perGroup }), ...(kind === "word" ? { words } : {}) } as TriggerInput;
        return {
          lines: [say("server.messengers.trigger.removed", where(before!))], confirm: true, before, after: null,
          kept: [{ op: "remove_trigger", trigger: asked.trigger, link, kind }], undo: [{ op: "restore_trigger", link, kept: key }], text: { key, value: text },
        };
      }
    }
  }

  const outcomeOf = ({ lines, shown = [], confirm, kept, undo }: Done): FamilyOutcome => ({ lines, shown, confirm, gains: [], losses: [], hidden: false, undoable: undo.length > 0, undo, kept });
  const one = (asked: readonly { op: string }[]) => asked[0] as TriggerOperation;

  return {
    name: "triggers",
    operations: Object.fromEntries(OPERATIONS.map((op) => [op, { paths: ["screen"], input: operationSchema, alone: true, touches: ({ trigger }) => [`channel-trigger:${String(trigger)}`] }])),
    valueOf: (key) => triggers.byId(key.slice("channel-trigger:".length))?.revision ?? null,

    rehearse(viewer, asked) {
      let done: Done | undefined;
      try {
        transaction(() => {
          done = perform(viewer, personId(viewer.person), one(asked));
          throw new Rehearsal();
        });
      } catch (error) { if (!(error instanceof Rehearsal)) throw error; }
      return outcomeOf(done!);
    },

    run(viewer, asked, { expect, record }, _via, by) {
      const { text } = transaction(() => {
        const operation = one(asked), had = "trigger" in operation && typeof operation.trigger === "string" && mandates.get(operation.trigger) !== undefined;
        const done = perform(viewer, by, operation), outcome = outcomeOf(done);
        expect(outcome);
        record(outcome);
        // Nothing here waits, and what fails takes the change back: it stays as it was, never on with what nobody gave.
        if (done.kept.length) followed(by, done.before, done.after, had);
        if (done.after && done.mandate !== undefined) mandates.give(done.after.id, done.mandate ?? NONE, { person: viewer.person, unattended: false });
        return done;
      });
      if (text) wait(text.key, text.value);
      changed();
    },
  };
}

// The operations of the Studio on the channels that hand events of other systems, as one family of its executor
// (server/studio/apply.ts). Security invariants: a channel is configured here by a person at the screen and never by a
// bot; it asks exactly what the channel's own editor asks, by the same functions (channel-changes.ts); and the history
// keeps ids alone. Its secret is no operation: a new one is shown once, to who asked, by the route that makes it.
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";

import type { SlotFilling } from "../../shared/event-channel-edits.ts";
import { mandateSchema, type Mandate } from "../../shared/mandate.ts";
import type { ChannelViews } from "../host/event-channel-view.ts";
import { mandateWords } from "../messengers/mandate-words.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import { StudioRefusal, type FamilyOutcome, type OperationFamily } from "../studio/apply.ts";
import type { StoredOperation } from "../studio/changes.ts";
import type { StudioViewer } from "../studio/structure.ts";
import { ChannelAnswer, type ChannelChanges } from "./channel-changes.ts";
import type { Channel } from "./channels.ts";
import { checkDraft } from "./draft.ts";
import { needsCard } from "./requests.ts";
import { slotSteps } from "./slot-steps.ts";
import type { EventChannels } from "./store.ts";

const id = z.string().min(1).max(200);
/** The channel and the revision its author saw. */
const seen = { channel: id, revision: z.number().int().positive() };
const end = z.union([z.strictObject({ bot: id }), z.strictObject({ unit: id })]);
const filling = z.union([z.strictObject({ bots: z.array(id).min(1).max(50) }), z.strictObject({ unit: id })]).nullable();

const operationSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("link_event_channel"), ...seen, slot: id, to: end, mode: z.enum(["replace", "share"]) }),
  z.strictObject({ op: z.literal("unlink_event_channel"), ...seen, slot: id, from: end }),
  // `mandate` null: nothing alone. Left out: as it is, which is refused when whoever turns it on has said nothing.
  z.strictObject({ op: z.literal("turn_event_channel"), ...seen, to: z.enum(["on", "watching", "paused"]), mandate: mandateSchema.nullable().optional() }),
  // What gives a slot back, over what the change left there. `paused`: that change paused the channel.
  z.strictObject({ op: z.literal("fill_event_channel"), channel: id, slot: id, was: filling, to: filling, paused: z.literal(true).optional() }),
]);
type EventOperation = z.infer<typeof operationSchema>;
const OPERATIONS = operationSchema.options.map((option) => option.shape.op.value);

const NONE: Mandate = { classes: [], native: "refused", outside: "refuse" };
const TURNED = { on: "server.eventChannels.change.on", watching: "server.eventChannels.change.watching", paused: "server.eventChannels.change.paused" } as const satisfies Record<string, ServerLineKey>;
const KEY = "event-channel:";

export interface EventChannelFamilyDeps {
  channels: EventChannels;
  views: Pick<ChannelViews, "sees" | "mayChange" | "mayPut">;
  changes: ChannelChanges;
  mandates: {
    /** Of who answers for the channel now. */
    get(id: string): Mandate | undefined;
    /** Throws what `give` would. */
    check(id: string, mandate: Mandate, by: { person: string; unattended: boolean }): void;
    give(id: string, mandate: Mandate, by: { person: string; unattended: boolean }): void;
  };
  /** Null for one that is gone. */
  botName(id: string): string | null;
  unitName(id: string): string | null;
  language?(person: string): string | undefined;
  changed(): void;
}

type Plan = Pick<FamilyOutcome, "lines" | "confirm" | "phrases" | "notices"> & { shown?: string[]; kept: StoredOperation[]; undo: StoredOperation[]; /** Waits for nothing. */ write?(): void };

const refusal = (status: number, code: string, line: ServerLineKey) => new StudioRefusal(status, code, line);
const missing = () => refusal(404, "missing", "server.studio.refused.missing");
const denied = () => refusal(403, "denied", "server.org.failed.denied");
const stale = () => refusal(409, "stale", "server.eventChannels.refused.stale");
const mayNotGive = () => refusal(403, "mandate", "server.eventChannels.refused.mayNotGive");

/** What the channel's own functions refuse, as the Studio says it. */
function asked<T>(work: () => T): T {
  try { return work(); } catch (error) {
    if (error instanceof ChannelAnswer) {
      if (error.status === 409 && (error.body as { lacks?: unknown }).lacks) throw refusal(409, "lacks", "server.eventChannels.refused.lacks");
      throw refusal(400, "invalid", "server.studio.refused.invalid");
    }
    const status = (error as { status?: unknown } | null)?.status;
    throw error instanceof StudioRefusal ? error : status === 403 ? denied() : status === 409 ? stale() : error;
  }
}

export function eventChannelFamily({ channels, views, changes, mandates, botName, unitName, language, changed }: EventChannelFamilyDeps): OperationFamily {
  function plan(viewer: StudioViewer, operation: EventOperation): Plan {
    const { auth, person } = viewer, say = (key: ServerLineKey, params?: Record<string, string | number>) => serverLine(language?.(person), key, params);
    const found = channels.get(operation.channel);
    if (!found || !views.sees(auth, found)) throw missing();
    if (!views.mayChange(auth, found)) throw denied();
    if ("revision" in operation && operation.revision !== found.revision) throw stale();
    const channel: Channel = found, name = channel.flow.name, using = channel.state === "on" || channel.state === "watching";
    const endName = (to: { bot: string } | { unit: string }) => ("bot" in to ? botName(to.bot) : unitName(to.unit)) ?? say("server.messengers.change.anotherBot");
    const nothing: Plan = { lines: [], confirm: false, kept: [], undo: [] };

    /** Puts `to` in the slot. One left empty in a channel in use leaves nobody to wake, so it pauses, as when a bot is deleted. */
    function refill(slot: string, to: SlotFilling | null, lines: string[], kept: StoredOperation): Plan {
      const before = channel.slots[slot] ?? null, edits = [{ slot, to }];
      if (!views.mayPut(auth, edits, channel)) throw denied();
      const { after } = checkDraft(channel, edits);
      if (!after) throw refusal(400, "invalid", "server.studio.refused.invalid");
      const pauses = to === null && using, asks = pauses ? [] : needsCard(channel, { change: after });
      if (!pauses) asked(() => { changes.holds(channel, after, person); });
      const card = asks.length ? changes.card(channel, { change: after }, asks) : null;
      return {
        lines: [...lines, ...(pauses ? [say("server.eventChannels.change.pauses", { channel: name })] : [])], confirm: pauses || card !== null, ...(card ? { phrases: [...card.says, ...card.asks] } : {}), kept: [kept],
        undo: [{ op: "fill_event_channel", channel: channel.id, slot, was: to, to: before, ...(pauses ? { paused: true } : {}) }],
        write() {
          if (pauses) changes.turn(channel, "paused", person, true);
          changes.save(pauses ? channels.get(channel.id)! : channel, after, person);
        },
      };
    }

    switch (operation.op) {
      case "link_event_channel": {
        const { slot, to, mode } = operation, held = channel.slots[slot];
        if ("bot" in to ? !viewer.visible.bot(to.bot) || botName(to.bot) === null : false) throw missing();
        if (!views.mayPut(auth, [{ slot, to: "bot" in to ? { bots: [to.bot] } : to }], channel)) throw denied();
        if (("unit" in to && unitName(to.unit) === null) || !slotSteps(channel.flow).has(slot)) throw missing();
        // A group fills a slot alone.
        if (mode === "share" && held && ("unit" in to || !("bots" in held))) throw refusal(400, "share", "server.eventChannels.refused.share");
        const next: SlotFilling = "unit" in to ? to : { bots: mode === "share" && held && "bots" in held ? [...new Set([...held.bots, to.bot])] : [to.bot] };
        if (isDeepStrictEqual(next, held)) return nothing;
        return refill(slot, next, [say(mode === "replace" && held ? "server.eventChannels.change.replaced" : "server.eventChannels.change.linked", { bot: endName(to), channel: name })], { op: operation.op, channel: channel.id, slot, to, mode });
      }
      case "unlink_event_channel": {
        const { slot, from } = operation, held = channel.slots[slot];
        if (!held || !("bot" in from ? "bots" in held && held.bots.includes(from.bot) : isDeepStrictEqual(held, from))) throw missing();
        const left = "bot" in from && "bots" in held ? held.bots.filter((bot) => bot !== from.bot) : [];
        return refill(slot, left.length ? { bots: left } : null, [say("server.eventChannels.change.unlinked", { bot: endName(from), channel: name })], { op: operation.op, channel: channel.id, slot, from });
      }
      case "fill_event_channel": {
        const { slot, was, to, paused } = operation;
        if (!isDeepStrictEqual(channel.slots[slot] ?? null, was)) throw stale();
        if (to && ("bots" in to ? to.bots.some((bot) => botName(bot) === null) : unitName(to.unit) === null)) throw refusal(409, "gone", "server.studio.refused.gone");
        return { ...refill(slot, to, [say("server.eventChannels.change.slotBack", { channel: name })], { op: operation.op, channel: channel.id, slot }), ...(paused && !using ? { notices: [say("server.eventChannels.change.staysPaused", { channel: name })] } : {}) };
      }
      case "turn_event_channel": {
        const { to } = operation, said = to === "on" ? operation.mandate : undefined, theirs = channel.author === person;
        // A mandate that does not say whom it writes to outside keeps what the screen gave; `null` takes everything.
        const had = theirs && said ? mandates.get(channel.id)?.writeOutside : undefined, given = had && !said!.writeOutside ? { ...said!, writeOutside: had } : said;
        if (channel.state === to && given === undefined) return nothing;
        if (to === "paused" && channel.state === "draft") throw refusal(400, "draft", "server.eventChannels.refused.draft");
        if (to === "on" && given === undefined && (!theirs || !mandates.get(channel.id))) throw refusal(409, "mandate", "server.eventChannels.refused.mandate");
        const give = (): void => { mandates.give(channel.id, given ?? NONE, { person, unattended: false }); };
        if (given && theirs) {
          try { mandates.check(channel.id, given, { person, unattended: false }); }
          catch (error) { throw (error as { status?: unknown }).status === 403 ? mayNotGive() : error; }
        }
        const turning = to === "paused" || channel.state === to ? null : asked(() => changes.turning(channel, to, person)), asks = turning ? needsCard(channel, turning.asks) : [];
        const card = turning && asks.length ? changes.card(channel, turning.asks, asks, turning.without) : null;
        return {
          lines: [say(TURNED[to], { channel: name })], confirm: card !== null || given !== undefined, ...(card ? { phrases: [...card.says, ...card.asks] } : {}),
          shown: given === undefined ? [] : [`${say("server.messengers.trigger.alone", { what: mandateWords(given ?? NONE, say) })} ${say(given?.outside === "wait" ? "server.messengers.trigger.waits" : "server.messengers.mandate.refused")}`],
          kept: [{ op: operation.op, channel: channel.id, to }],
          undo: channel.state === to ? [] : [{ op: operation.op, channel: channel.id, revision: channel.revision, to: channel.state === "draft" ? "paused" : channel.state, ...(channel.state === "on" && !mandates.get(channel.id) ? { mandate: null } : {}) }],
          write() {
            if (given !== undefined && theirs) give();
            changes.turn(channel, to, person, true);
            if (given === undefined || theirs) return;
            // Only who answers for it gives what it may do, and turning it on is what makes them.
            try { give(); } catch (error) {
              changes.turn(channels.get(channel.id)!, "paused", person, true);
              throw (error as { status?: unknown }).status === 403 ? mayNotGive() : error;
            }
          },
        };
      }
    }
  }

  const outcomeOf = ({ write: _write, shown = [], ...rest }: Plan): FamilyOutcome => ({ ...rest, shown, gains: [], losses: [], hidden: false, undoable: rest.undo.length > 0 });
  const one = (operations: readonly { op: string }[]) => operations[0] as EventOperation;

  return {
    name: "event-channels",
    operations: Object.fromEntries(OPERATIONS.map((op) => [op, { paths: ["screen"], input: operationSchema, alone: true, touches: ({ channel, slot }) => [`${KEY}${String(channel)}${slot === undefined ? "#state" : `/${String(slot)}`}`] }])),
    valueOf(key) {
      const [, channel = "", slot] = /^event-channel:([\w-]+)(?:#state|\/(.*))$/s.exec(key) ?? [], found = channels.get(channel);
      return !found ? null : slot === undefined ? found.state : found.slots[slot] ?? null;
    },
    rehearse: (viewer, operations) => outcomeOf(plan(viewer, one(operations))),
    run(viewer, operations, { expect, record }) {
      const planned = plan(viewer, one(operations)), outcome = outcomeOf(planned);
      expect(outcome);
      // The channels are in a file of their own, so the history is written after them and not with them.
      if (planned.write) asked(planned.write);
      record(outcome);
      changed();
    },
  };
}

// The operations of the Studio on channels, as one family of its executor (server/studio/apply.ts).
// Security invariant: a channel is configured by a person at the screen and never by a bot (N3), so every operation has
// that one path. A bot or link the person does not see is answered like one that is not there.
import { z } from "zod";

import { DEFAULT_IDLE_HOURS, idleHoursSchema } from "../../shared/idle-hours.ts";
import { mandateSchema, type Mandate } from "../../shared/mandate.ts";
import { MESSENGER_PERMISSIONS, NO_STARTS, startRuleSchema, type LinkTarget, type MessengerPermission, type PersonalPolicy, type Place, type StartRule, type StartWay } from "../../shared/messengers.ts";
import { MessengerError, type MessengerChannel, type MessengerLink, type Messengers } from "../identity/messengers.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import type { FamilyOutcome, OperationFamily } from "../studio/apply.ts";
import type { StoredOperation } from "../studio/changes.ts";
import type { StudioViewer } from "../studio/structure.ts";
import type { MessengerDb } from "./db.ts";
import { mandateWords } from "./mandate-words.ts";
import { ruleOf, starts, widens } from "./start-rule.ts";
import { asSeen, refusalToOffer, type OfferedTemplate, saysHowToStop } from "./templates.ts";
import type { Registration } from "./registration.ts";

const id = z.string().min(1).max(128);
const name = z.string().max(400);
const place = z.discriminatedUnion("at", [z.strictObject({ at: z.literal("company") }), z.strictObject({ at: z.literal("unit"), id }), z.strictObject({ at: z.literal("bot"), id })]);
const target = z.union([z.strictObject({ bot: id }), z.strictObject({ own: z.literal(true) })]);
const grants = { permissions: z.array(z.enum(MESSENGER_PERMISSIONS)).max(MESSENGER_PERMISSIONS.length).optional(), strangers: z.boolean().optional(), mandate: mandateSchema.nullable().optional(), start: startRuleSchema.nullable().optional(), idleHours: idleHoursSchema.nullable().optional() };
const policy = z.union([z.enum(["allow", "forbid"]), z.strictObject({ only: z.array(z.string().max(64)).min(1).max(20) })]);
/** The channel and the revision its author saw. */
const seen = { channel: id, revision: z.number().int().positive() };

const operationSchema = z.discriminatedUnion("op", [
  // `bot` answers when no other does; a channel of a person's own starts with the bot it is under.
  z.strictObject({ op: z.literal("add_channel"), kind: id, name, place, bot: target.optional() }),
  // Turning a channel on or off, and its settings, go with its credential (server/routes/messengers.ts).
  z.strictObject({ op: z.literal("change_channel"), ...seen, name: name.optional(), place: place.optional(), default: id.optional() }),
  z.strictObject({ op: z.literal("remove_channel"), ...seen }),
  z.strictObject({ op: z.literal("link_bot"), ...seen, to: target, ...grants, default: z.literal(true).optional() }),
  z.strictObject({ op: z.literal("change_link"), ...seen, link: id, ...grants }),
  // `heir`: the link that becomes the default when the default goes.
  z.strictObject({ op: z.literal("unlink_bot"), ...seen, link: id, heir: id.optional() }),
  z.strictObject({ op: z.literal("set_channel_policy"), policy, was: policy }),
  // What bots start goes on: of a link that sent one text to many, and of all of them after a backup was put back.
  z.strictObject({ op: z.literal("resume_link_starts"), ...seen, link: id }),
  z.strictObject({ op: z.literal("release_starts") }),
  // One a call, never a list (channels that write to a phone without telling who has it: registration.ts).
  z.strictObject({ op: z.literal("add_contact"), channel: id, name: z.string().max(200), phone: z.string().max(40) }),
  // All that stay on. `mark` and `category`: what its author saw (templates.ts).
  z.strictObject({ op: z.literal("set_channel_templates"), ...seen, templates: z.array(z.strictObject({ name: z.string().min(1).max(512), language: z.string().min(1).max(32), mark: z.string().min(1).max(64), category: z.string().min(1).max(64), reminder: z.boolean() })).max(200) }),
]);
type ChannelOperation = z.infer<typeof operationSchema>;
type Asked<Op extends ChannelOperation["op"]> = Extract<ChannelOperation, { op: Op }>;
const OPERATIONS = operationSchema.options.map((option) => option.shape.op.value);

const MAY: Record<MessengerPermission, ServerLineKey> = {
  "reply-direct": "server.messengers.may.reply-direct", "start-user": "server.messengers.may.start-user", "write-contact": "server.messengers.may.write-contact",
  groups: "server.messengers.may.groups", media: "server.messengers.may.media", "manage-group": "server.messengers.may.manage-group",
};
const STARTS_BY: Record<Exclude<StartWay, "order">, ServerLineKey> = { automation: "server.messengers.start.automation", own: "server.messengers.start.own" };

export interface MessengerFamilyDeps {
  messengers: Messengers;
  /** Who is registered by phone, where a channel takes it. */
  phones: Pick<Registration, "reach" | "known" | "add">;
  /** Whether the service of this kind would have to call this server, and could not. */
  unreachable(kind: string): boolean;
  /** How many conversations of the channel each bot has. */
  held(channel: string): ReadonlyMap<string, number>;
  /** Closes the connection of a channel turned off or gone; the credential of one gone goes too. `stays`: its device, or with
   * `address` this server's address at the service, may still
   * be in the account. */
  disconnect(channel: string): Promise<{ stays: boolean; address?: true }>;
  /** What holds what bots start, and what lets it go on, which writes down who did. */
  starting: { held(link: string): "same-text" | null; heldAfterRestore(): boolean; letLink(by: string, link: MessengerLink): void; letAll(by: string): void };
  /** On the database of the messengers' registry. */
  transaction<T>(work: () => T): T;
  /** The service's list of a channel's templates as last read; null when it was not. */
  offered(channel: string): readonly OfferedTemplate[] | null;
  /** The id of who has this key. */
  personId(person: string): string;
  names: { bot(id: string): string | null; unit(id: string): string | null };
  language?(person: string): string | undefined;
  changed(): void;
}

/** What `MessengerFamilyDeps.held` reads. */
export const heldBy = ({ db }: Pick<MessengerDb, "db">) => (channel: string): ReadonlyMap<string, number> =>
  new Map(db.prepare("SELECT owner, count(*) AS held FROM conversations WHERE channel = ? AND owner IS NOT NULL GROUP BY owner").all(channel).map((row) => [String(row.owner), Number(row.held)]));

/** Thrown to take back a run that only looks. */
class Rehearsal extends Error {}

type Done = Pick<FamilyOutcome, "lines" | "confirm"> & {
  shown?: string[];
  kept: StoredOperation[];
  /** Empty when nothing takes it back. */
  undo: StoredOperation[];
  /** The channels whose connection has to close. */
  closed?: string[];
  /** What is left to the person when the service may still have one of them. */
  stays?: { device: string; address: string };
  /** Outside that database, once all else is kept. */
  afterwards?(): void;
};

const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);

export function messengerFamily({ messengers, phones, unreachable, held, disconnect, starting, transaction, offered, personId, names, language, changed }: MessengerFamilyDeps): OperationFamily {
  /** Does one operation, inside a transaction. */
  function perform(viewer: StudioViewer, by: string, asked: ChannelOperation): Done {
    const say = (key: ServerLineKey, params?: Record<string, string | number>) => serverLine(language?.(viewer.person), key, params);
    const seesTarget = (to: LinkTarget) => !("bot" in to) || viewer.visible.bot(to.bot);
    const botNamed = (to: LinkTarget | undefined): string => {
      if (to && !("bot" in to)) return say("server.messengers.change.ownBot");
      return (to && seesTarget(to) ? names.bot(to.bot) : null) ?? say("server.messengers.change.anotherBot");
    };
    const placeNamed = (at: Place): string => (at.at === "company" ? say("server.messengers.change.company") : at.at === "bot" ? botNamed({ bot: at.id }) : names.unit(at.id) ?? "");
    const mayWords = (permissions: readonly MessengerPermission[]) => permissions.map((one) => say(MAY[one])).join(", ");

    // Nobody answers a contact's turn, so what the mandate leaves out is refused whatever it says of waiting (host/mandate.ts).
    const mandateLine = (mandate: Mandate): string => `${say("server.messengers.mandate.may", { what: mandateWords(mandate, say) })} ${say("server.messengers.mandate.refused")}`;

    const startWords = ({ ways, orders, perDay }: StartRule, where: { bot: string; channel: string }): string => {
      const how = ways.map((way) => say(way !== "order" ? STARTS_BY[way] : orders === "users" ? "server.messengers.start.users" : "server.messengers.start.keepers"));
      return how.length ? say("server.messengers.change.starts", { ...where, how: how.join("; "), count: perDay }) : say("server.messengers.change.startsNone", where);
    };

    const channelAt = (channel: string): MessengerChannel => {
      const found = messengers.channel(channel);
      if (!found || !messengers.maySee(by, channel)) throw new MessengerError("missing");
      return found;
    };
    const linkAt = (channel: string, link: string): MessengerLink => {
      const found = messengers.linksOf(channel).find((one) => one.id === link);
      if (!found || !seesTarget(found.to)) throw new MessengerError("missing");
      return found;
    };
    const revisionOf = (channel: string) => messengers.channel(channel)!.revision;

    /** What a link gives now that it did not before, in words, and whether that waits for a yes. */
    function widened(before: Pick<MessengerLink, "permissions" | "strangers" | "mandate" | "start" | "idleHours"> | null, after: MessengerLink, channel: MessengerChannel): Pick<Done, "lines" | "confirm"> & { shown: string[] } {
      const had = before?.permissions ?? ["reply-direct"], bot = botNamed(after.to), where = { bot, channel: channel.name };
      const more = after.permissions.filter((one) => !had.includes(one)), less = had.filter((one) => !after.permissions.includes(one));
      const opens = after.strangers && !before?.strangers, closes = Boolean(before?.strangers) && !after.strangers;
      const ruled = before ? ruleOf(before) : NO_STARTS, rule = ruleOf(after);
      // Security: the number is of every bot of the channel, so the risk to it is read before it grows.
      const riskier = widens(ruled, rule) || (rule.ways.length > 0 && more.some((one) => starts([one])));
      const governs = after.strangers && (opens || !same(after.mandate, before?.mandate));
      return {
        lines: [
          ...(more.length ? [say("server.messengers.change.more", { ...where, what: mayWords(more) })] : []), ...(less.length ? [say("server.messengers.change.less", { ...where, what: mayWords(less) })] : []),
          ...(opens ? [say("server.messengers.change.opens", where)] : closes ? [say("server.messengers.change.closes", where)] : governs ? [say("server.messengers.change.mandate", where)] : []),
          ...(starts(after.permissions) && !same(rule, ruled) ? [startWords(rule, where)] : []),
          ...(after.idleHours === (before?.idleHours ?? null) ? [] : [after.idleHours === "never" ? say("server.messengers.change.idleNever", where) : say("server.messengers.change.idle", { ...where, hours: after.idleHours ?? DEFAULT_IDLE_HOURS })]),
        ],
        shown: [...(governs && after.mandate ? [mandateLine(after.mandate)] : []), ...(riskier ? [say("server.messengers.start.risk")] : [])],
        confirm: more.length > 0 || governs || riskier,
      };
    }

    const run: { [Op in ChannelOperation["op"]]: (one: Asked<Op>) => Done } = {
      add_channel({ kind, name: called, place: at, bot }) {
        const first = at.at === "bot" ? { bot: at.id } : bot;
        if (first && !seesTarget(first)) throw new MessengerError("target");
        const made = messengers.add(by, { kind, name: called, place: at, ...(bot ? { default: bot } : {}) });
        // After the rights are checked; the transaction takes the channel back.
        if (unreachable(kind)) throw new MessengerError("address");
        return {
          lines: [say("server.messengers.change.added", { channel: made.name, place: placeNamed(at), bot: botNamed(first) })], confirm: false,
          kept: [{ op: "add_channel", channel: made.id, kind, name: made.name, place: at }], undo: [{ op: "remove_channel", channel: made.id, revision: made.revision }],
        };
      },

      change_channel({ channel, revision, name: called, place: at, default: next }) {
        const before = channelAt(channel), first = messengers.linksOf(channel).find((link) => link.default);
        if (next !== undefined) linkAt(channel, next);
        if (at?.at === "bot" && !seesTarget({ bot: at.id })) throw new MessengerError("place");
        const after = messengers.change(by, channel, revision, { ...(called === undefined ? {} : { name: called }), ...(at ? { place: at } : {}), ...(next === undefined ? {} : { default: next }) });
        if (after.revision === before.revision) return { lines: [], confirm: false, kept: [], undo: [] };
        const renamed = after.name !== before.name, moved = !same(after.place, before.place), other = next !== undefined && next !== first?.id;
        // Without a default before, the change itself cannot be taken back whole.
        const back = other && !first ? [] : [{ op: "change_channel", channel, revision: after.revision, ...(renamed ? { name: before.name } : {}), ...(moved ? { place: before.place } : {}), ...(other ? { default: first!.id } : {}) }];
        return {
          lines: [
            ...(renamed ? [say("server.messengers.change.renamed", { channel: before.name, name: after.name })] : []), ...(moved ? [say("server.messengers.change.moved", { channel: after.name, place: placeNamed(after.place) })] : []),
            ...(other ? [say("server.messengers.change.default", { channel: after.name, bot: botNamed(linkAt(channel, next).to) })] : []),
          ],
          confirm: false, undo: back,
          kept: [{ op: "change_channel", channel, ...(renamed ? { name: after.name } : {}), ...(moved ? { place: after.place } : {}), ...(other ? { default: next } : {}) }],
        };
      },

      remove_channel({ channel, revision }) {
        const before = channelAt(channel);
        messengers.remove(by, channel, revision);
        return { lines: [say("server.messengers.change.removed", { channel: before.name })], confirm: true, kept: [{ op: "remove_channel", channel, name: before.name }], undo: [], closed: [channel], stays: { device: say("server.messengers.change.deviceStays", { channel: before.name }), address: say("server.messengers.change.addressStays", { channel: before.name }) } };
      },

      link_bot({ channel, revision, to, permissions, strangers, mandate, start, idleHours, default: first }) {
        const at = channelAt(channel), had = messengers.linksOf(channel);
        if (!seesTarget(to)) throw new MessengerError("target");
        const { id: link } = messengers.link(by, channel, revision, to);
        if (permissions || strangers !== undefined || mandate !== undefined || start || idleHours !== undefined) messengers.changeLink(by, channel, revisionOf(channel), link, { permissions, strangers, mandate, start, idleHours });
        if (first) messengers.change(by, channel, revisionOf(channel), { default: link });
        const made = linkAt(channel, link), wide = widened(null, made, at), former = had.find((one) => one.default);
        const now = revisionOf(channel);
        return {
          ...wide, lines: [say("server.messengers.change.linked", { bot: botNamed(to), channel: at.name }), ...wide.lines, ...(first ? [say("server.messengers.change.default", { channel: at.name, bot: botNamed(to) })] : [])],
          kept: [{ op: "link_bot", channel, link, to, permissions: made.permissions, strangers: made.strangers, ...(made.mandate ? { mandate: made.mandate } : {}), ...(made.start ? { start: made.start } : {}), ...(made.idleHours === null ? {} : { idleHours: made.idleHours }) }],
          // The only link of a channel is its default, and a default goes only with an heir.
          undo: made.default && !former ? [] : [{ op: "unlink_bot", channel, revision: now, link, ...(made.default ? { heir: former!.id } : {}) }],
        };
      },

      change_link({ channel, revision, link, permissions, strangers, mandate, start, idleHours }) {
        const at = channelAt(channel), before = linkAt(channel, link);
        const after = messengers.changeLink(by, channel, revision, link, { permissions, strangers, mandate, start, idleHours });
        const now = revisionOf(channel);
        if (now === at.revision) return { lines: [], confirm: false, kept: [], undo: [] };
        const given = (one: MessengerLink) => ({ permissions: one.permissions, strangers: one.strangers, mandate: one.mandate, start: one.start, idleHours: one.idleHours });
        return { ...widened(before, after, at), kept: [{ op: "change_link", channel, link, ...given(after) }], undo: [{ op: "change_link", channel, revision: now, link, ...given(before) }] };
      },

      unlink_bot({ channel, revision, link, heir }) {
        const at = channelAt(channel), before = linkAt(channel, link), next = heir === undefined ? undefined : linkAt(channel, heir), links = messengers.linksOf(channel);
        messengers.unlink(by, channel, revision, link, heir);
        const direct = new Set(links.flatMap(({ to }) => ("bot" in to ? [to.bot] : []))), to = before.to;
        // What no link names is of someone's own bot.
        const count = [...held(channel)].reduce((sum, [bot, many]) => sum + (("bot" in to ? bot === to.bot : !direct.has(bot)) ? many : 0), 0);
        return {
          lines: [
            say("server.messengers.change.unlinked", { bot: botNamed(to), channel: at.name }), ...(before.default && next ? [say("server.messengers.change.default", { channel: at.name, bot: botNamed(next.to) })] : []),
            ...(count ? [say(count === 1 ? "server.messengers.change.conversations.one" : "server.messengers.change.conversations", { count })] : []),
          ],
          confirm: count > 0, kept: [{ op: "unlink_bot", channel, link, to }],
          undo: [{ op: "link_bot", channel, revision: revisionOf(channel), to, permissions: before.permissions, strangers: before.strangers, ...(before.mandate ? { mandate: before.mandate } : {}), ...(before.start ? { start: before.start } : {}), ...(before.idleHours === null ? {} : { idleHours: before.idleHours }), ...(before.default ? { default: true } : {}) }],
        };
      },

      set_channel_policy({ policy: next, was }) {
        const before: PersonalPolicy = messengers.policy();
        // Whether they may comes first; what this wrote goes back with the transaction.
        const closed = messengers.setPolicy(by, next);
        if (!same(before, was)) throw new MessengerError("stale");
        if (same(before, next)) return { lines: [], confirm: false, kept: [], undo: [] };
        const line = typeof next === "string" ? say(next === "allow" ? "server.messengers.change.policyAllow" : "server.messengers.change.policyForbid") : say("server.messengers.change.policyOnly", { kinds: next.only.join(", ") });
        return {
          // Security: whose they are, and that one exists, is each owner's to know; here only how many.
          lines: [line, ...(closed.length ? [say(closed.length === 1 ? "server.messengers.change.policyCloses.one" : "server.messengers.change.policyCloses", { count: closed.length })] : [])], confirm: closed.length > 0,
          kept: [{ op: "set_channel_policy", policy: next }], undo: [{ op: "set_channel_policy", policy: before, was: next }], closed,
        };
      },

      resume_link_starts({ channel, revision, link }) {
        const at = channelAt(channel), found = linkAt(channel, link);
        if (!messengers.mayManage(by, channel)) throw new MessengerError("denied");
        if (at.revision !== revision) throw new MessengerError("stale");
        if (starting.held(link) === null) return { lines: [], confirm: false, kept: [], undo: [] };
        return {
          lines: [say("server.messengers.change.startsResumed", { bot: botNamed(found.to), channel: at.name })], shown: [say("server.messengers.start.risk")], confirm: true,
          kept: [{ op: "resume_link_starts", channel, link }], undo: [], afterwards: () => starting.letLink(by, found),
        };
      },

      set_channel_templates({ channel, revision, templates }) {
        const at = channelAt(channel), had = messengers.templatesOf(channel);
        if (!messengers.mayManage(by, channel)) throw new MessengerError("denied");
        const key = (one: { name: string; language: string }) => `${one.language}/${one.name}`;
        if (new Set(templates.map(key)).size !== templates.length || templates.filter(({ reminder }) => reminder).length > 1) throw new MessengerError("template");
        // What stays as it was turns nothing on, so it needs no list: a channel that is out can still be given less.
        const added = templates.filter((one) => !had.some((was) => same(was, { name: one.name, language: one.language, mark: one.mark, category: one.category, reminder: one.reminder })));
        const list = added.length ? offered(channel) ?? (() => { throw new MessengerError("stale"); })() : [];
        for (const one of added) {
          const listed = list.find((other) => key(other) === key(one));
          if (!listed || !asSeen(one, listed) || refusalToOffer(listed, one) !== null) throw new MessengerError("template");
        }
        messengers.setTemplates(by, channel, revision, templates);
        const now = revisionOf(channel);
        if (now === at.revision) return { lines: [], confirm: false, kept: [], undo: [] };
        const on = added.filter((one) => !had.some((was) => key(was) === key(one) && was.mark === one.mark && was.category === one.category));
        const off = had.filter((was) => !templates.some((one) => key(one) === key(was)));
        const reminder = templates.find((one) => one.reminder), before = had.find((one) => one.reminder);
        const moved = (reminder && key(reminder)) !== (before && key(before));
        return {
          // Each one that changes, by name, and what that lets the bots do: without saying how to stop, a text never starts a conversation.
          lines: [
            ...on.map((one) => say(saysHowToStop(list.find((other) => key(other) === key(one))!.text) ? "server.messengers.change.templateOn" : "server.messengers.change.templateOnKnown", { channel: at.name, name: one.name })),
            ...off.map(({ name }) => say("server.messengers.change.templateOff", { channel: at.name, name })),
            ...(!moved ? [] : [reminder ? say("server.messengers.change.reminder", { channel: at.name, name: reminder.name }) : say("server.messengers.change.reminderNone", { channel: at.name })]),
          ],
          // Turning one on lets bots write with it.
          confirm: added.length > 0, kept: [{ op: "set_channel_templates", channel, templates }], undo: [{ op: "set_channel_templates", channel, revision: now, templates: had }],
        };
      },

      add_contact({ channel, name, phone }) {
        const at = channelAt(channel);
        if (!messengers.mayManage(by, channel)) throw new MessengerError("denied");
        const who = name.trim(), number = `+${phone.replace(/[\s().-]/g, "").replace(/^\+/, "")}`;
        if (!phone.trim().startsWith("+") || !/^\+[1-9]\d{6,14}$/.test(number)) throw new MessengerError("phone");
        if (!who || who.length > 80) throw new MessengerError("contactName");
        const reach = phones.reach(channel);
        if (reach !== "ok") throw new MessengerError(reach === "off" ? "off" : "byPhone");
        if (phones.known(channel, number)) return { lines: [say("server.messengers.change.contactKnown", { channel: at.name })], confirm: false, kept: [], undo: [] };
        // Privacy: what is kept of the change holds neither the name nor the phone, and nothing is written while it is only seen.
        return { lines: [say("server.messengers.change.contactAdded", { name: who, channel: at.name })], confirm: true, kept: [{ op: "add_contact", channel }], undo: [], afterwards: () => phones.add(by, channel, who, number) };
      },

      release_starts() {
        if (!messengers.administers(by)) throw new MessengerError("denied");
        if (!starting.heldAfterRestore()) return { lines: [], confirm: false, kept: [], undo: [] };
        return { lines: [say("server.messengers.change.startsReleased")], shown: [say("server.messengers.start.afterRestore")], confirm: true, kept: [{ op: "release_starts" }], undo: [], afterwards: () => starting.letAll(by) };
      },
    };
    return (run[asked.op] as (one: ChannelOperation) => Done)(asked);
  }

  const outcomeOf = ({ lines, shown = [], confirm, kept, undo }: Done): FamilyOutcome => ({ lines, shown, confirm, gains: [], losses: [], hidden: false, undoable: undo.length > 0, undo, kept });
  const one = (asked: readonly { op: string }[]) => asked[0] as ChannelOperation;

  return {
    name: "channels",
    operations: Object.fromEntries(OPERATIONS.map((op) => [op, { paths: ["screen"], input: operationSchema, alone: true, touches: ({ channel }) => [channel === undefined ? op : `channel:${String(channel)}`] }])),
    valueOf: (key) => (key === "set_channel_policy" ? messengers.policy() : key.startsWith("channel:") ? messengers.channel(key.slice("channel:".length))?.revision ?? null : null),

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

    async run(viewer, asked, { expect, record }, _via, by) {
      const { closed = [], stays, afterwards } = transaction(() => {
        const done = perform(viewer, by, one(asked));
        const outcome = outcomeOf(done);
        expect(outcome);
        record(outcome);
        return done;
      });
      afterwards?.();
      changed();
      const ends = await Promise.all(closed.map((channel) => disconnect(channel)));
      const left = ends.find((end) => end.stays);
      return stays && left ? { notice: left.address ? stays.address : stays.device } : undefined;
    },
  };
}

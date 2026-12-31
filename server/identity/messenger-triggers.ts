// The only module that opens `messenger_triggers` and `messenger_trigger_groups` (2026-12-27-99, ADR 0021): what wakes a
// bot from a channel of ADR 0035 with nobody calling it, who answers for each, and whether it could fire now.
// Security invariants: a trigger is made, changed and turned on by a person who manages its channel and edits its bot,
// judged at each call; whoever changes what it does answers for it from then on; and no word, instruction, name of a
// trigger or of a group goes to the audit.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import { triggerInputSchema, type TriggerInput, type TriggerKind, type TriggerPatch, type TriggerStanding, type TriggerWait } from "../../shared/messenger-triggers.ts";
import type { AutomationPause } from "../../shared/routines.ts";
import { appendAudit, type AuditEntry } from "./audit.ts";
import { withTransaction } from "./db.ts";
import type { MessengerGroups } from "./messenger-groups.ts";
import { channelNamed, MessengerError, type MessengerChannel, type MessengerRefusal, type Messengers } from "./messengers.ts";

/** What this module learns from the server. */
export interface TriggerFacts {
  /** Whether this person may edit the bot. */
  edits(person: string, bot: string): boolean;
  /** Whether what a group said leaves in time every conversation a trigger took it to. While it does not, nothing said in
   * a group wakes a bot. */
  expires(): boolean;
  /** Whether this bot's engine runs a turn with nothing of its own, as the work of a trigger of a group must. */
  confines(bot: string): boolean;
}

export interface MessengerTrigger {
  id: string;
  link: string;
  channel: string;
  bot: string;
  kind: TriggerKind;
  name: string;
  /** The channels' own ids. None for a channel that falls, and for one whose groups were all deleted. */
  groups: string[];
  words: string[];
  /** Null for a channel that falls, which has no brake. */
  perPerson: number | null;
  perGroup: number | null;
  instructions: string;
  /** The id of who answers for it. */
  responsible: string;
  enabled: boolean;
  pausedReason: AutomationPause | null;
  revision: number;
  createdAt: number;
  updatedAt: number;
}

const refuse = (code: MessengerRefusal): never => { throw new MessengerError(code); };
const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);
/** What it does, and so whose it is; its name and its brakes are not. */
const DOES = ["words", "groups", "instructions"] as const, SAYS = ["name", "perPerson", "perGroup"] as const;
const SELECT = "SELECT t.*, l.channel, l.bot_id FROM messenger_triggers t JOIN messenger_links l ON l.id = t.link_id";

type Row = Record<string, unknown>;
type At = { channel: MessengerChannel; bot: string };

export function createMessengerTriggers(db: DatabaseSync, messengers: Messengers, groups: MessengerGroups, now: () => number = Date.now) {
  let facts: TriggerFacts | null = null;

  const triggerOf = (row: Row): MessengerTrigger => ({
    id: String(row.id), link: String(row.link_id), channel: String(row.channel), bot: String(row.bot_id), kind: row.kind as TriggerKind, name: String(row.name),
    groups: db.prepare("SELECT g.conversation FROM messenger_trigger_groups t JOIN messenger_groups g ON g.id = t.group_id WHERE t.trigger_id = ? ORDER BY t.rowid").all(row.id as string).map((one) => String(one.conversation)),
    words: row.words === null ? [] : JSON.parse(String(row.words)) as string[], perPerson: row.per_person as number | null, perGroup: row.per_group as number | null,
    instructions: String(row.instructions), responsible: String(row.created_by), enabled: row.enabled === 1, pausedReason: row.paused_reason as AutomationPause | null,
    revision: Number(row.revision), createdAt: Number(row.created_at), updatedAt: Number(row.updated_at),
  });
  const byId = (id: string): MessengerTrigger | null => {
    const row = db.prepare(`${SELECT} WHERE t.id = ?`).get(id);
    return row ? triggerOf(row) : null;
  };
  const list = (where: string, value: string) => db.prepare(`${SELECT} WHERE ${where} ORDER BY t.created_at, t.rowid`).all(value).map(triggerOf);

  /** The channel, for who may manage it: whoever does not see it is told there is none. */
  function managed(by: string, id: string): MessengerChannel {
    const at = messengers.channel(id);
    if (!at || !messengers.maySee(by, id)) return refuse("missing");
    return messengers.mayManage(by, id) ? at : refuse("denied");
  }
  function wired(by: string, id: string, bot: string): At {
    const channel = managed(by, id);
    return facts?.edits(by, bot) ? { channel, bot } : refuse("denied");
  }

  const hears = (kind: TriggerKind) => kind !== "down";
  const takesGroups = ({ channel, bot }: At) => messengers.linkFor(channel.id, bot)?.permissions.includes("groups") ?? false;
  /** Whether the bot reads all that this group says. */
  const reads = (group: string, bot: string) => {
    const found = groups.group(group);
    return found?.state === "active" && found.bots.includes(bot) ? (found.mode === "follows" || found.mode === "acts" ? "all" : "called") : null;
  };
  /** Only the groups that were not in it yet are asked about: one that stopped serving stays until someone takes it out. */
  function checkGroups(at: At, wanted: readonly string[], had: readonly string[] = []): void {
    if (!takesGroups(at)) refuse("groups");
    for (const group of wanted.filter((one) => !had.includes(one))) {
      if (groups.group(group)?.channel !== at.channel.id) refuse("group");
      if (reads(group, at.bot) !== "all") refuse("follows");
    }
  }

  type Event = Extract<AuditEntry["event"], `agents.messenger-trigger-${string}`>;
  const record = (actor: string, event: Event, at: MessengerChannel, details: AuditEntry["details"]) =>
    appendAudit(db, { actor, event, details: { ...channelNamed(at), ...details } }, now());
  const named = ({ id, kind, bot }: Pick<MessengerTrigger, "id" | "kind" | "bot">) => ({ trigger: id, kind, bot: messengers.nameOfBot(bot) ?? bot, botId: bot });

  function putGroups(id: string, wanted: readonly string[]): void {
    db.prepare("DELETE FROM messenger_trigger_groups WHERE trigger_id = ?").run(id);
    for (const group of wanted) db.prepare("INSERT INTO messenger_trigger_groups (trigger_id, group_id) SELECT ?, id FROM messenger_groups WHERE conversation = ?").run(id, group);
  }
  function put(next: MessengerTrigger): MessengerTrigger {
    db.prepare("UPDATE messenger_triggers SET name = ?, words = ?, per_person = ?, per_group = ?, instructions = ?, created_by = ?, enabled = ?, paused_reason = ?, revision = revision + 1, updated_at = ? WHERE id = ?")
      .run(next.name, next.kind === "word" ? JSON.stringify(next.words) : null, next.perPerson, next.perGroup, next.instructions, next.responsible, next.enabled ? 1 : 0, next.pausedReason, now(), next.id);
    putGroups(next.id, next.groups);
    return byId(next.id)!;
  }

  /** Runs a change over the revision its author saw. `stops`: it takes work away, so managing the channel is enough. */
  const changing = <T>(by: string, id: string, revision: number, stops: boolean, change: (was: MessengerTrigger, at: At) => T): T => withTransaction(db, () => {
    const was = byId(id);
    if (!was) return refuse("missing");
    const at = stops ? { channel: managed(by, was.channel), bot: was.bot } : wired(by, was.channel, was.bot);
    if (was.revision !== revision) refuse("stale");
    return change(was, at);
  });

  /** By the server alone, whose record of it is the automations' own. */
  const settled = (id: string, to: (was: MessengerTrigger) => Partial<MessengerTrigger> | null): void => withTransaction(db, () => {
    const was = byId(id), next = was && to(was);
    if (next) put({ ...was, ...next });
  });

  /** Whether it could fire now, read from everything it depends on, with nothing written. */
  function confines(bot: string): boolean {
    try { return facts?.confines(bot) === true; } catch { return false; }
  }

  function standingOf(id: string): TriggerStanding | null {
    const found = byId(id), channel = found && messengers.channel(found.channel);
    if (!found || !channel) return null;
    if (found.pausedReason !== null) return { is: "paused", why: found.pausedReason };
    if (!found.enabled) return { is: "off" };
    const waits = (why: TriggerWait): TriggerStanding => ({ is: "waiting", why });
    if (!channel.on) return waits("channel");
    if (!messengers.linkFor(channel.id, found.bot)) return waits("permission");
    if (!hears(found.kind)) return { is: "on" };
    if (!facts?.expires()) return waits("expiry");
    if (!takesGroups({ channel, bot: found.bot })) return waits("permission");
    // Security: what cannot be told does not confine.
    if (hears(found.kind) && !confines(found.bot)) return waits("engine");
    const read = found.groups.map((group) => reads(group, found.bot));
    return read.includes("all") ? { is: "on" } : waits(read.includes("called") ? "mode" : "group");
  }

  return {
    /** Once, by the server: until then nobody may make one, and none is on. */
    judgeWith(next: TriggerFacts): void { facts = next; },

    byId,
    /** Throws what `add` would of whoever may not make one there. */
    mayWire(by: string, channel: string, link: string): void {
      managed(by, channel);
      const at = messengers.linksOf(channel).find((one) => one.id === link);
      if (at && "bot" in at.to) wired(by, channel, at.to.bot); else refuse("missing");
    },
    of: (link: string): MessengerTrigger[] => list("t.link_id = ?", link),
    forChannel: (channel: string): MessengerTrigger[] => list("l.channel = ?", channel),
    forGroup: (group: string): MessengerTrigger[] => list("t.id IN (SELECT o.trigger_id FROM messenger_trigger_groups o JOIN messenger_groups g ON g.id = o.group_id WHERE g.conversation = ?)", group),

    standingOf,
    /** The same, for what happens in one place: its group, or its channel for one that waits for it to fall. */
    firesAt(id: string, place: string): boolean {
      const found = byId(id);
      if (!found || standingOf(id)?.is !== "on") return false;
      return hears(found.kind) ? found.groups.includes(place) && reads(place, found.bot) === "all" : place === found.channel;
    },

    /** Born off: turning it on comes with what it may do alone. */
    add(by: string, linkId: string, input: TriggerInput): MessengerTrigger {
      return withTransaction(db, () => {
        const channel = messengers.channels().find((one) => messengers.linksOf(one.id).some((link) => link.id === linkId)) ?? refuse("missing"), link = messengers.linksOf(channel.id).find((one) => one.id === linkId)!;
        managed(by, channel.id);
        if (!("bot" in link.to)) return refuse("target");
        const at = wired(by, channel.id, link.to.bot), read = triggerInputSchema.safeParse(input);
        if (!read.success) return refuse("trigger");
        const { data } = read, heard = data.kind === "down" ? null : data, id = randomUUID(), at_ = now();
        if (heard) checkGroups(at, heard.groups);
        db.prepare("INSERT INTO messenger_triggers (id, link_id, kind, name, words, per_person, per_group, instructions, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
          .run(id, linkId, data.kind, data.name, data.kind === "word" ? JSON.stringify(data.words) : null, heard?.perPerson ?? null, heard?.perGroup ?? null, data.instructions, by, at_, at_);
        putGroups(id, heard?.groups ?? []);
        const made = byId(id)!;
        record(by, "agents.messenger-trigger-added", channel, { ...named(made) });
        return made;
      });
    },

    /** Whoever changes what it does answers for it from then on, as with every automation. */
    change(by: string, id: string, revision: number, patch: TriggerPatch): MessengerTrigger {
      return changing(by, id, revision, false, (was, at) => {
        const { kind, name, instructions, words, perPerson, perGroup } = was;
        if (Object.hasOwn(patch, "kind")) refuse("trigger");
        const read = triggerInputSchema.safeParse({ kind, name, instructions, ...(kind === "down" ? {} : { groups: was.groups, perPerson, perGroup }), ...(kind === "word" ? { words } : {}), ...patch });
        if (!read.success) return refuse("trigger");
        const next: MessengerTrigger = { ...was, ...read.data }, changed: string[] = [...SAYS, ...DOES].filter((key) => !same(next[key], was[key]));
        if (!changed.length) return was;
        if (changed.includes("groups")) checkGroups(at, next.groups, was.groups);
        if (by !== was.responsible && DOES.some((key) => changed.includes(key))) {
          Object.assign(next, { responsible: by, pausedReason: null });
          changed.push("responsible");
        }
        record(by, "agents.messenger-trigger-changed", at.channel, { ...named(was), changed: changed.join(", ") });
        return put(next);
      });
    },

    /** One paused for who answers for it is turned on by someone who then does. */
    turn(by: string, id: string, revision: number, on: boolean): MessengerTrigger {
      return changing(by, id, revision, !on, (was, at) => {
        if (was.enabled === on && was.pausedReason === null) return was;
        if (on && hears(was.kind) && !facts?.expires()) refuse("expiry");
        const responsible = on && was.pausedReason !== null ? by : was.responsible;
        const changed = [on ? "on" : "off", ...(responsible === was.responsible ? [] : ["responsible"])];
        record(by, "agents.messenger-trigger-changed", at.channel, { ...named(was), changed: changed.join(", ") });
        return put({ ...was, enabled: on, pausedReason: null, responsible });
      });
    },

    /** One that was paused is off from then on, for them to turn on. */
    take(by: string, id: string, revision: number): MessengerTrigger {
      return changing(by, id, revision, false, (was, at) => {
        if (was.responsible === by) return was;
        record(by, "agents.messenger-trigger-changed", at.channel, { ...named(was), changed: "responsible" });
        return put({ ...was, responsible: by, pausedReason: null });
      });
    },

    remove(by: string, id: string, revision: number): void {
      changing(by, id, revision, true, (was, at) => {
        db.prepare("DELETE FROM messenger_triggers WHERE id = ?").run(id);
        record(by, "agents.messenger-trigger-removed", at.channel, { ...named(was) });
      });
    },

    /** Who answers for it may not now. */
    pause: (id: string, why: AutomationPause): void => settled(id, (was) => (was.pausedReason === why ? null : { enabled: false, pausedReason: why })),
    /** They may again. One a person turned off stays off. */
    resume: (id: string): void => settled(id, (was) => (was.pausedReason === null ? null : { enabled: true, pausedReason: null })),
  };
}
export type MessengerTriggers = ReturnType<typeof createMessengerTriggers>;

// The only module that opens `messenger_channels` and `messenger_links` (ADR 0035): the channels people talk to bots
// through, which bots answer on each and what each may do there. What a link allows is read again at every use, so a bot
// that changed hands, a disabled owner or a deleted bot ends it with nothing written.
// Security: these are changed by a person at the screen, never by a bot (item 8); whoever wires this keeps it so.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import { idleHoursSchema, type IdleHours } from "../../shared/idle-hours.ts";
import { mandateSchema, type Mandate } from "../../shared/mandate.ts";
import { MESSENGER_PERMISSIONS, NO_STARTS, ORDER_ONLY, START_WAYS, startRuleSchema, type ChosenTemplate, type LinkTarget, type MessengerPermission, type PermissionGaps, type PersonalPolicy, type Place, type StartRule } from "../../shared/messengers.ts";
import { ruleOf, starts } from "../messengers/start-rule.ts";
import { personKeyOf } from "../person-key.ts";
import { appendAudit, type AuditEntry } from "./audit.ts";
import { withTransaction } from "./db.ts";
import { authorityOf, holds, peopleWith } from "./delegation.ts";
import { createManages } from "./manages.ts";
import type { OrgSnapshot } from "./org.ts";
import { getPerson } from "./people.ts";

/** What this module learns from the server: the bots and the connections live outside it. */
export interface MessengerFacts {
  /** `owner` is a person's id, and `own` says it is that person's own DmzBot. */
  bot(botId: string): { name: string; owner: string | null; own: boolean } | null;
  ownBotOf(personId: string): string | null;
  /** The permissions a kind of connection cannot meet; null when there is no such kind. */
  gaps(kind: string): PermissionGaps | null;
}

export interface MessengerChannel {
  id: string;
  kind: string;
  name: string;
  place: Place;
  /** Whose it is, for a channel of a person's own. */
  owner: string | null;
  /** The setup fields that are not secret. */
  settings: Record<string, string>;
  /** Whether it is wanted on; how its connection is doing is the supervisor's to say. */
  on: boolean;
  revision: number;
  createdBy: string;
  createdAt: number;
  /** Who last connected it with success, and when; null until someone did. */
  connectedBy: string | null;
  connectedAt: number | null;
}

export interface MessengerLink {
  id: string;
  channel: string;
  to: LinkTarget;
  permissions: MessengerPermission[];
  /** Whether whoever is linked to nobody is answered, by the mandate, in the name of `mandateBy`. */
  strangers: boolean;
  mandate: Mandate | null;
  mandateBy: string | null;
  /** Who may have it start a conversation, as it was given; null: nobody said. What holds is `ruleOf` of the link. */
  start: StartRule | null;
  default: boolean;
  /** After how long with nothing said a conversation with someone outside ends. Null: the server's own time. */
  idleHours: IdleHours | null;
}

export interface NewChannel {
  kind: string;
  name: string;
  place: Place;
  settings?: Record<string, string>;
  /** The bot that answers when no other does. A channel of a person's own starts with the bot it is under. */
  default?: LinkTarget;
}
export interface ChannelPatch { name?: string; place?: Place; settings?: Record<string, string>; on?: boolean; /** A link's id. */ default?: string }
export interface LinkPatch { permissions?: readonly MessengerPermission[]; strangers?: boolean; mandate?: Mandate | null; start?: StartRule | null; idleHours?: IdleHours | null }

const REFUSALS = {
  denied: [403, "you may not change this channel"],
  missing: [404, "there is no such channel or link"],
  stale: [409, "the channel changed meanwhile; look at it again"],
  linked: [409, "this bot is already linked to the channel"],
  policy: [403, "channels of one's own are not allowed here"],
  kind: [400, "there is no such kind of channel, or the kind of a channel cannot change"],
  name: [400, "the name is empty or too long"],
  place: [400, "the channel cannot be there"],
  target: [400, "this bot cannot be linked to this channel"],
  default: [400, "the channel needs a default bot"],
  permission: [400, "this channel cannot give this permission"],
  strangers: [400, "this link cannot take strangers"],
  idle: [400, "a quiet conversation ends after 1 to 8760 hours, or never"],
  start: [400, "this is no rule for what a link may start, or the link may start nothing"],
  mandate: [400, "taking strangers needs a valid mandate"],
  off: [409, "the channel is not on"],
  state: [409, "the group is not where this can be done"],
  leave: [409, "the bot could not be taken out of the group, so nothing was deleted"],
  whole: [409, "no bot can read a whole group yet"],
  "one-bot": [400, "a group that is read has one bot"],
  groups: [400, "this bot may not take part in groups on this channel"],
  engine: [409, "the engine of this bot cannot be confined, so it takes part in no group"],
  connection: [400, "the bot has no such connection, or it was named twice"],
  unreadable: [409, "what this connection reads could not be told"],
  batch: [400, "a batch cannot be of that size"],
  address: [409, "this server has no public address a service could call"],
  template: [400, "this template cannot be turned on"],
  trigger: [400, "this is no trigger, or its kind cannot change"],
  group: [400, "there is no such group on this channel"],
  follows: [409, "only the bot that follows a group is woken by what happens in it"],
  expiry: [409, "with the single line of work off, what a group says cannot all be deleted in time, so it wakes no bot"],
  person: [400, "there is no such active person this channel serves"],
  "never-in": [409, "this person never came in, so they have no bot of their own for the channel to serve"],
  passing: [409, "the service has not said who this is"],
  phone: [400, "that is no full phone number"],
  contactName: [400, "a contact has a name of up to 80 characters"],
  byPhone: [409, "this kind of channel registers no contact by phone"],
  taken: [409, "this messenger account is already linked to someone"],
  code: [410, "the code no longer works; ask for another"],
  wrong: [400, "that is not the code that was sent"],
  limit: [429, "too many tries; wait ten minutes"],
  email: [409, "the person never proved their e-mail"],
  mail: [502, "the e-mail could not be sent"],
} as const satisfies Record<string, readonly [number, string]>;
export type MessengerRefusal = keyof typeof REFUSALS;

export class MessengerError extends Error {
  readonly code: MessengerRefusal;
  readonly status: number;
  constructor(code: MessengerRefusal) {
    super(REFUSALS[code][1]);
    this.name = "MessengerError";
    this.code = code;
    this.status = REFUSALS[code][0];
  }
}
const refuse = (code: MessengerRefusal): never => { throw new MessengerError(code); };

const POLICY = "messengers.personal";
const NAME_MAX = 80;
/** Seven digits or more, however they are spaced: people name a channel by its number. */
const PHONE = /\+?\(?\d(?:[\s().-]*\d){6,}/g;
/** Security: how a line of the audit names a channel, without what could be a phone number. */
export const channelNamed = (at: Pick<MessengerChannel, "id" | "name">) => ({ channel: at.name.replace(PHONE, "…"), channelId: at.id });
const KIND = /^[a-z]+(?:-[a-z]+)*$/;

const targetId = (to: LinkTarget): string | null => ("bot" in to ? to.bot : null);
const sorted = (permissions: readonly MessengerPermission[]) => MESSENGER_PERMISSIONS.filter((one) => permissions.includes(one));
const rule = (from: unknown): StartRule | null => {
  const read = startRuleSchema.safeParse(from);
  return read.success ? { ...read.data, ways: START_WAYS.filter((way) => read.data.ways.includes(way)) } : null;
};
/** Fails closed: a rule that cannot be read lets nothing start. */
const keptRule = (text: string): StartRule => {
  try { return rule(JSON.parse(text)) ?? NO_STARTS; } catch { return NO_STARTS; }
};
/** What the audit says of who may start by a link; nothing for one that may start nothing. */
const startsNamed = (link: Pick<MessengerLink, "permissions" | "start">): NonNullable<AuditEntry["details"]> => {
  const { ways, orders, perDay } = ruleOf(link);
  return starts(link.permissions) ? { starts: ways.join(", "), orders, perDay } : {};
};
const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);

export function createMessengers(db: DatabaseSync, readOrg: () => OrgSnapshot, now: () => number = Date.now) {
  let facts: MessengerFacts | null = null;
  const manages = createManages(db, readOrg);

  const channelOf = (row: Record<string, unknown>): MessengerChannel => ({
    id: String(row.id), kind: String(row.kind), name: String(row.name),
    place: row.place === "company" ? { at: "company" } : { at: row.place as "unit" | "bot", id: String(row.place_id) },
    owner: row.owner as string | null, settings: JSON.parse(String(row.settings)) as Record<string, string>, on: row.is_on === 1,
    revision: Number(row.revision), createdBy: String(row.created_by), createdAt: Number(row.created_at),
    connectedBy: row.connected_by as string | null, connectedAt: row.connected_at as number | null,
  });
  const linkOf = (row: Record<string, unknown>): MessengerLink => ({
    id: String(row.id), channel: String(row.channel), to: row.bot_id === null ? { own: true } : { bot: String(row.bot_id) },
    permissions: sorted(JSON.parse(String(row.permissions)) as MessengerPermission[]), strangers: row.strangers === 1,
    mandate: row.mandate === null ? null : JSON.parse(String(row.mandate)) as Mandate, mandateBy: row.mandate_by as string | null,
    start: row.start_rule === null ? null : keptRule(String(row.start_rule)), default: row.is_default === 1,
    idleHours: row.idle_hours === null ? null : row.idle_hours === 0 ? "never" : Number(row.idle_hours),
  });
  const channel = (id: string): MessengerChannel | null => {
    const row = db.prepare("SELECT * FROM messenger_channels WHERE id = ?").get(id);
    return row ? channelOf(row) : null;
  };
  const channels = (): MessengerChannel[] => db.prepare("SELECT * FROM messenger_channels ORDER BY created_at, rowid").all().map(channelOf);
  const linksOf = (id: string): MessengerLink[] => db.prepare("SELECT * FROM messenger_links WHERE channel = ? ORDER BY created_at, rowid").all(id).map(linkOf);

  const active = (personId: string) => getPerson(db, personId)?.state === "active";
  const may = (personId: string, permission: "connectors.manage" | "connections.own") => holds(authorityOf(db, personId), permission);

  function mayManage(personId: string, id: string): boolean {
    const found = channel(id);
    if (!found || !active(personId)) return false;
    return found.owner === null ? may(personId, "connectors.manage") : found.owner === personId && may(personId, "connections.own");
  }
  /** The responsible of a group sees its channels, and changes none (ADR 0025, item 5). */
  function maySee(personId: string, id: string): boolean {
    const found = channel(id);
    if (!found || !active(personId)) return false;
    if (found.owner !== null) return found.owner === personId;
    return may(personId, "connectors.manage") || (found.place.at === "unit" && manages.respondsFor(personKeyOf(personId), found.place.id));
  }

  /** Fails closed: a rule that cannot be read allows none. */
  function policy(): PersonalPolicy {
    const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(POLICY);
    if (!row) return "allow";
    try {
      const value: unknown = JSON.parse(String(row.value));
      return validPolicy(value) ? value : "forbid";
    } catch { return "forbid"; }
  }
  const validPolicy = (value: unknown): value is PersonalPolicy => value === "allow" || value === "forbid"
    || (typeof value === "object" && value !== null && Array.isArray((value as { only?: unknown }).only) && (value as { only: unknown[] }).only.length > 0
      && (value as { only: unknown[] }).only.every((kind) => typeof kind === "string" && KIND.test(kind)));
  const allows = (rule: PersonalPolicy, kind: string) => rule === "allow" || (rule !== "forbid" && rule.only.includes(kind));

  /** Whether the bot may serve this channel now: on a person's own, only a bot of theirs; elsewhere, never someone's own. */
  function fits(at: Pick<MessengerChannel, "owner">, to: LinkTarget): boolean {
    if (!("bot" in to)) return at.owner === null;
    const bot = facts?.bot(to.bot);
    if (!bot) return false;
    return at.owner === null ? !bot.own : bot.owner === at.owner && active(at.owner);
  }
  /** The bot a link gives this person: an own-bot link gives each one theirs, and nobody else's. */
  function botOf(link: Pick<MessengerLink, "to">, person?: string): string | null {
    if ("bot" in link.to) return link.to.bot;
    return person === undefined || !active(person) ? null : facts?.ownBotOf(person) ?? null;
  }
  const placeFits = (place: Place, owner: string | null): boolean => {
    if (place.at === "bot") return owner !== null && fits({ owner }, { bot: place.id });
    if (owner !== null) return false;
    const unit = place.at === "unit" ? readOrg().units.get(place.id) : undefined;
    return place.at === "company" || Boolean(unit && !unit.archived);
  };

  type Event = Extract<AuditEntry["event"], `agents.messenger-${string}`>;
  /** Security: settings never go. */
  const record = (actor: string, event: Event, at: Pick<MessengerChannel, "id" | "name">, details: AuditEntry["details"] = {}) =>
    appendAudit(db, { actor, event, details: { ...channelNamed(at), ...details } }, now());
  const named = (to: LinkTarget, gone?: string): Record<string, string> => ("bot" in to ? { scope: "bot", bot: gone ?? facts?.bot(to.bot)?.name ?? to.bot, botId: to.bot } : { scope: "own" });

  const nameOf = (raw: string): string => {
    const name = raw.trim();
    return name && name.length <= NAME_MAX ? name : refuse("name");
  };
  const gapsOf = (kind: string): PermissionGaps => facts?.gaps(kind) ?? refuse("kind");
  const bump = (id: string) => db.prepare("UPDATE messenger_channels SET revision = revision + 1, updated_at = ? WHERE id = ?").run(now(), id);
  /** What was written in its groups while the channel was off is never read. */
  const cameOn = (id: string) => db.prepare("UPDATE messenger_groups SET reads_since = ? WHERE channel = ? AND reads_since IS NOT NULL").run(now(), id);
  const makeDefault = (id: string, link: string) => {
    db.prepare("UPDATE messenger_links SET is_default = 0 WHERE channel = ? AND is_default = 1").run(id);
    db.prepare("UPDATE messenger_links SET is_default = 1 WHERE id = ?").run(link);
  };
  function insertLink(by: string, at: MessengerChannel, to: LinkTarget, permissions: MessengerPermission[], isDefault: boolean, start: StartRule | null = null): string {
    if (!fits(at, to)) refuse("target");
    if (linksOf(at.id).some((link) => targetId(link.to) === targetId(to))) refuse("linked");
    const id = randomUUID(), at_ = now();
    db.prepare("INSERT INTO messenger_links (id, channel, bot_id, permissions, start_rule, is_default, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, at.id, targetId(to), JSON.stringify(permissions), start && JSON.stringify(start), isDefault ? 1 : 0, by, at_, at_);
    record(by, "agents.messenger-linked", at, { ...named(to), permissions: permissions.join(", "), ...startsNamed({ permissions, start }) });
    return id;
  }

  /** Runs a change of one channel over the revision its author saw. */
  const changing = <T>(by: string, id: string, revision: number, change: (at: MessengerChannel) => T): T => withTransaction(db, () => {
    const at = channel(id);
    if (!at || !maySee(by, id)) return refuse("missing");
    if (!mayManage(by, id)) refuse("denied");
    if (at.revision !== revision) refuse("stale");
    return change(at);
  });
  const templatesOf = (id: string): ChosenTemplate[] => db.prepare("SELECT name, language, text_mark, category, reminder FROM messenger_templates WHERE channel = ? ORDER BY name, language").all(id)
    .map((row) => ({ name: String(row.name), language: String(row.language), mark: String(row.text_mark), category: String(row.category), reminder: row.reminder === 1 }));
  const linkIn = (at: MessengerChannel, id: string): MessengerLink => linksOf(at.id).find((link) => link.id === id) ?? refuse("missing");

  return {
    /** Once, by the server: until then no channel can be added and no link serves. */
    judgeWith(next: MessengerFacts): void { facts = next; },

    channel,
    channels,
    linksOf,
    templatesOf,
    mayManage,
    /** Whether they administer the channels of the organization. */
    administers: (personId: string): boolean => active(personId) && may(personId, "connectors.manage"),
    maySee,
    policy,

    botOf,
    nameOfBot: (id: string): string | null => facts?.bot(id)?.name ?? null,

    /** Who has to look when this channel is out: whoever registered it, or every administrator of channels when that person
     * may no longer see it. Nobody else learns of a channel of someone's own. */
    toTell(id: string): string[] {
      const found = channel(id);
      if (!found) return [];
      if (maySee(found.createdBy, id)) return [found.createdBy];
      return peopleWith(db, "connectors.manage").map((person) => person.id).filter((person) => maySee(person, id));
    },

    /** The link by which this bot serves the channel now, for `person` when it is their own bot. */
    linkFor(id: string, botId: string, person?: string): MessengerLink | null {
      const at = channel(id);
      if (!at || !facts?.bot(botId)) return null;
      const links = linksOf(id), direct = links.find((link) => targetId(link.to) === botId);
      if (direct) return fits(at, direct.to) ? direct : null;
      const own = links.find((link) => !("bot" in link.to));
      return own && fits(at, own.to) && botOf(own, person) === botId ? own : null;
    },

    add(by: string, input: NewChannel): MessengerChannel {
      return withTransaction(db, () => {
        const { kind, place } = input, owner = place.at === "bot" ? by : null;
        if (!active(by) || !may(by, owner === null ? "connectors.manage" : "connections.own")) refuse("denied");
        const gaps = gapsOf(kind);
        if (owner !== null && !allows(policy(), kind)) refuse("policy");
        const name = nameOf(input.name);
        if (!placeFits(place, owner)) refuse(place.at === "bot" ? "target" : "place");
        const first = place.at === "bot" ? { bot: place.id } : input.default ?? refuse("default");
        const id = randomUUID(), at = now();
        db.prepare("INSERT INTO messenger_channels (id, kind, name, place, place_id, owner, settings, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
          .run(id, kind, name, place.at, place.at === "company" ? null : place.id, owner, JSON.stringify(input.settings ?? {}), by, at, at);
        const made = channel(id)!;
        record(by, "agents.messenger-added", made, { kind });
        const permissions = owner === null ? ["reply-direct" as const] : MESSENGER_PERMISSIONS.filter((one) => one !== "manage-group" && !gaps[one]);
        insertLink(by, made, first, permissions, true, owner !== null && starts(permissions) ? { ...ORDER_ONLY, ways: ["order", "own"] } : null);
        return made;
      });
    },

    change(by: string, id: string, revision: number, patch: ChannelPatch): MessengerChannel {
      return changing(by, id, revision, (at) => {
        // A number is used in one way only (Q17).
        if ("kind" in patch) refuse("kind");
        const next = { name: patch.name === undefined ? at.name : nameOf(patch.name), place: patch.place ?? at.place, settings: patch.settings ?? at.settings, on: patch.on ?? at.on };
        if (!same(next.place, at.place) && !placeFits(next.place, at.owner)) refuse("place");
        const links = linksOf(id), current = links.find((link) => link.default)?.id, wanted = patch.default ?? current;
        if (patch.default !== undefined && !links.some((link) => link.id === patch.default)) refuse("default");
        if (next.on && !at.on) {
          if (at.owner !== null && !allows(policy(), at.kind)) refuse("policy");
          if (wanted === undefined) refuse("default");
        }
        const changed = [...(["name", "place", "settings", "on"] as const).filter((key) => !same(next[key], at[key])), ...(wanted === current ? [] : ["default"])];
        if (!changed.length) return at;
        db.prepare("UPDATE messenger_channels SET name = ?, place = ?, place_id = ?, settings = ?, is_on = ? WHERE id = ?")
          .run(next.name, next.place.at, next.place.at === "company" ? null : next.place.id, JSON.stringify(next.settings), next.on ? 1 : 0, id);
        if (next.on && !at.on) cameOn(id);
        if (wanted !== undefined && wanted !== current) makeDefault(id, wanted);
        bump(id);
        record(by, "agents.messenger-changed", { id, name: next.name }, { changed: changed.join(", ") });
        return channel(id)!;
      });
    },

    /** Wanted on, with these settings. Written also when it was on already, since a new credential comes with it. */
    connect(by: string, id: string, revision: number, settings: Record<string, string>, accepted = false): MessengerChannel {
      return changing(by, id, revision, (at) => {
        if (at.owner !== null && !allows(policy(), at.kind)) refuse("policy");
        if (!linksOf(id).some((link) => link.default)) refuse("default");
        db.prepare("UPDATE messenger_channels SET settings = ?, is_on = 1 WHERE id = ?").run(JSON.stringify(settings), id);
        if (!at.on) cameOn(id);
        bump(id);
        record(by, "agents.messenger-changed", at, { changed: ["connection", ...(same(settings, at.settings) ? [] : ["settings"]), ...(at.on ? [] : ["on"])].join(", "), ...(accepted ? { risk: "accepted" } : {}) });
        return channel(id)!;
      });
    },

    /** Said by whoever holds the connections, once one that `by` asked for is on. The revision stays: nothing a person
     * edits changed. */
    connected(by: string, id: string): void {
      db.prepare("UPDATE messenger_channels SET connected_by = ?, connected_at = ? WHERE id = ?").run(by, now(), id);
    },

    /** The channel goes, and with it its links and open codes. Whom it linked stays linked in its space. */
    remove(by: string, id: string, revision: number): void {
      changing(by, id, revision, (at) => {
        db.prepare("DELETE FROM messenger_channels WHERE id = ?").run(id);
        record(by, "agents.messenger-removed", at, { kind: at.kind });
      });
    },

    /** Born only to answer, and to nobody unknown. The first link of a channel left with none is its default. */
    link(by: string, id: string, revision: number, to: LinkTarget): MessengerLink {
      return changing(by, id, revision, (at) => {
        const made = insertLink(by, at, to, ["reply-direct"], !linksOf(id).some((link) => link.default));
        bump(id);
        return linkIn(at, made);
      });
    },

    /** Whoever opens the link to strangers, or changes their mandate, answers for it from then on. */
    changeLink(by: string, id: string, revision: number, linkId: string, patch: LinkPatch): MessengerLink {
      return changing(by, id, revision, (at) => {
        const link = linkIn(at, linkId), gaps = gapsOf(at.kind);
        if (patch.permissions?.some((one) => !MESSENGER_PERMISSIONS.includes(one) || (gaps[one] && !link.permissions.includes(one)))) refuse("permission");
        const permissions = patch.permissions ? sorted(patch.permissions) : link.permissions, strangers = patch.strangers ?? link.strangers;
        let mandate = link.mandate;
        if (patch.mandate !== undefined) {
          const read = patch.mandate === null ? null : mandateSchema.safeParse(patch.mandate);
          if (read && !read.success) refuse("mandate");
          mandate = read?.data ?? null;
        }
        // A permission given again starts over, from orders alone.
        let start = starts(permissions) ? link.start : null;
        if (patch.start) start = starts(permissions) ? rule(patch.start) ?? refuse("start") : refuse("start");
        else if (patch.start === null) start = null;
        const idleHours = patch.idleHours === undefined ? link.idleHours : patch.idleHours;
        if (idleHours !== null && !idleHoursSchema.safeParse(idleHours).success) refuse("idle");
        if (strangers && (at.owner !== null || !("bot" in link.to))) refuse("strangers");
        if (strangers && !mandate) refuse("mandate");
        const answers = !same(mandate, link.mandate) || (strangers && !link.strangers), mandateBy = mandate ? (answers ? by : link.mandateBy) : null;
        const next: MessengerLink = { ...link, permissions, strangers, mandate, mandateBy, start, idleHours };
        if (same(next, link)) return link;
        db.prepare("UPDATE messenger_links SET permissions = ?, strangers = ?, mandate = ?, mandate_by = ?, start_rule = ?, idle_hours = ?, updated_at = ? WHERE id = ?")
          .run(JSON.stringify(permissions), strangers ? 1 : 0, mandate ? JSON.stringify(mandate) : null, mandateBy, start && JSON.stringify(start), idleHours === "never" ? 0 : idleHours, now(), linkId);
        bump(id);
        record(by, "agents.messenger-link-changed", at, { ...named(link.to), permissions: permissions.join(", "), strangers, ...startsNamed(next), ...(idleHours === link.idleHours ? {} : { idleHours: idleHours ?? "default" }) });
        return next;
      });
    },

    /** `heir`: the link that becomes the default, asked for when the default goes. */
    unlink(by: string, id: string, revision: number, linkId: string, heir?: string): void {
      changing(by, id, revision, (at) => {
        const link = linkIn(at, linkId);
        if (link.default) {
          if (heir === undefined || heir === linkId || !linksOf(id).some((one) => one.id === heir)) return refuse("default");
          makeDefault(id, heir);
        }
        db.prepare("DELETE FROM messenger_links WHERE id = ?").run(linkId);
        bump(id);
        record(by, "agents.messenger-unlinked", at, named(link.to));
      });
    },

    /** Which approved messages the bots of a channel may use, all of them at once. Whether each may be turned on is for who
     * calls, who has the service's list. */
    setTemplates(by: string, id: string, revision: number, chosen: readonly ChosenTemplate[]): void {
      changing(by, id, revision, (at) => {
        const next = [...chosen].sort((a, b) => (a.name === b.name ? a.language.localeCompare(b.language) : a.name.localeCompare(b.name)));
        if (same(next, templatesOf(id))) return;
        db.prepare("DELETE FROM messenger_templates WHERE channel = ?").run(id);
        const keep = db.prepare("INSERT INTO messenger_templates (channel, name, language, text_mark, category, reminder, \"by\", at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
        for (const one of next) keep.run(id, one.name, one.language, one.mark, one.category, one.reminder ? 1 : 0, by, now());
        bump(id);
        record(by, "agents.messenger-templates-set", at, { count: next.length });
      });
    },

    /** The channels of people's own it turned off. They are kept, and stay off when the rule opens again. */
    setPolicy(by: string, next: PersonalPolicy): string[] {
      return withTransaction(db, () => {
        if (!active(by) || !may(by, "connectors.manage")) refuse("denied");
        if (!validPolicy(next)) refuse("policy");
        if (same(next, policy())) return [];
        db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(POLICY, JSON.stringify(next));
        appendAudit(db, { actor: by, event: "agents.messenger-policy", details: { to: typeof next === "string" ? next : next.only.join(", ") } }, now());
        const closed = channels().filter((one) => one.owner !== null && one.on && !allows(next, one.kind));
        for (const one of closed) {
          db.prepare("UPDATE messenger_channels SET is_on = 0 WHERE id = ?").run(one.id);
          bump(one.id);
          record(by, "agents.messenger-changed", one, { changed: "on", reason: "policy" });
        }
        return closed.map((one) => one.id);
      });
    },

    /** The bot left the registry, and its links with it. A channel left with no link is turned off; one left without its
     * default waits for someone to choose another. Says which channels changed. */
    botGone(botId: string, name: string): string[] {
      return withTransaction(db, () => {
        const touched = channels().filter((one) => linksOf(one.id).some((link) => targetId(link.to) === botId));
        for (const at of touched) {
          db.prepare("DELETE FROM messenger_links WHERE channel = ? AND bot_id = ?").run(at.id, botId);
          if (!linksOf(at.id).length) db.prepare("UPDATE messenger_channels SET is_on = 0 WHERE id = ?").run(at.id);
          bump(at.id);
          record("system", "agents.messenger-unlinked", at, named({ bot: botId }, name));
        }
        return touched.map((one) => one.id);
      });
    },
  };
}
export type Messengers = ReturnType<typeof createMessengers>;

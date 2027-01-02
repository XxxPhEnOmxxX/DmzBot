// The channels people talk to bots through: where each one is, which bots answer on it and what each may do there (ADR
// 0035). In code a channel is a messenger: "channel" already names the rooms and the event channels.

import { z } from "zod";

import type { IdleHours } from "./idle-hours.ts";
import type { Mandate } from "./mandate.ts";
import type { TriggerKind, TriggerStanding } from "./messenger-triggers.ts";

/** What a link between a bot and a channel may allow, in the order the screen shows. */
export const MESSENGER_PERMISSIONS = ["reply-direct", "start-user", "write-contact", "groups", "media", "manage-group"] as const;
export type MessengerPermission = (typeof MESSENGER_PERMISSIONS)[number];
/** Why a connection cannot meet a permission. */
export type GapReason = "cannot-start" | "no-groups" | "no-media";
export type PermissionGaps = Partial<Record<MessengerPermission, GapReason>>;

/** Shortcuts that fill in the permissions. What is kept is the permissions alone, so the two never disagree. */
export const PRESETS = [
  { id: "replies", permissions: ["reply-direct"] },
  { id: "files", permissions: ["reply-direct", "media"] },
  { id: "notices", permissions: ["reply-direct", "start-user", "media"] },
  { id: "all-but-managing", permissions: ["reply-direct", "start-user", "write-contact", "groups", "media"] },
] as const satisfies readonly { id: string; permissions: readonly MessengerPermission[] }[];
export type PresetId = (typeof PRESETS)[number]["id"];

/** Null: no shortcut gives exactly these. */
export function presetOf(permissions: readonly MessengerPermission[]): PresetId | null {
  const held = new Set(permissions);
  return PRESETS.find((preset) => preset.permissions.length === held.size && preset.permissions.every((one) => held.has(one)))?.id ?? null;
}

/** How a bot comes to write first: a person orders it, an automation does it, or the bot itself, for what it owes. */
export const START_WAYS = ["order", "automation", "own"] as const;
export type StartWay = (typeof START_WAYS)[number];
/** Who may have a bot start a conversation by one link. `orders`: whoever may use the bot, or only who edits or operates
 * it. `perDay`: with how many people from outside at most. */
export const startRuleSchema = z.strictObject({ ways: z.array(z.enum(START_WAYS)).max(START_WAYS.length), orders: z.enum(["users", "keepers"]), perDay: z.number().int().min(1).max(1_000) });
export type StartRule = z.infer<typeof startRuleSchema>;
export const ORDER_ONLY: StartRule = { ways: ["order"], orders: "users", perDay: 20 };
export const NO_STARTS: StartRule = { ways: [], orders: "keepers", perDay: 1 };

/** Where a channel is: the company's, a group's, or a person's own, under a bot of theirs. */
export type Place = { at: "company" } | { at: "unit"; id: string } | { at: "bot"; id: string };
/** A bot, or the own bot of whoever writes. */
export type LinkTarget = { bot: string } | { own: true };
/** Whether people may have channels of their own: any, only of these kinds, or none. */
export type PersonalPolicy = "allow" | "forbid" | { only: string[] };

/** "called": it reads what calls it. "follows": it reads everything, and speaks when called. "acts": it also speaks first. */
export const GROUP_MODES = ["called", "follows", "acts"] as const;
/** Whether a bot may read all of a group yet ("follows", "acts"): the server refuses it and the screen leaves it off. */
export const WHOLE_READS = true;
export type GroupMode = (typeof GROUP_MODES)[number];
/** "pending": nobody decided on it. "refused": the bot leaves, and says nothing if it is put back. "stopped": the bot reads and answers nothing, and is
 * still there, also when it was to be taken out and the service did not let it leave. "out": it is not there. */
export type GroupState = "pending" | "active" | "stopped" | "refused" | "out";
/** What a connection of the bot may do in a group. "act": only act, and nothing it answers is told. "read-act": what it
 * reads may be seen by everyone there. One with no mark is not used. */
export const GROUP_MARKS = ["act", "read-act"] as const;
export type GroupMark = (typeof GROUP_MARKS)[number];

/** A bot linked to a channel, and what keeps it out of the channel's groups: its link does not allow them, or its engine
 * cannot be held to what a group may reach. */
export interface GroupBot { bot: string; why?: "permission" | "engine" }

/** A group as the Studio shows it, under its channel; never what was written there. */
/** A group as who only sees the channel is told of it: what it is, and who answers for it. */
export type MessengerGroupSummary = Pick<MessengerGroupView, "id" | "name" | "state" | "mode" | "bots" | "responsible"> & Partial<MessengerGroupView>;
export interface MessengerGroupView {
  /** The channels' own id of it, never the service's. */
  id: string;
  /** As whoever made the group wrote it. */
  name: string | null;
  state: GroupState;
  /** In a pending group, the one it had before. */
  mode: GroupMode | null;
  /** The first is who answers when nobody else was asked. */
  bots: string[];
  tools: { bot: string; connection: string; mark: GroupMark }[];
  /** The name of who answers for it; null with nobody, and for a reader who does not see that person. */
  responsible: string | null;
  /** Someone answers for it whom this reader does not see. */
  hiddenResponsible?: true;
  /** Whether the service lets the bot read all of it, and write there; absent while it did not say. */
  readsAll?: boolean;
  writes?: boolean;
  /** How many messages wait to be read together. */
  waiting?: number;
  lastAt: number;
  initiativePaused: boolean;
  /** The group has not been told yet, so nothing is read or answered there. */
  presenting?: true;
  /** Of one that is out: the bot was already leaving when it was authorized. */
  leftWhileAuthorized?: true;
  /** The bot is still in it: it leaves once the channel is back. */
  leaveOwed?: true;
  batch: { size: number; minutes: number };
  /** Sent back with each change. */
  revision: number;
}

export interface MessengerLinkView {
  id: string;
  to: { bot: string; name: string } | { own: true };
  permissions: MessengerPermission[];
  /** Null: no shortcut gives exactly these. */
  preset: PresetId | null;
  strangers: boolean;
  mandate: Mandate | null;
  /** The name of who answers for it. */
  mandateBy: string | null;
  /** Null: it may start nothing. */
  start: StartRule | null;
  /** How many people from outside it wrote to first in the last day, with those it is about to. */
  startedToday: number;
  /** Why it starts nothing until someone who manages the channel lets it. */
  startsHeld: "same-text" | null;
  default: boolean;
  /** After how long with nothing said a conversation with someone outside ends; null: the server's own time. */
  idleHours: IdleHours | null;
  /** False once its bot may no longer serve the channel. */
  serves: boolean;
  /** What wakes the bot there with nobody calling it. */
  triggers: MessengerTriggerView[];
}
/** The kind of what the work of a trigger saw that its group may not, never its name. */
export type TriggerSaw = "route" | "connection" | "command" | "engine";
/** A trigger of a link, as whoever sees its channel reads it. */
export interface MessengerTriggerView {
  id: string;
  kind: TriggerKind;
  name: string;
  /** How many it takes in ten minutes; null for a channel that falls. */
  perPerson: number | null;
  perGroup: number | null;
  /** No name for who does not manage the channel, nor for a group whose name is not known. */
  groups: { id: string; name: string | null }[];
  /** Only for who manages the channel. */
  words?: string[];
  instructions?: string;
  state: TriggerStanding["is"];
  why?: string;
  /** What who answers for it is called; null once they are gone, and for a reader who does not see that person. */
  responsible: string | null;
  /** Someone answers for it whom this reader does not see. */
  hiddenResponsible?: true;
  /** How many it took in the last day, and how many came past its brake since its last work. */
  day: number;
  dropped: number;
  /** Its work no longer speaks in a group: the newest of what it saw there; `all` is false while another of its groups may
   * still hear it. */
  silent?: { at: number; saw: TriggerSaw; all: boolean };
  revision: number;
  /** `change`: also turning it on and answering for it. `stop`: turning it off and removing it. */
  can: { change: boolean; stop: boolean };
}
/** What a bot started, as `GET /api/messengers/<id>/starts` answers it to who manages the channel: never whom it was to. */
export interface MessengerStartView {
  /** The one the audit has. */
  id: string;
  at: number;
  /** Null when the reader does not see it, or nothing says any more which it was. */
  bot: { id: string; name: string } | null;
  way: StartRule["ways"][number];
  /** The name of who ordered it; null by the other ways. */
  by: string | null;
  /** This and `state` are null once the outbox forgot it, a month after it ended. */
  to: "user" | "contact" | null;
  /** They had never written. */
  fresh: boolean;
  state: "waiting" | "sent" | "failed" | null;
  /** Of one that went: as written text or by an approved template. Null when it has not, or nothing says which. */
  left: "free" | "template" | null;
  /** While it waits: when it is tried next. */
  until: number | null;
  /** Why it did not leave (server/messengers/outbox.ts, `Undelivered`). */
  why: string | null;
}
/** `in-use`: the credential is good, but another system reads the messages of the account. `unpaired`: nobody took the
 * pairing step in time, and none is made again until someone asks. */
export type RefusedBecause = "banned" | "signed-out" | "credentials" | "in-use" | "unpaired";
/** How the connection of a channel is doing. */
export type MessengerState = "off" | "connecting" | "pairing" | "down" | "on" | "refused";

/** A channel as `GET /api/messengers` answers it, to one person. */
export interface MessengerView {
  id: string;
  kind: string;
  name: string;
  place: Place;
  own: boolean;
  /** Whether it is wanted on; `state` is how its connection is doing, and `why` the reason the service refused it. */
  on: boolean;
  state: MessengerState;
  why?: RefusedBecause;
  /** Sent back with each change. */
  revision: number;
  manages: boolean;
  /** The setup fields that are not secret, for who manages it. */
  settings?: Record<string, string>;
  /** The name of who last connected it, for who manages it; `createdBy` instead, until someone did. */
  connectedBy?: string;
  createdBy?: string;
  gaps: PermissionGaps;
  links: MessengerLinkView[];
  /** It has links to bots the reader does not see. */
  hidden: boolean;
  /** Its groups, and which of its bots may go to one, for who manages it. `hidden`: one has bots the reader does not see. */
  /** To who only answers for the unit of the channel, each group has nothing but what MessengerGroupSummary requires. */
  groups?: (MessengerGroupSummary & { hidden?: true })[];
  groupBots?: GroupBot[];
  /** What the service calls the account, to who manages the channel alone. */
  address?: string;
  /** The name the service confirmed for the account, to who manages the channel alone. */
  accountName?: string;
  /** Its service lets it start nothing, until `until` when it said. */
  limited?: { until: number | null };
}

/** How long what waits for the person to write again is kept before it is given up (messengers/outbox.ts). */
export const WINDOW_HELD_DAYS = 7;

/** A message the service approved beforehand, turned on for the bots of a channel as it was seen then (`mark`: of its
 * text). `reminder`: the one that says something waits. */
export interface ChosenTemplate { name: string; language: string; mark: string; category: string; reminder: boolean }
/** One of the service's list, to who manages the channel. `changed`: turned on, and no longer as it was seen. */
export interface MessengerTemplateView {
  name: string; language: string; category: string; text: string; fields: readonly string[]; state: string; usable: true | "state" | "unsupported";
  mark: string; on: boolean; reminder: boolean; changed: boolean; saysStop: boolean;
}

/** The kinds a screen tells apart, by the name each connection gives itself. */
export const MESSENGER_KIND = { telegram: "telegram", whatsappQr: "whatsapp-qr", whatsappOfficial: "whatsapp-official" } as const;

/** As `GET /api/messengers` answers. */
export interface MessengerList {
  channels: MessengerView[];
  policy: PersonalPolicy;
  /** Told only to who administers channels. */
  startsHeld?: boolean;
}

/** As `POST /api/me/messengers/codes` answers: a code to send to the channel, and the link that carries it. */
export interface MessengerCode { id: string; code: string; link: string | null; until: number }

/** As `GET /api/messengers/kinds` answers, of what a screen uses. */
export interface MessengerKindView {
  kind: string;
  fields: readonly { name: string; secret: boolean; optional?: true; forgotten?: true; limit?: { usual: number; least: number; looser: "under" | "over" } }[];
  simulated: boolean;
  /** Whoever connects accepts, each time, a risk the service puts on the account. */
  risky?: true;
  can?: { groups?: string; tellsNewcomers?: boolean; starts?: "free" | "template" | "never" };
  gaps?: PermissionGaps;
  /** False: a new channel of this kind cannot be registered on this server, and `why`. */
  available?: boolean;
  why?: "public-address";
}

/** As `GET /api/messengers/<id>/pairing` answers: how the connection is doing, and what the person does to pair it. Why it
 * was refused comes with the channel. */
export interface MessengerPairing {
  state: MessengerState;
  step: { show: "qr" | "code"; value: string; until: number } | null;
}

/** As `GET /api/messengers/<id>/contacts` answers: who wrote, never what. */
export interface MessengerContactView {
  id: string; name: string | null; phoneEnd: string | null; firstAt: number; lastAt: number | null; linked: boolean;
  person: { id: string; name: string } | null; blocked: ("admin" | "asked")[]; barredBy?: "phone";
  /** `name` was given by who asked for the message, and the service told none since. */
  nameSaid?: true;
}
export interface MessengerContactsPage { contacts: MessengerContactView[]; next: string | null }

/** As `GET /api/messengers/<id>/groups` answers: the groups the account is in and nothing is kept of. */
export interface MessengerFoundGroups { groups: { found: string; name: string | null }[] }

/** As `GET /api/me/messengers` answers, before what each account asked to stop. */
export type LinkedHow = "code" | "invite" | "hand";
export interface MyMessengers {
  linked: { id: string; name: string | null; how: LinkedHow; at: number; channels: string[] }[];
  /** The codes still open, the invitations someone opened, and the accounts to confirm again. `from` is who sent it, for the person to say whether it
   * was them; `by` who invited them; `at` when it was asked for or opened; `kind` and `name` of the channel. */
  codes: { id: string; channel: string; kind: string | null; name: string | null; at: number; until: number; how: "code" | "invite" | "again"; by?: string; from: { name: string | null; phoneEnd: string | null } | null }[];
  /** `again`: linked, and to be confirmed again by every account of theirs there. `asked`: whoever invited them to the
   * server asked for it, and it is not linked. */
  channels: { id: string; name: string; kind: string; linked: boolean; again?: true; asked?: true }[];
}

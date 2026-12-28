// The channels people talk to bots through: where each one is, which bots answer on it and what each may do there (ADR
// 0035). In code a channel is a messenger: "channel" already names the rooms and the event channels.

import type { IdleHours } from "./idle-hours.ts";
import type { Mandate } from "./mandate.ts";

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

/** Where a channel is: the company's, a group's, or a person's own, under a bot of theirs. */
export type Place = { at: "company" } | { at: "unit"; id: string } | { at: "bot"; id: string };
/** A bot, or the own bot of whoever writes. */
export type LinkTarget = { bot: string } | { own: true };
/** Whether people may have channels of their own: any, only of these kinds, or none. */
export type PersonalPolicy = "allow" | "forbid" | { only: string[] };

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
  default: boolean;
  /** After how long with nothing said a conversation with someone outside ends; null: the server's own time. */
  idleHours: IdleHours | null;
  /** False once its bot may no longer serve the channel. */
  serves: boolean;
}
/** A channel as `GET /api/messengers` answers it, to one person. */
export interface MessengerView {
  id: string;
  kind: string;
  name: string;
  place: Place;
  own: boolean;
  /** Whether it is wanted on; `state` is how its connection is doing, and `why` the reason the service refused it. */
  on: boolean;
  state: string;
  why?: string;
  /** Sent back with each change. */
  revision: number;
  manages: boolean;
  /** The setup fields that are not secret, for who manages it. */
  settings?: Record<string, string>;
  gaps: PermissionGaps;
  links: MessengerLinkView[];
  /** It has links to bots the reader does not see. */
  hidden: boolean;
}

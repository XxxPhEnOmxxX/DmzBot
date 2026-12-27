import type { MediaKind, MediaLimits, MessengerAbilities, Outgoing, RefusedSend } from "./driver.ts";

/** What a link between a bot and a channel may allow. */
export type MessengerPermission = "reply-direct" | "start-user" | "write-contact" | "groups" | "media" | "manage-group";
export type GapReason = "cannot-start" | "no-groups" | "no-media";

type Rule = (value: unknown) => boolean;
const oneOf = (...values: string[]): Rule => (value) => values.includes(value as string);
const flag: Rule = (value) => typeof value === "boolean";
const count = (least: number): Rule => (value) => Number.isSafeInteger(value) && (value as number) >= least;
const group: Rule = (value) => typeof value === "object" && value !== null;

const EXTRAS: readonly string[] = ["reactions", "polls", "contacts", "edits"] satisfies MessengerAbilities["extras"][number][];
const MEDIA_KINDS = ["image", "document", "audio", "voice"] as const satisfies readonly MediaKind[];
const limits = (at: string): [string, Rule][] => [[at, group], ...MEDIA_KINDS.map((kind): [string, Rule] => [`${at}.${kind}`, count(0)])];

/** Each ability by its path, a group before what is in it. */
const DECLARED: readonly [string, Rule][] = [
  ["starts", oneOf("free", "template", "never")],
  ["replyWindowMs", (value) => value === null || count(1)(value)],
  ["groups", oneOf("existing", "created", "none")],
  ["groupReads", oneOf("all", "mentioned", "by-role")],
  ["choices", count(0)],
  ["text", group], ["text.max", count(1)], ["text.style", oneOf("markdown", "messenger", "plain")],
  ["media", group], ...limits("media.in"), ...limits("media.out"),
  ["signals", group], ["signals.read", flag], ["signals.typing", flag],
  ["extras", (value) => Array.isArray(value) && value.every((one) => EXTRAS.includes(one))],
  ["needsPublicAddress", flag],
  ["sameIdOnRetry", flag],
  ["opensBy", oneOf("start-link", "text-link")],
];

/** The path of the first ability left out, or with a value that means nothing; null when the declaration is whole. */
export function undeclared(can: unknown): string | null {
  const at = (path: string) => path.split(".").reduce<unknown>((value, key) => (value as Record<string, unknown> | null | undefined)?.[key], can);
  return DECLARED.find(([path, rule]) => !rule(at(path)))?.[0] ?? null;
}

const takesNone = (sizes: MediaLimits) => MEDIA_KINDS.every((kind) => sizes[kind] === 0);

/** The permissions a connection cannot meet, and why. A linked person has written at least once, so a service that never
 * writes first still reaches them, unless it closes the answer after a while; a contact may never have written. */
export function permissionGaps(can: MessengerAbilities): Partial<Record<MessengerPermission, GapReason>> {
  return {
    ...(can.starts === "never" ? { "write-contact": "cannot-start" } : {}),
    ...(can.starts === "never" && can.replyWindowMs !== null ? { "start-user": "cannot-start" } : {}),
    ...(can.groups === "none" ? { groups: "no-groups", "manage-group": "no-groups" } : {}),
    ...(takesNone(can.media.in) && takesNone(can.media.out) ? { media: "no-media" } : {}),
  };
}

/** Why a message does not fit the connection's own limits; null when it does. A connection asks before it sends. */
export function unfit(message: Outgoing, can: MessengerAbilities): Extract<RefusedSend, "too-large" | "unsupported"> | null {
  const { text, choices, media } = message;
  if ((choices?.length ?? 0) > can.choices || (media && can.media.out[media.kind] === 0)) return "unsupported";
  if ((text?.length ?? 0) > can.text.max || (media && media.bytes > can.media.out[media.kind])) return "too-large";
  return null;
}

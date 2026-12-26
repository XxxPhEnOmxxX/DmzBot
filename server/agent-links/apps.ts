// The apps a link may release for reading (ADR 0023, Q780/Q781) and what the turn that answers it may ask of them.
// Security invariant: a list of what passes, never of what is barred. Only the protocol, the listed reading tools of a
// released app and, when the link releases the class, its writes below go through, to the addresses it lists; no other
// write, no code, no connecting, no search, whatever a later catalog adds.
import type { Released } from "../../shared/agent-link.ts";
import { isReadOnlyAction } from "../../shared/connector-scopes.ts";
import type { ConnectorToolGrant } from "../../shared/wire.ts";
import { APP_TOOLS } from "../connector-app-tools.ts";
import { COMPOSIO_MULTI_EXECUTE_TOOL, connectorCallFromFrame } from "../connector-verdict.ts";
import { sameRecipient } from "./recipients.ts";

/** The apps with tools of their own under plain names (connector-app-tools.ts): the ones a confined turn can use. */
export const LINK_APPS = ["googlecalendar", "gmail"] as const;
export type LinkApp = (typeof LINK_APPS)[number];

const sourceOf = (app: LinkApp): string => `app:${app}`;
/** The granting person's memory with that agent, read only: released like an app, and needing no connection. */
export const MEMORY_SOURCE = "memory";
export const LINK_USES = [...LINK_APPS, MEMORY_SOURCE] as const;
export type LinkUse = (typeof LINK_USES)[number];
export const sourcesOf = (uses: readonly LinkUse[]): string[] => LINK_USES.filter((use) => uses.includes(use))
  .map((use) => (use === MEMORY_SOURCE ? use : sourceOf(use)));
export const memoryReleased = (released: Released): boolean => released.sources?.includes(MEMORY_SOURCE) === true;
export const appsReleased = (released: Released): LinkApp[] => LINK_APPS.filter((app) => released.sources?.includes(sourceOf(app)));
export const usesReleased = (released: Released): LinkUse[] => [...appsReleased(released), ...(memoryReleased(released) ? [MEMORY_SOURCE as LinkUse] : [])];

/** The classes a link can release today (Q896): a Gmail draft or a calendar event (`write`); sending, which is a Gmail
 * message or a calendar invitation (`send-pay`); and removing one event or trashing one message (`delete`, released only
 * when named, and only what can be undone). Never a payment. A class counts for every app the link releases. */
export const LINK_CLASSES = ["write", "send-pay", "delete"] as const;
export type LinkClass = (typeof LINK_CLASSES)[number];
const DRAFT = "GMAIL_CREATE_EMAIL_DRAFT", SEND = "GMAIL_SEND_EMAIL", CREATE_EVENT = "GOOGLECALENDAR_CREATE_EVENT";
const DELETE_EVENT = "GOOGLECALENDAR_DELETE_EVENT", TRASH = "GMAIL_MOVE_TO_TRASH";
const WRITE_TOOLS: Record<LinkApp, Partial<Record<LinkClass, string>>> = { gmail: { write: DRAFT, "send-pay": SEND, delete: TRASH }, googlecalendar: { write: CREATE_EVENT, delete: DELETE_EVENT } };
/** `asksBeforeSending`: the answering bot confirms every send, so nothing is sent through the link, invitations too. */
export interface LinkWrites { classes: readonly LinkClass[]; recipients: readonly string[]; asksBeforeSending?: boolean }
const written = (apps: readonly LinkApp[], classes: readonly LinkClass[]): string[] => apps
  .flatMap((app) => classes.flatMap((cls) => WRITE_TOOLS[app][cls] ?? []));
/** The released classes that change something: `send-pay` with no Gmail is the invitations of the events `write` creates. */
export function classesReleased(released: Released): LinkClass[] {
  const apps = appsReleased(released), has = (cls: LinkClass) => released.classes?.includes(cls) === true;
  return LINK_CLASSES.filter((cls) => has(cls) && (apps.includes("gmail")
    || (apps.includes("googlecalendar") && (cls === "delete" || has("write")))));
}
/** Whether what is released writes to somebody, so that the link lists addresses; else it lists none. */
export const needsAddresses = (released: Released): boolean => {
  const classes = classesReleased(released);
  return classes.includes("send-pay") || (classes.includes("write") && appsReleased(released).includes("gmail"));
};

/** What a link's turn that releases apps mounts: the engine's hooks and the granting person's own apps bridge. */
export const LINK_APP_TOOLS: ReadonlySet<string> = new Set(["hooks", "composioOwn"]);

/** The reading tools of one app. */
const reads = (app: LinkApp): string[] => APP_TOOLS
  .filter((tool) => tool.name.startsWith(`${app}.`) && isReadOnlyAction(tool.slug, app)).map((tool) => tool.slug);

/** The bot's connected-app grants inside a link's turn: the reads of the released apps that the bot may use anyway. */
export function grantsFor(own: Record<string, ConnectorToolGrant> | undefined, apps: readonly LinkApp[], classes: readonly LinkClass[] = []): Record<string, ConnectorToolGrant> {
  return Object.fromEntries(apps.flatMap((app) => {
    const grant = own === undefined ? { tools: "*" as const } : Object.hasOwn(own, app) ? own[app] : undefined;
    const released = [...reads(app), ...written([app], classes)];
    const tools = grant ? released.filter((slug) => grant.tools === "*" || grant.tools.includes(slug)) : [];
    return tools.length ? [[app, { tools }]] : [];
  }));
}

const PROTOCOL = new Set(["initialize", "notifications/initialized", "ping", "tools/list"]);
const refused = (does: "read" | "use") => `This work comes through a link: it may only ${does} what the link releases, so this call was not performed. Do not try another way.`;
const NOT_LISTED = "Not done: through this link you may only write to the addresses its owner listed. Do not try another address.";
const BAD_SCRIPT = "Not done: an address with characters outside ASCII, or an xn-- domain, is never written to through a link, because one letter can pass for another.";

/** What each write may carry; anything else refuses the call. */
const SEND_ARGUMENTS = new Set(["user_id", "recipient_email", "subject", "body", "extra_recipients", "cc", "bcc", "is_html"]);
const EVENT_ARGUMENTS = new Set(["calendar_id", "summary", "description", "location", "start_datetime", "event_duration_hour", "event_duration_minutes", "timezone", "attendees", "create_meeting_room", "send_updates"]);
const WRITE_ARGUMENTS: Record<string, ReadonlySet<string>> = { [DRAFT]: new Set([...SEND_ARGUMENTS, "thread_id"]), [SEND]: SEND_ARGUMENTS, [CREATE_EVENT]: EVENT_ARGUMENTS,
  [DELETE_EVENT]: new Set(["calendar_id", "event_id", "send_updates"]), [TRASH]: new Set(["message_id", "user_id"]) };
const DELETES: ReadonlySet<string> = new Set([DELETE_EVENT, TRASH]);
const ONE_AT_A_TIME = "Not done: through a link, delete one thing per call.";
const NO_INVITING = "Not done: inviting someone sends them email, which this link does not release. Create the event with no guests, or tell the person.";
const ASKS_FIRST = "Not done: inviting someone sends them email, and this bot asks before sending, which a link cannot answer. Create the event with no guests.";
const NO_ROOM = "Not done: an event made through a link has no meeting room (create_meeting_room false) and goes on the main calendar.";

const record = (value: unknown): Record<string, unknown> | null => (value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null);
const only = (value: Record<string, unknown>, keys: readonly string[]): boolean => Object.keys(value).every((key) => keys.includes(key));

/** Each call of a frame with what it is given; null when the batch is not the plain shape the app tools send. */
function givenTo(frame: unknown): Array<{ slug: string; given: unknown }> | null {
  const params = record(record(frame)?.params);
  if (!params) return null;
  if (params.name !== COMPOSIO_MULTI_EXECUTE_TOOL) return [{ slug: String(params.name), given: params.arguments }];
  const batch = record(params.arguments);
  if (!batch || !only(batch, ["tools"]) || !Array.isArray(batch.tools)) return null;
  const calls = batch.tools.map(record);
  return calls.every((one) => one && only(one, ["tool_slug", "arguments", "account"]))
    ? calls.map((one) => ({ slug: String(one!.tool_slug), given: one!.arguments })) : null;
}

/** What the writes of a frame that passed say: who each goes to and its subject, for the owner. */
export function writesIn(frame: unknown): Array<{ cls: LinkClass; app: LinkApp; to: string[]; subject: string }> {
  return (givenTo(frame) ?? []).flatMap(({ slug, given }) => {
    const app = LINK_APPS.find((one) => written([one], LINK_CLASSES).includes(slug)), args = record(given);
    const cls = app && LINK_CLASSES.find((one) => WRITE_TOOLS[app][one] === slug);
    if (!app || !cls || !args) return [];
    const named = [args.recipient_email, ...[args.extra_recipients, args.cc, args.bcc, args.attendees].flatMap((field) => (Array.isArray(field) ? field : []))];
    const to = new Set(named.flatMap((one) => { const read = sameRecipient(one); return "address" in read ? [read.address] : []; }));
    const text = (value: unknown) => (typeof value === "string" ? value : "");
    const subject = slug === CREATE_EVENT ? `${text(args.summary)} (${text(args.start_datetime)})`
      : DELETES.has(slug) ? text(slug === TRASH ? args.message_id : args.event_id) : text(args.subject);
    return [{ cls, app, to: [...to], subject: subject.slice(0, 200) }];
  });
}

/** Why one of these addresses may not be written to; null when every one is listed. */
function unlisted(named: readonly unknown[], recipients: readonly string[]): string | null {
  for (const one of named) {
    const read = sameRecipient(one);
    if ("refused" in read) return read.refused === "script" ? BAD_SCRIPT : NOT_LISTED;
    if (!recipients.includes(read.address)) return NOT_LISTED;
  }
  return null;
}

/** Why this event may not be created: the main calendar, no meeting room, guests only as an email would go. */
function eventRefusal(args: Record<string, unknown>, writes: LinkWrites): string | null {
  if ((args.calendar_id ?? "primary") !== "primary" || args.create_meeting_room !== false) return NO_ROOM;
  const guests = args.attendees ?? [];
  if (!Array.isArray(guests)) return NOT_LISTED;
  if (!guests.length) return (args.send_updates ?? false) === false ? null : refused("use");
  if (!writes.classes.includes("send-pay")) return NO_INVITING;
  if (writes.asksBeforeSending) return ASKS_FIRST;
  return unlisted(guests, writes.recipients);
}

/** Why this may not be removed: exactly one thing named by its id, on the main calendar, emailing no guest. */
function deleteRefusal(slug: string, args: Record<string, unknown>): string | null {
  const id = slug === TRASH ? args.message_id : args.event_id;
  if (typeof id !== "string" || !id.trim()) return refused("use");
  return slug === TRASH || ((args.calendar_id ?? "primary") === "primary" && args.send_updates === false) ? null : refused("use");
}

/** Why this write may not be made; null when every address it names is one of the listed ones. */
function writeRefusal(slug: string, given: unknown, writes: LinkWrites): string | null {
  const args = record(given), allowed = WRITE_ARGUMENTS[slug]!;
  if (!args || !Object.keys(args).every((key) => allowed.has(key)) || (args.user_id ?? "me") !== "me") return refused("use");
  if (slug === CREATE_EVENT) return eventRefusal(args, writes);
  if (DELETES.has(slug)) return deleteRefusal(slug, args);
  const named: unknown[] = [];
  if (args.recipient_email !== undefined && args.recipient_email !== "") named.push(args.recipient_email);
  for (const field of [args.extra_recipients, args.cc, args.bcc]) {
    if (field === undefined) continue;
    if (!Array.isArray(field)) return NOT_LISTED;
    named.push(...field);
  }
  // A draft may wait for its recipient; a message that is sent may not.
  return unlisted(named, writes.recipients) ?? (slug === SEND && !args.recipient_email ? NOT_LISTED : null);
}

/** Null when this frame may go to the apps; else what the turn is told. */
export function relayRefusal(frame: unknown, apps: readonly LinkApp[], writes?: LinkWrites): string | null {
  const no = refused(writes?.classes.length ? "use" : "read");
  const method = frame && typeof frame === "object" && !Array.isArray(frame) ? (frame as { method?: unknown }).method : undefined;
  if (typeof method !== "string") return no;
  if (method !== "tools/call") return PROTOCOL.has(method) ? null : no;
  const call = connectorCallFromFrame(frame);
  // A meta tool other than the batch comes out as "passthrough": refused with the rest.
  if (call.kind !== "tools" || (call.invoked.startsWith("COMPOSIO_") && call.invoked !== COMPOSIO_MULTI_EXECUTE_TOOL)) return no;
  const read = new Set(apps.flatMap(reads));
  // A draft or a message needs a list of addresses; an event with no guest and a removal need none.
  const open = new Set(writes ? written(apps, writes.classes).filter((slug) => slug === CREATE_EVENT || DELETES.has(slug) || writes.recipients.length > 0) : []);
  if (!call.names.every((slug) => read.has(slug) || open.has(slug))) return no;
  if (call.names.filter((slug) => DELETES.has(slug)).length > 1) return ONE_AT_A_TIME;
  if (call.names.every((slug) => read.has(slug))) return null;
  const calls = givenTo(frame);
  if (!calls) return no;
  for (const { slug, given } of calls) {
    const refusal = open.has(slug) ? writeRefusal(slug, given, writes!) : null;
    if (refusal) return refusal;
  }
  return null;
}

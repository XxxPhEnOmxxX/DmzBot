// The apps a link may release for reading (ADR 0023, Q780/Q781) and what the turn that answers it may ask of them.
// Security invariant: a list of what passes, never of what is barred. Only the protocol, the listed reading tools of a
// released app and, when the link releases the class, the two Gmail writes to the addresses it lists go through; no other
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

/** The classes a link can release today (Q896): a Gmail draft and a sent message. Never a payment, never deleting. */
export const LINK_CLASSES = ["write", "send-pay"] as const;
export type LinkClass = (typeof LINK_CLASSES)[number];
const WRITE_TOOLS: Record<LinkClass, string> = { write: "GMAIL_CREATE_EMAIL_DRAFT", "send-pay": "GMAIL_SEND_EMAIL" };
export interface LinkWrites { classes: readonly LinkClass[]; recipients: readonly string[] }
export const classesReleased = (released: Released): LinkClass[] => (appsReleased(released).includes("gmail")
  ? LINK_CLASSES.filter((cls) => released.classes?.includes(cls)) : []);

/** What a link's turn that releases apps mounts: the engine's hooks and the granting person's own apps bridge. */
export const LINK_APP_TOOLS: ReadonlySet<string> = new Set(["hooks", "composioOwn"]);

/** The reading tools of one app. */
const reads = (app: LinkApp): string[] => APP_TOOLS
  .filter((tool) => tool.name.startsWith(`${app}.`) && isReadOnlyAction(tool.slug, app)).map((tool) => tool.slug);

/** The bot's connected-app grants inside a link's turn: the reads of the released apps that the bot may use anyway. */
export function grantsFor(own: Record<string, ConnectorToolGrant> | undefined, apps: readonly LinkApp[], classes: readonly LinkClass[] = []): Record<string, ConnectorToolGrant> {
  return Object.fromEntries(apps.flatMap((app) => {
    const grant = own === undefined ? { tools: "*" as const } : Object.hasOwn(own, app) ? own[app] : undefined;
    const released = [...reads(app), ...(app === "gmail" ? classes.map((cls) => WRITE_TOOLS[cls]) : [])];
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
const WRITE_ARGUMENTS: Record<string, ReadonlySet<string>> = {
  [WRITE_TOOLS.write]: new Set([...SEND_ARGUMENTS, "thread_id"]), [WRITE_TOOLS["send-pay"]]: SEND_ARGUMENTS,
};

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
export function writesIn(frame: unknown): Array<{ cls: LinkClass; to: string[]; subject: string }> {
  return (givenTo(frame) ?? []).flatMap(({ slug, given }) => {
    const cls = LINK_CLASSES.find((one) => WRITE_TOOLS[one] === slug), args = record(given);
    if (!cls || !args) return [];
    const named = [args.recipient_email, ...[args.extra_recipients, args.cc, args.bcc].flatMap((field) => (Array.isArray(field) ? field : []))];
    const to = new Set(named.flatMap((one) => { const read = sameRecipient(one); return "address" in read ? [read.address] : []; }));
    return [{ cls, to: [...to], subject: typeof args.subject === "string" ? args.subject.slice(0, 200) : "" }];
  });
}

/** Why this write may not be made; null when every address it names is one of the listed ones. */
function writeRefusal(slug: string, given: unknown, recipients: readonly string[]): string | null {
  const args = record(given), allowed = WRITE_ARGUMENTS[slug]!;
  if (!args || !Object.keys(args).every((key) => allowed.has(key)) || (args.user_id ?? "me") !== "me") return refused("use");
  const named: unknown[] = [];
  if (args.recipient_email !== undefined && args.recipient_email !== "") named.push(args.recipient_email);
  for (const field of [args.extra_recipients, args.cc, args.bcc]) {
    if (field === undefined) continue;
    if (!Array.isArray(field)) return NOT_LISTED;
    named.push(...field);
  }
  for (const one of named) {
    const read = sameRecipient(one);
    if ("refused" in read) return read.refused === "script" ? BAD_SCRIPT : NOT_LISTED;
    if (!recipients.includes(read.address)) return NOT_LISTED;
  }
  // A draft may wait for its recipient; a message that is sent may not.
  return slug === WRITE_TOOLS["send-pay"] && !args.recipient_email ? NOT_LISTED : null;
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
  const written = new Set(writes && apps.includes("gmail") && writes.recipients.length ? writes.classes.map((cls) => WRITE_TOOLS[cls]) : []);
  if (!call.names.every((slug) => read.has(slug) || written.has(slug))) return no;
  if (call.names.every((slug) => read.has(slug))) return null;
  const calls = givenTo(frame);
  if (!calls) return no;
  for (const { slug, given } of calls) {
    const refusal = written.has(slug) ? writeRefusal(slug, given, writes!.recipients) : null;
    if (refusal) return refusal;
  }
  return null;
}

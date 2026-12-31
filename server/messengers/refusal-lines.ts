import { MessengerError, type MessengerRefusal } from "../identity/messengers.ts";
import type { ServerLineKey } from "../server-lines.ts";
import { ConnectError } from "./supervisor.ts";
import { FieldError } from "./secrets.ts";

const LINES: Record<MessengerRefusal | "stopping", ServerLineKey> = {
  denied: "server.org.failed.denied",
  missing: "server.messengers.refused.missing",
  stale: "server.messengers.refused.stale",
  linked: "server.messengers.refused.linked",
  policy: "server.messengers.refused.policy",
  kind: "server.messengers.refused.kind",
  name: "server.messengers.refused.name",
  place: "server.messengers.refused.place",
  target: "server.messengers.refused.target",
  default: "server.messengers.refused.default",
  permission: "server.messengers.refused.permission",
  strangers: "server.messengers.refused.strangers",
  idle: "server.messengers.refused.idle",
  mandate: "server.messengers.refused.mandate",
  start: "server.messengers.refused.start",
  off: "server.messengers.refused.off",
  person: "server.messengers.refused.person",
  "never-in": "server.messengers.refused.neverIn",
  passing: "server.messengers.refused.passing",
  phone: "server.messengers.refused.phone",
  contactName: "server.messengers.refused.contactName",
  byPhone: "server.messengers.refused.byPhone",
  taken: "server.messengers.refused.taken",
  code: "server.messengers.refused.invalid",
  wrong: "server.messengers.refused.invalid",
  limit: "server.messengers.refused.limit",
  email: "server.messengers.refused.email",
  mail: "server.messengers.refused.mail",
  state: "server.messengers.refused.state",
  leave: "server.messengers.refused.leave",
  whole: "server.messengers.refused.whole",
  "one-bot": "server.messengers.refused.oneBot",
  groups: "server.messengers.refused.groups",
  engine: "server.messengers.refused.engine",
  connection: "server.messengers.refused.connection",
  unreadable: "server.messengers.refused.unreadable",
  batch: "server.messengers.refused.batch",
  address: "server.messengers.refused.address",
  template: "server.messengers.refused.template",
  trigger: "server.messengers.refused.trigger",
  group: "server.messengers.refused.group",
  follows: "server.messengers.refused.follows",
  expiry: "server.messengers.refused.expiry",
  stopping: "server.messengers.refused.stopping",
};

export interface MessengerRefused { status: number; code: string; line: ServerLineKey; field?: string }

/** What the channels refuse, in words for a person; null when it is a failure and not a refusal. */
export function messengerRefusal(error: unknown): MessengerRefused | null {
  if (error instanceof MessengerError || error instanceof ConnectError) return { status: error.status, code: error.code, line: LINES[error.code] };
  if (error instanceof FieldError) return { status: 400, code: `field-${error.code}`, line: "server.messengers.refused.field", field: error.field };
  return null;
}

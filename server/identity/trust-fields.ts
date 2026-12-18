// What takes `bots.trust` to say about a bot or a provider: where it runs, which folder it works in, how freely it acts
// and which program it starts (ADR 0010; spec 2026-12-13-autorizacao). Server mode only: local mode has no profiles.
import type { Permission } from "../../shared/identity/permissions.ts";
import { may, type RequestAuth } from "../request-auth.ts";
import { userError } from "../user-errors.ts";

/** Fields that decide how far a bot reaches; the rest of a bot's settings (name, look, model, tools) are `bots.manage`. */
const TRUST_FIELDS = ["computer", "cwd", "localVm", "cloudBackend", "vpsAlias", "autoStartVps", "acknowledgeLocalAuto"] as const;

/** The first field of `fields` that needs `bots.trust`; null when there is none. An approval level other than Ask and Auto
 * (Full, or Custom) counts, Ask and Auto do not. */
export function botFieldsNeedTrust(fields: Record<string, unknown>): string | null {
  if (fields.approvalMode === "full" || fields.approvalMode === "custom") return "approvalMode";
  return TRUST_FIELDS.find((field) => fields[field] !== undefined) ?? null;
}

/** Whether `requested` always allows a tool `current` did not: a tool that stops asking is a freer bot, like Custom. The
 * route of an approval card only adds the tool the card asked about; a patch or a new bot can name any. */
function allowsNewTools(requested: unknown, current: readonly string[] = []): boolean {
  return Array.isArray(requested) && requested.some((tool) => !current.includes(tool as string));
}

/** The first field of a bot's patch or creation body (flat or under `settings`) the caller may not set, else null. `current`
 * is the bot as it stands, for a patch. In local mode nobody is held to it: the admin scope already stands for every
 * permission. */
export function trustRefusal(auth: RequestAuth, body: Record<string, unknown>, current?: { alwaysAllow?: readonly string[] }): string | null {
  if (auth.kind === "loopback" || (auth.kind === "session" && !auth.principal) || may(auth, "bots.trust")) return null;
  const nested = body.settings && typeof body.settings === "object" && !Array.isArray(body.settings) ? body.settings as Record<string, unknown> : {};
  const field = botFieldsNeedTrust(body) ?? botFieldsNeedTrust(nested);
  if (field) return field;
  return allowsNewTools(body.alwaysAllow, current?.alwaysAllow) || allowsNewTools(nested.alwaysAllow, current?.alwaysAllow) ? "alwaysAllow" : null;
}

/** Whether this person may move a bot or a conversation into or out of "Custom" over HTTP: server mode, with
 * `bots.trust`. A bot's turn has no session, so it never may; in local mode it stays with the desktop's channel. */
export function mayMoveCustom(auth: RequestAuth): boolean {
  return auth.kind === "session" && Boolean(auth.principal) && may(auth, "bots.trust");
}

/** Whether the caller may start a program on this server (a provider's executable, an MCP server by command). */
export function mayRunCommands(auth: RequestAuth): boolean {
  return auth.kind === "loopback" || (auth.kind === "session" && !auth.principal) || may(auth, "bots.trust");
}

/** The body of a refusal for a missing permission, as the gate's own refusal reads. */
export function permissionRefusal(permission: Permission) {
  return { ...userError("serverError.identity.permission", { permission }), code: "permission", permission };
}

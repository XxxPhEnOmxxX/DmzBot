// How a line of the identity audit reads: one sentence per kind of event, in the person's language. A kind this version
// does not know (the line comes from another one) shows its code.
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { AUDIT_EVENTS } from "../../shared/identity/audit-events";
import type { AuditEvent } from "../../shared/identity/types";

const KNOWN = new Set<string>(Object.values(AUDIT_EVENTS).flat());
const ABOUT_PROFILES = new Set<string>(AUDIT_EVENTS.profiles);
/** A factory profile's id is its kind, and it has no name of its own: the line records an empty one. */
const FACTORY = ["owner", "admin", "member"] as const;

function actorText(event: AuditEvent): string {
  if (event.actorName) return event.actorName;
  if (event.actor === "cli") return t("audit.actor.cli");
  if (event.actor === "system") return t("audit.actor.system");
  return event.actor;
}

/** Who or what the line is about. A profile that is gone, or a person without a name yet, is named for what it is. */
function targetText(event: AuditEvent): string {
  if (ABOUT_PROFILES.has(event.event)) {
    // The name recorded on the line wins: it is what the profile was called then, and the server resolves names from people only.
    const factory = FACTORY.find((kind) => kind === event.target);
    if (factory) return t("audit.target.profile", { name: t(`identity.role.${factory}`) });
    const name = (typeof event.details.name === "string" && event.details.name) || event.targetName;
    return name ? t("audit.target.profile", { name }) : t("audit.target.aProfile");
  }
  return event.targetName || t("audit.target.someone");
}

export function auditSentence(event: AuditEvent): string {
  if (!KNOWN.has(event.event)) return event.event;
  const own = event.event === "sessions.ended" && event.target === event.actor;
  const oneBot = event.event === "agents.network-changed" && event.details.scope === "bot";
  const allBots = event.event.startsWith("agents.resource-") && event.details.scope === "all";
  const aGroup = event.event.startsWith("agents.resource-") && event.details.scope === "group";
  const botOperates = (event.event.startsWith("agents.operator-") || event.event.startsWith("agents.line-")) && event.details.scope === "bot";
  const ofPerson = event.event.startsWith("agents.line-") && event.details.origin === "person";
  const ownBot = event.event.startsWith("agents.messenger-") && event.details.scope === "own";
  const gained = event.event === "org.bot-moved" && event.details.resources !== undefined;
  const { from, to, bot, host, count, resource, resources, page, channel } = event.details;
  return t(`audit.event.${event.event}${own ? ".self" : oneBot || botOperates ? ".bot" : allBots ? ".all" : aGroup ? ".group" : ownBot ? ".own" : gained ? ".gained" : ""}${ofPerson ? ".person" : ""}` as LocaleKey, {
    actor: actorText(event), target: targetText(event), from: String(from ?? ""), to: String(to ?? ""),
    bot: String(bot ?? ""), host: String(host ?? ""), count: String(count ?? ""), group: String((aGroup ? event.details.group : event.details.name) ?? ""), resource: String(resource ?? resources ?? ""), page: String(page ?? ""), channel: String(channel ?? ""), operator: String((botOperates && event.details.name) || ""),
  });
}

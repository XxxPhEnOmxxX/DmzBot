// Who may have a bot start a conversation on a channel (spec 2026-12-27-97, sections 1 and 2): the rule of the link that
// serves it. Security invariant: where a start comes from is told by the server (host/messenger-start-origin.ts), never by
// a model, and one that nobody can tell starts nothing.
import { NO_STARTS, ORDER_ONLY, type MessengerPermission, type StartRule } from "../../shared/messengers.ts";
import type { MessengerLink } from "../identity/messengers.ts";

/** Whose a start is. `person`: who ordered it, or in whose name it is; `demand`: what the bot owes that it is for. */
export type StartOrigin =
  /** `passed`: another bot handed on what the person asked for. */
  | { way: "order"; person: string; passed?: true }
  | { way: "automation"; person: string; automation: string }
  | { way: "own"; demand: string; person?: string; automation?: string };

/** Whether any of these lets a bot write first to one person. */
export const starts = (permissions: readonly MessengerPermission[]): boolean => permissions.includes("start-user") || permissions.includes("write-contact");

/** The rule as it is now. A link with a permission to start and no rule of its own takes orders alone. */
export const ruleOf = ({ permissions, start }: Pick<MessengerLink, "permissions" | "start">): StartRule => (starts(permissions) ? start ?? ORDER_ONLY : NO_STARTS);

/** Whether `after` lets something start that `before` did not. */
export function widens(before: StartRule, after: StartRule): boolean {
  if (after.ways.length === 0) return false;
  return after.ways.some((way) => !before.ways.includes(way)) || after.perDay > before.perDay
    || (after.ways.includes("order") && before.orders === "keepers" && after.orders === "users");
}

/** Whether the rule takes this start. `keeps`: the person edits or operates the bot now. That whoever orders may use the
 * bot is for who asks to see to. */
export const permits = (rule: StartRule, origin: StartOrigin | null, keeps: (person: string) => boolean): boolean =>
  origin !== null && rule.ways.includes(origin.way) && (origin.way !== "order" || rule.orders === "users" || keeps(origin.person));

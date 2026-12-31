// The links between agents as the web reads them (GET /api/agent-links, 2026-12-13-14) and the words of one row.
import { useCallback, useEffect, useState } from "react";

import { useIdentity } from "@/identity/use-identity";
import { api } from "@/state/api";
import type { LocaleKey } from "@/locales";
import type { LinkView, LinkViewEnd, LinkViews, OutsideEntry } from "../../shared/agent-link-view";
import { intlLocale, t } from "./i18n";
import { relativeTime } from "./memory";

export interface AgentLinksState {
  links: LinkView[];
  outside?: OutsideEntry[];
  settings?: LinkViews["settings"];
  status: "off" | "loading" | "ready" | "failed";
  reload(): void;
  /** Reads again without emptying what is on screen, after a change. */
  refresh(): Promise<void>;
}

/** Only a server with accounts has links; `wanted` false asks nothing. */
export function useAgentLinks(wanted = true): AgentLinksState {
  const on = useIdentity().status === "server" && wanted;
  const [state, setState] = useState<Pick<AgentLinksState, "links" | "status" | "settings" | "outside">>({ links: [], status: "loading" });
  const load = useCallback(async () => {
    try {
      const { links, settings, outside } = await api<LinkViews>("/api/agent-links");
      setState({ links, settings, outside, status: "ready" });
    } catch {
      setState({ links: [], status: "failed" });
    }
  }, []);
  useEffect(() => { if (on) void load(); }, [on, load]);
  const reload = useCallback(() => { setState({ links: [], status: "loading" }); void load(); }, [load]);
  return on ? { ...state, reload, refresh: load } : { links: [], status: "off", reload, refresh: load };
}

/** The links one bot's panel shows: the person's own, on their own agent; on a shared bot, those it is an end of. */
export function linksOfBot(links: readonly LinkView[], bot: { id: string }, ownAgent: boolean): LinkView[] {
  // A person's own agent also asks through the links of the groups they are in.
  const at = (end: LinkViewEnd) => (ownAgent ? (end.kind === "person" && end.mine) || end.member === true : end.botId === bot.id);
  return links.filter((link) => link.side === "mine" && (at(link.from) || at(link.to)));
}

/** Whether a bot's panel, simple or Advanced, offers its Links page: there is a link to see, or who manages a shared
 * bot may choose who asks it. */
export const offersBotLinks = (state: AgentLinksState, bot: { defaultBot?: unknown }, manages: boolean | null): boolean =>
  state.links.length + (state.outside?.length ?? 0) > 0 || (manages === true && !bot.defaultBot && state.status === "ready");

const GROUP = { people: "agentLinks.group", "bots-coordinator": "agentLinks.groupCoordinator", "bots-all": "agentLinks.groupAllBots" } as const;

export const endName = (end: LinkViewEnd): string =>
  end.kind === "group" ? t(GROUP[end.scope ?? "people"], { name: end.name }) : end.kind === "person" && end.mine ? t("agentLinks.you") : end.name;

export function standingWords({ standing }: LinkView): string {
  if (standing.status === "pending") return t(standing.reason === "awaiting-admin" ? "agentLinks.standing.awaitingAdmin" : "agentLinks.standing.awaitingGrant");
  if (standing.status === "paused") {
    const reasons = { paused: "agentLinks.standing.paused", policy: "agentLinks.standing.pausedPolicy", "no-coordinator": "agentLinks.standing.pausedCoordinator", "no-group": "agentLinks.standing.pausedGroup", grantor: "agentLinks.standing.pausedGrantor", personal: "agentLinks.standing.pausedPersonal" } as const;
    return t(reasons[standing.reason]);
  }
  return t(standing.status === "expired" ? "agentLinks.standing.expired" : "agentLinks.standing.active");
}

const APPS: Record<string, LocaleKey> = { googlecalendar: "agentLinks.app.googlecalendar", gmail: "agentLinks.app.gmail", memory: "agentLinks.app.memory" };

/** What the link lets and what happened on it, one line. */
export function linkFactsLine(link: LinkView): string {
  const parts = [...(link.administration ? [t("agentLinks.administration")] : []), t("agentLinks.can", { list: link.can.map((ability) => t(`agentLinks.can.${ability}` as const)).join(", ") })];
  if (link.reads.length) parts.push(t("agentLinks.reads", { list: link.reads.map((app) => (APPS[app] ? t(APPS[app]) : app)).join(", ") }));
  if (link.writes) {
    parts.push(t("agentLinks.writes", { list: link.writes.actions.map((action) => t(`agentLinks.writes.${action}` as const)).join(", ") }));
    if (link.writes.recipients.length) parts.push(t("agentLinks.writesTo", { list: link.writes.recipients.join(", ") }));
    parts.push(t("agentLinks.writesChange"));
  }
  parts.push(link.rounds === 1 ? t("agentLinks.rounds.one") : t("agentLinks.rounds.other", { count: link.rounds }));
  if (link.expiresAt !== null) parts.push(t("agentLinks.until", { date: new Date(link.expiresAt).toLocaleDateString(intlLocale(), { month: "short", day: "numeric" }) }));
  if (link.lastUsedAt !== undefined) parts.push(t("agentLinks.lastUsed", { when: relativeTime(link.lastUsedAt) }));
  if (link.refusals) {
    const when = relativeTime(link.refusals.lastAt);
    parts.push(link.refusals.count === 1 ? t("agentLinks.refused.one", { when }) : t("agentLinks.refused.other", { count: link.refusals.count, when }));
    if (link.refusals.tool) parts.push(t("agentLinks.refusedTool", { tool: link.refusals.tool }));
  }
  if (link.running) {
    const at = new Date(link.running.since), time = { hour: "numeric", minute: "2-digit" } as const;
    const since = at.toDateString() === new Date().toDateString() ? at.toLocaleTimeString(intlLocale(), time) : at.toLocaleString(intlLocale(), { month: "short", day: "numeric", ...time });
    parts.push(link.running.count === 1 ? t("agentLinks.running.one", { when: since }) : t("agentLinks.running.other", { count: link.running.count, when: since }));
  }
  // A whole sentence with its period, so it closes the line.
  if (link.noReader) parts.push(t("agentLinks.noReader", { to: link.to.name }));
  return parts.join(" · ");
}

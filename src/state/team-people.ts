// The people, for "Reports to": who a bot can report to, which of them is this person, and whether this person may
// change who a bot reports to (who manages bots, or the person it reports to now). On a Team Cloud and in server mode;
// null anywhere else.
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { botOwner, nameFromEmail } from "../../shared/bot-owner";
import { mentionablePeople } from "../../shared/person-mention";
import type { PersonPresence } from "../../shared/team-presence";
import type { NeedsYouItem } from "../../shared/today";
import { api } from "./api";
import { usePerPerson } from "./per-person";
import { currentIdentity, useIdentity } from "@/identity/use-identity";
import { serverDenies } from "@/lib/use-permission";
import { teamOfConfig } from "./team-chats";
import { openAsksOf } from "@/lib/bot-unread";
import { readSessionState } from "@/lib/session";

/** `pictureUrl`: their picture, served to the team's members only; absent when they have none. `here`: whether they are
 * here now (shared/team-presence.ts). `managesBots`: server mode, told only to who manages bots too. */
export interface TeamPerson extends PersonPresence { email: string; name: string; role: string; you?: true; pictureUrl?: string; key?: string; managesBots?: true }
/** `presence`: the server says who is here; an older one does not, and nothing about it shows. `perPerson`: the server
 * mode's people, named by `key`. */
export interface TeamPeople { people: TeamPerson[]; me: TeamPerson | null; admin: boolean; needsYou: NeedsYouItem[]; presence?: boolean; perPerson?: true }

/** How a bot's owner and access name this person, ready to compare with `botOwner`: their key in server mode, else
 * their address. */
export const personId = (person: { email: string; key?: string }): string => person.key ?? person.email.toLowerCase();
/** Whether two names (a key or an address) are the same person's. A key keeps its case; comparing without it keeps this
 * working whether the shared helpers keep a key as it is or lowercase it. */
export const sameId = (a: string, b: string): boolean => a === b || a.toLowerCase() === b.toLowerCase();

let snapshot: TeamPeople | null = null;
const listeners = new Set<() => void>();
/** The people on screen; null anywhere but a team's Cloud. */
export function setTeamPeople(next: TeamPeople | null): void {
  snapshot = next;
  for (const listener of listeners) listener();
}
const publish = setTeamPeople;

export function currentTeamPeople(): TeamPeople | null {
  return snapshot;
}

export function useTeamPeople(): TeamPeople | null {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, () => snapshot, () => snapshot);
}

/** The people of a Team Cloud alone, for what server mode does not have; null there. */
export function useCloudTeamPeople(): TeamPeople | null {
  const team = useTeamPeople();
  return team?.perPerson ? null : team;
}

/** On a Team Cloud: the teammates the @ list offers (everyone but this person) and each name that tags someone on the
 * team, this person included. */
export function useTeammates(): { people: TeamPerson[]; peers: Array<{ name: string; person: true }> } {
  const team = useTeamPeople();
  return useMemo(() => {
    const everyone = team?.people ?? [];
    const peers = mentionablePeople(everyone.map((person) => ({ key: person.email, name: person.name })))
      .flatMap((person) => person.names.map((name) => ({ name, person: true as const })));
    return { people: everyone.filter((person) => !person.you), peers };
  }, [team?.people]);
}

/** A person's picture: theirs as given, else the team's for that address (a person a message names). */
export function pictureOf(person: Pick<TeamPerson, "email" | "pictureUrl">, team: Pick<TeamPeople, "people"> | null): string | undefined {
  return person.pictureUrl ?? team?.people.find((known) => known.email === person.email)?.pictureUrl;
}

/** The person a bot reports to, as the picker names them; null for a bot nobody owns. */
export function ownerOf(bot: { createdBy?: string; reportsTo?: string }, team: Pick<TeamPeople, "people" | "perPerson"> | null): TeamPerson | null {
  const owner = botOwner(bot);
  if (!owner) return null;
  const known = team?.people.find((person) => sameId(personId(person), owner));
  // A key names nobody by itself: someone who is no longer listed stays unnamed.
  return known ?? (team?.perPerson ? null : { email: owner, name: nameFromEmail(owner), role: "member" });
}

/** The person every bot in a department reports to, when they all report to one person. */
export function departmentOwner(bots: ReadonlyArray<{ createdBy?: string; reportsTo?: string }>, team: TeamPeople | null): TeamPerson | null {
  if (!team || bots.length === 0) return null;
  const owners = bots.map((bot) => ownerOf(bot, team));
  const first = owners[0];
  return first && owners.every((owner) => owner && sameId(personId(owner), personId(first))) ? first : null;
}

/** A teammate's DmzBot named for its person ("DmzBot · Ada"); any other bot, and the viewer's own DmzBot, by its name. */
export function teamBotName(bot: { name: string; defaultBot?: { person?: string } }, team: Pick<TeamPeople, "people" | "me" | "perPerson"> | null): string {
  const person = bot.defaultBot?.person?.trim().toLowerCase();
  if (!person || !team || (team.me && sameId(personId(team.me), person))) return bot.name;
  const owner = team.people.find((candidate) => sameId(personId(candidate), person));
  if (!owner && team.perPerson) return bot.name;
  return `${bot.name} · ${owner?.name || nameFromEmail(person)}`;
}

/** The bots a person may set a routine up for: on a team only the ones they can chat with, never a teammate's own
 * DmzBot (`keep`: the bot a routine being changed already has); anywhere else every bot shown. */
export function schedulableBots<T extends { id: string; hidden?: boolean; yourAccess?: string; defaultBot?: { person?: string } }>(bots: readonly T[], team: Pick<TeamPeople, "me"> | null, keep?: string): T[] {
  const me = team?.me ? personId(team.me) : undefined;
  return bots.filter((bot) => bot.id === keep || (!bot.hidden && (!team || ((bot.yourAccess === undefined || bot.yourAccess === "chat" || bot.yourAccess === "edit")
    && (!bot.defaultBot?.person || (me !== undefined && sameId(bot.defaultBot.person.trim(), me)))))));
}

/** Whether this person may rename a bot: anyone off a team; on one an admin, whoever can edit it, and a person their own
 * DmzBot. */
export function mayRename(bot: { yourAccess?: string; defaultBot?: { person?: string } | null }, team: Pick<TeamPeople, "admin" | "me"> | null): boolean {
  if (!team || team.admin || bot.yourAccess === "edit") return true;
  const person = bot.defaultBot?.person?.trim().toLowerCase();
  return Boolean(person && team.me) && sameId(person!, personId(team.me!));
}

/** Whether the Chief of Staff choice is offered for a bot: always off a team; on one, to its admins, and never for a
 * person's own DmzBot, which reaches no bot everyone sees. */
export function offersChief(bot: { defaultBot?: unknown }, team: Pick<TeamPeople, "admin"> | null): boolean {
  return !team || (team.admin && !bot.defaultBot);
}

export function mayChangeOwner(bot: { createdBy?: string; reportsTo?: string; defaultBot?: { person?: string } }, team: TeamPeople | null): boolean {
  return Boolean(team && !bot.defaultBot?.person && (team.admin || (team.me && sameId(botOwner(bot) ?? "", personId(team.me)))));
}

/** Server mode: Delete on a person's own bot, without bots.manage. The server says so when others' use keeps it. */
export function offersOwnDelete(bot: { createdBy?: string; reportsTo?: string; defaultBot?: object }, team: Pick<TeamPeople, "me" | "perPerson"> | null): boolean {
  return Boolean(team?.perPerson && team.me && !bot.defaultBot && sameId(botOwner(bot) ?? "", personId(team.me)));
}

/** Who a card in this conversation is asking: the bot's owner in a shared chat; nobody named in a private one, which is
 * the person's own. */
export function askingWhom(bot: { createdBy?: string; reportsTo?: string }, task: { private?: boolean } | undefined, team: TeamPeople | null): TeamPerson | null {
  if (!team || task?.private) return null;
  return ownerOf(bot, team);
}

async function loadPeople(): Promise<Omit<TeamPeople, "admin" | "needsYou">> {
  const answer = await api<{ people?: TeamPerson[] }>("/api/team/people", { background: true });
  const listed = Array.isArray(answer?.people) ? answer.people : [];
  const identity = currentIdentity();
  const presence = listed.some((person) => typeof person.here === "boolean");
  if (identity.status !== "server") return { people: listed, me: listed.find((person) => person.you) ?? null, presence };
  // Server mode does not say who is signed in: that comes from /api/identity/me.
  const address = identity.me.person.email.trim().toLowerCase();
  const people = listed.map((person): TeamPerson => ({ ...person, role: "member", ...(person.email.toLowerCase() === address ? { you: true as const } : {}) }));
  return { people, me: people.find((person) => person.you) ?? null, presence, perPerson: true as const };
}
const adminOf = (session: Awaited<ReturnType<typeof readSessionState>>) => {
  // In server mode managing is a permission, never the session's scope.
  if (currentIdentity().status === "server") return !serverDenies("bots.manage");
  return session.kind === "session" ? session.scopes.includes("admin") : session.kind === "loopback";
};
async function loadNeedsYou(): Promise<NeedsYouItem[]> {
  const answer = await api<{ items?: NeedsYouItem[] }>("/api/needs-you", { background: true });
  return Array.isArray(answer?.items) ? answer.items : [];
}

let refreshTimer: ReturnType<typeof setTimeout> | null = null;
/** Something a bot asks may have changed: this person's Needs you catches up shortly, once. */
export function refreshNeedsYou(): void {
  if (!snapshot || refreshTimer) return;
  refreshTimer = setTimeout(() => {
    refreshTimer = null;
    void loadNeedsYou().then((needsYou) => { if (snapshot) publish({ ...snapshot, needsYou }); }).catch(() => {});
  }, 800);
}

type VersionedBot = { id: string; reportsTo?: string; activity?: string; tasks?: ReadonlyArray<{ activity?: string; unread?: boolean; openAsks?: number }> };
/** Changes whenever something may have reached or left this person's Needs you: an owner, a bot's work, a conversation
 * read or not, an ask in their inbox answered or closed, a notification. */
export function needsYouVersion(bots: readonly VersionedBot[], groups: ReadonlyArray<{ unread?: boolean }>, notifications: ReadonlyArray<{ read: boolean }>): string {
  const bot = (one: VersionedBot) => `${one.id}:${one.reportsTo ?? ""}:${one.activity ?? ""}:${(one.tasks ?? []).filter((task) => task.activity === "waiting-on-you").length}:${(one.tasks ?? []).filter((task) => task.unread).length}:${openAsksOf(one)}`;
  return `${bots.map(bot).join("|")}|${groups.filter((group) => group.unread).length}|${notifications.length}:${notifications.filter((entry) => !entry.read).length}`;
}

let peopleTimer: ReturnType<typeof setTimeout> | null = null;
/** Someone's name or picture may have changed (every config frame follows a profile save): the people catch up
 * shortly, once. */
function refreshPeople(): void {
  if (!snapshot || peopleTimer) return;
  peopleTimer = setTimeout(() => {
    peopleTimer = null;
    void loadPeople().then((people) => { if (snapshot) publish({ ...snapshot, ...people }); }).catch(() => {});
  }, 800);
}

/** Someone joined, left or changed role (theirs or this person's own): the people and this session's role again. */
export function reloadTeamPeople(): void {
  if (!snapshot) return;
  void Promise.all([loadPeople(), readSessionState()]).then(([people, session]) => {
    if (snapshot) publish({ ...snapshot, ...people, admin: adminOf(session) });
  }).catch(() => {});
}

/** Whether the people are on their way, or could not be read. */
export type TeamPeopleStatus = "loading" | "failed" | "ready";
let status: TeamPeopleStatus = "ready";
const statusListeners = new Set<() => void>();
function setStatus(next: TeamPeopleStatus): void {
  status = next;
  for (const listener of statusListeners) listener();
}
export function useTeamPeopleStatus(): TeamPeopleStatus {
  return useSyncExternalStore((listener) => {
    statusListeners.add(listener);
    return () => statusListeners.delete(listener);
  }, () => status, () => status);
}

let generation = 0;
function loadTeam(): void {
  const mine = ++generation;
  setStatus("loading");
  void Promise.all([loadPeople(), readSessionState(), loadNeedsYou()]).then(([people, session, needsYou]) => {
    if (mine !== generation) return;
    publish({ ...people, admin: adminOf(session), needsYou });
    setStatus("ready");
  }).catch(() => { if (mine === generation) setStatus("failed"); });
}
/** The people could not be read: try again. */
export const retryTeamPeople = loadTeam;

/** Keeps the people and this person's Needs you in step with the page's server; nothing off a team and in the local
 * mode. */
export function useTeamPeopleLoader(config: unknown, botsVersion: unknown) {
  const perPerson = usePerPerson(), identity = useIdentity();
  const manages = identity.status === "server" && identity.me.permissions.includes("bots.manage");
  const teamId = teamOfConfig(config)?.id ?? (perPerson ? "server" : null);
  useEffect(() => {
    if (!teamId) { generation += 1; publish(null); setStatus("ready"); return; }
    loadTeam();
    return () => { generation += 1; };
  }, [teamId, manages]);
  useEffect(() => { if (teamId) refreshNeedsYou(); }, [teamId, botsVersion]);
  useEffect(() => { if (teamId) refreshPeople(); }, [teamId, config]);
}

/** After an owner changed here: the people list stays, Needs you catches up. */
export function ownerChanged(): void {
  refreshNeedsYou();
}

import { accessFromVisibility, entryMatches, higherLevel, type BotAccess, type BotAccessLevel, type GrantedLevel } from "../../../shared/bot-access";
import { t } from "@/lib/i18n";
import { api, type Bot } from "@/state/store";
import { sameId, type TeamPeople, type TeamPerson } from "@/state/team-people";

/** The sharing this copy of the bot carries; an admin's copy from an older server carries only its visibility. */
export function accessOfBot(bot: Pick<Bot, "access" | "visibility">): BotAccess {
  return bot.access ?? accessFromVisibility(bot.visibility);
}

/** What the sharing gives one person besides `everyone`, matched as the server does: by their key or address, or by an
 * `@domain` entry. The level they have is the higher of this and `everyone` (server/bot-visibility.ts, memberLevel). */
export function ownLevel(access: BotAccess, id: string, email: string): BotAccessLevel {
  const address = email.trim().toLowerCase();
  return Object.entries(access.people)
    .filter(([entry]) => (entry.startsWith("@") ? entryMatches(entry, address) : sameId(entry, id)))
    .reduce<BotAccessLevel>((level, [, granted]) => higherLevel(level, granted), "none");
}

/** Whether this person may change the bot's sharing; off a team nobody shares a bot. */
export const canShare = (bot: Pick<Bot, "yourAccess">): boolean => bot.yourAccess === "edit";

/** The level a person gets when added; there is none to give when everyone already edits. */
export const levelWhenAdded = (everyone: BotAccessLevel): GrantedLevel | null => (everyone === "edit" ? null : "chat");

/** Admins and the owner can always edit, so they are never added; everyone else on the team not yet added can be. */
export function addablePeople(team: Pick<TeamPeople, "people">, access: BotAccess, owner: string | null, query: string): TeamPerson[] {
  const wanted = query.trim().toLowerCase();
  return team.people
    .filter((person) => person.role === "member" && person.email !== owner && !Object.hasOwn(access.people, person.email))
    .filter((person) => !wanted || person.name.toLowerCase().includes(wanted) || person.email.includes(wanted))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function withPerson(access: BotAccess, email: string, level: GrantedLevel | null): BotAccess {
  const people = { ...access.people };
  if (level) people[email] = level;
  else delete people[email];
  return { everyone: access.everyone, people };
}

export const personOf = (entry: string, team: Pick<TeamPeople, "people"> | null): TeamPerson | null => team?.people.find((person) => person.email === entry) ?? null;
export const nameOf = (entry: string, team: Pick<TeamPeople, "people"> | null): string => personOf(entry, team)?.name ?? entry;

export async function saveOwner(botId: string, email: string): Promise<Bot> {
  const answer = await api<{ bot: Bot }>(`/api/bots/${botId}/reports-to`, { method: "PUT", body: JSON.stringify({ email }) });
  return answer.bot;
}

/** `seen` is the sharing this one was made over: the server refuses it once that is not what it has. */
export async function saveAccess(botId: string, access: BotAccess, seen: BotAccess): Promise<Bot> {
  const answer = await api<{ bot: Bot }>(`/api/bots/${botId}/access`, { method: "PUT", body: JSON.stringify({ ...access, seen }) });
  return answer.bot;
}

export type AccessChange = (now: BotAccess) => BotAccess;

/** The sharing the server has now, which may not be what the screen last heard. */
export async function readAccess(botId: string): Promise<BotAccess> {
  const kept = (await api<{ bots: Bot[] }>("/api/bots?messages=0")).bots.find(({ id }) => id === botId);
  if (!kept) throw new Error(t("studio.field.gone"));
  return accessOfBot(kept);
}

/** Security: the route takes the whole list, so a change goes over what the server has now. Sending the screen's own copy
 * would give back what someone else took away since; a write between this reading and this writing is refused. */
export async function changeAccess(botId: string, change: AccessChange): Promise<{ before: BotAccess; after: BotAccess }> {
  const before = await readAccess(botId), after = change(before);
  await saveAccess(botId, after, before);
  return { before, after };
}

/** Takes back what one change did and nothing else: whatever was set again since stays. */
export const undoAccess = (botId: string, { before, after }: { before: BotAccess; after: BotAccess }) => changeAccess(botId, (now) => {
  const moved = [...new Set([...Object.keys(before.people), ...Object.keys(after.people)])]
    .filter((entry) => before.people[entry] !== after.people[entry] && now.people[entry] === after.people[entry]);
  return moved.reduce((access, entry) => withPerson(access, entry, before.people[entry] ?? null),
    { ...now, everyone: now.everyone === after.everyone ? before.everyone : now.everyone });
});

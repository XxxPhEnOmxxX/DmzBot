// The groups a channel is in, as the Studio shows them (2026-12-27-96). Security invariant: how each stands and what was
// decided, never what was written there; its name is written by someone outside, and goes as one short line.
import type { MessengerGroupView } from "../../shared/messengers.ts";
import type { MessengerGroups } from "../identity/messenger-groups.ts";

const NAME_MAX = 80;
export const groupTitle = (name: string | null): string | null => (name ?? "").replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim().slice(0, NAME_MAX) || null;

/** What the channels know of a group. */
export interface FoundGroup extends Pick<MessengerGroupView, "readsAll" | "writes" | "waiting" | "lastAt" | "leftWhileAuthorized" | "leaveOwed"> { id: string; name: string | null }

export interface GroupViewDeps {
  groups: Pick<MessengerGroups, "group">;
  found(channel: string): readonly FoundGroup[];
  /** The name of a person, by their id. */
  person(id: string): string | null;
}

/** `sees`: for a reader who does not manage the channel. Security: a name they may not see never leaves the server. */
export const groupViews = ({ groups, found, person }: GroupViewDeps) => (channel: string, sees?: (person: string) => boolean): MessengerGroupView[] => found(channel).flatMap(({ name, leftWhileAuthorized, ...known }) => {
  const group = groups.group(known.id);
  if (!group) return [];
  const { state, mode, bots, tools, responsible, initiativePausedAt, batch, revision, readsSince } = group;
  // Only that it waits, never since when it reads: nothing is read or answered there until the group is told.
  const presenting = state === "active" && mode !== null && mode !== "called" && readsSince === null && known.readsAll !== false;
  const named = responsible === null ? null : person(responsible), unseen = named !== null && sees !== undefined && !sees(responsible!);
  return [{
    ...known, ...(state === "out" && leftWhileAuthorized ? { leftWhileAuthorized } : {}), name: groupTitle(name), state, mode, bots, tools: tools.map(({ bot, connection, mark }) => ({ bot, connection, mark })),
    responsible: unseen ? null : named, ...(unseen ? { hiddenResponsible: true as const } : {}), initiativePaused: initiativePausedAt !== null, batch, revision, ...(presenting ? { presenting: true as const } : {}),
  }];
});

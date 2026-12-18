// Who may delete a bot in server mode (2026-12-17-29): whoever holds bots.manage, and its owner while nobody else has
// anything with it. Security: the route gate lets any person reach the route (`ownerToo`), and this judges again right
// before the bot goes, so what another person starts meanwhile still keeps it. The refusal names and counts nobody.
// In doubt it refuses.
import { readdirSync } from "node:fs";
import { dirname } from "node:path";

import { botOwner } from "../../shared/bot-owner.ts";
import { audienceMember, type Audience, layerId, memberAudience } from "../audience.ts";
import { memoryJournalPending, readMemoryJournal } from "../memory-journal.ts";
import { personKey } from "../person-key.ts";
import { may, type RequestAuth } from "../request-auth.ts";
import type { Store } from "../store.ts";
import { userError } from "../user-errors.ts";
import { workspaceDir } from "../workspace.ts";
import { memberDeleteRefusal } from "./member-bots.ts";
import { linePersonKey } from "./thread-person.ts";

export interface BotDeleteRefusalDeps {
  perPerson: boolean;
  store(): Pick<Store, "bot" | "tasks" | "groups" | "messagesFor">;
  audienceOf(threadId: string): Audience;
  /** The active people who see this room now. */
  roomViewers(groupId: string): readonly string[];
  routines(): readonly { id: string; botId?: string; createdBy?: string }[];
  /** Whom a routine runs for now. */
  routineHome(id: string): string | null;
  webhooks(): readonly { botId?: string; createdBy?: string }[];
}

export function createBotDeleteRefusal(deps: BotDeleteRefusalDeps) {
  /** Whether anyone but `owner` has something with this bot that deleting it would end. */
  function usedByOthers(botId: string, owner: string): boolean {
    const store = deps.store();
    const another = (person: string | null | undefined) => Boolean(person) && person !== owner;
    const lines = (threadId: string) => store.messagesFor(threadId).filter((line) => line.role === "user");
    const wrote = (threadId: string) => lines(threadId).some((line) => another(linePersonKey(line)));

    const bot = store.bot(botId)!;
    // A conversation of another person's, empty or not; and another's line in one everybody reads.
    const threads = new Set([bot.threadId, ...store.tasks(botId).map((task) => task.threadId)]);
    if ([...threads].some((threadId) => another(audienceMember(deps.audienceOf(threadId))) || wrote(threadId))) return true;

    const rooms = store.groups.filter((group) => !group.dm && group.memberIds.includes(botId));
    for (const group of rooms) {
      const inRoom = [...new Set([group.threadId, ...(group.tasks ?? []).map((task) => task.threadId)])];
      const othersWrote = inRoom.some(wrote);
      // A department's or the company's room holds every bot by itself: it counts once this one has spoken in it.
      if (group.defaultKind) {
        if (othersWrote && inRoom.some((threadId) => store.messagesFor(threadId).some((line) => line.from?.botId === botId))) return true;
      } else if (group.createdBy !== owner || othersWrote || deps.roomViewers(group.id).some(another)) return true;
    }

    // A routine or a webhook whose writer is unknown is nobody's to lose without asking.
    if (deps.routines().some((routine) => routine.botId === botId
      && ![routine.createdBy, deps.routineHome(routine.id)].every((person) => person === undefined || person === null || person === owner))) return true;
    if (deps.webhooks().some((hook) => hook.botId === botId && hook.createdBy !== owner)) return true;

    // What the bot wrote down for another person, which outlives their conversations: a change already accepted counts
    // while its journal row is still on its way to the disk.
    const prefix = layerId(botId, memberAudience(""));
    let folders: string[] = [];
    try {
      folders = readdirSync(dirname(workspaceDir(botId)));
    } catch {}
    return folders.some((name) => name.startsWith(prefix) && name !== `${prefix}${owner}`
      && (memoryJournalPending(name) || readMemoryJournal(name, 1).length > 0));
  }

  return function deleteRefusal(auth: RequestAuth, botId: string): { error: string } | null {
    const lacking = memberDeleteRefusal(auth);
    if (!lacking) return null;
    if (!deps.perPerson || auth.kind !== "session" || may(auth, "bots.manage")) return { error: lacking };
    const bot = deps.store().bot(botId);
    const me = personKey(auth.session);
    if (!bot || botOwner(bot) !== me) return { error: lacking };
    return usedByOthers(botId, me) ? userError("serverError.bot.usedByOthers") : null;
  };
}

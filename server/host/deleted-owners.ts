// Server mode: whose a conversation or room was, decided before it is deleted (2026-12-16-08). A deleted conversation
// has no audience any more, and without this its own person is refused too: the computer they took through it, the
// routine made in it, the word that it is gone. This grants no reading: a member still sees no conversation that no bot
// or room holds. It only stops refusing the person it was already private to. Nothing here makes a deleted conversation
// live again: memory, search and summaries ask the conversation's own records, which the delete removed.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { writeFileAtomic } from "../atomic.ts";
import { BOT_MANAGERS_KEY, memberAudience } from "../audience.ts";
import type { ThreadAudiences } from "../bot-visibility.ts";
import type { Store } from "../store.ts";

/** The newest deleted conversations whose person is kept; an older one is nobody's, as it was before. */
export const KEPT_CONVERSATIONS = 10_000;
const CONVERSATIONS_FILE = "deleted-conversations.json";
/** Ids only: each deleted room that still has a routine, and the people who saw it when it went. */
const ROOMS_FILE = "deleted-rooms.json";

export interface DeletedOwnersDeps {
  dataDir: string;
  /** The key a conversation nobody reads is private to (audience.ts). */
  nobody: string;
  /** The person a conversation is private to now, else null. */
  privateTo(threadId: string): string | null;
  roomOf(threadId: string): string | undefined;
  roomExists(groupId: string): boolean;
  hasRoutine(groupId: string): boolean;
  /** The active people who see this room now. */
  roomViewers(groupId: string): string[];
  isActive(person: string): boolean;
  kept?: number;
}

function readRecord<T>(file: string, valid: (value: unknown) => value is T): Map<string, T> {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (parsed && typeof parsed === "object") return new Map(Object.entries(parsed).filter((entry): entry is [string, T] => valid(entry[1])));
  } catch (error) {
    // Unreadable or damaged: nobody's, which refuses more, never less.
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.warn(`deleted owners: cannot read ${file}: ${error instanceof Error ? error.message : String(error)}`);
  }
  return new Map();
}

export function createDeletedOwners(deps: DeletedOwnersDeps) {
  const most = deps.kept ?? KEPT_CONVERSATIONS;
  const threadsFile = join(deps.dataDir, CONVERSATIONS_FILE), roomsFile = join(deps.dataDir, ROOMS_FILE);
  const threads = readRecord(threadsFile, (value): value is string => typeof value === "string");
  const rooms = readRecord(roomsFile, (value): value is string[] => Array.isArray(value) && value.every((one) => typeof one === "string"));
  /** Decided before a delete, kept only once the delete happens. */
  const goingThreads = new Map<string, string>(), goingRooms = new Map<string, string[]>();
  const pending = new Set<string>();

  const save = (file: string, record: ReadonlyMap<string, unknown>): void => {
    if (pending.has(file)) return;
    pending.add(file);
    // Once per tick: a delete of many conversations writes the file once.
    setImmediate(() => {
      pending.delete(file);
      try {
        writeFileAtomic(file, JSON.stringify(Object.fromEntries(record)) + "\n", { mode: 0o600 });
      } catch (error) {
        console.warn(`deleted owners: could not save ${file}: ${error instanceof Error ? error.message : String(error)}`);
      }
    });
  };

  const note = (threadId: string): void => {
    const room = deps.roomOf(threadId);
    if (room) {
      if (deps.hasRoutine(room)) goingRooms.set(room, deps.roomViewers(room));
      return;
    }
    const person = deps.privateTo(threadId);
    if (person && person !== deps.nobody && person !== BOT_MANAGERS_KEY) goingThreads.set(threadId, person);
  };

  const threadGone = (threadId: string): void => {
    const person = goingThreads.get(threadId);
    goingThreads.delete(threadId);
    // A room's conversation was never a person's (note); one of a whole deleted bot is kept too, so the person who made it
    // still reads its audit lines (2026-12-18-07). The newest `most` are kept, as before.
    if (!person) return;
    threads.set(threadId, person);
    while (threads.size > most) threads.delete(threads.keys().next().value!);
    save(threadsFile, threads);
  };

  /** Who still has a deleted room's routines. The one place that says so: when routines record their author
   * (2026-12-14-28), the author decides here. */
  const keepsRoom = (groupId: string, person: string | null): boolean =>
    person !== null && !deps.roomExists(groupId) && deps.isActive(person) && (rooms.get(groupId)?.includes(person) ?? false);

  return {
    /** The person a deleted conversation was private to. */
    personOf: (threadId: string): string | null => threads.get(threadId) ?? null,
    /** The visibility rule's audiences, told of what was deleted. */
    audiences<T extends ThreadAudiences>(base: T): T {
      return {
        ...base,
        of: (threadId: string) => { const person = threads.get(threadId); return person ? memberAudience(person) : base.of(threadId); },
        roomGone: (groupId: string) => keepsRoom(groupId, base.person),
      };
    },
    /** A routine was deleted: a room with none left is forgotten. */
    routineDeleted(): void {
      let changed = false;
      for (const groupId of rooms.keys()) if (!deps.hasRoutine(groupId)) changed = rooms.delete(groupId);
      if (changed) save(roomsFile, rooms);
    },
    /** Hears the store's deletions; `threadsGoing` is called before each, while the conversation still has its records. */
    install(store: Pick<Store, "threadsGoing" | "onChange">): void {
      const before = store.threadsGoing;
      store.threadsGoing = (threadIds) => {
        before(threadIds);
        for (const threadId of new Set(threadIds)) {
          try {
            note(threadId);
          } catch (error) {
            console.warn(`deleted owners: ${threadId}: ${error instanceof Error ? error.message : String(error)}`);
          }
        }
      };
      store.onChange((change) => {
        if (change.type === "thread.deleted" && change.threadId) threadGone(change.threadId);
        else if (change.type === "group.deleted" && change.groupId) {
          const people = goingRooms.get(change.groupId);
          goingRooms.delete(change.groupId);
          if (!people?.length) return;
          rooms.set(change.groupId, people);
          save(roomsFile, rooms);
        }
      });
    },
  };
}

// A Team Cloud's routines, and a server's (ADR 0011, item 2.1), and the audience rule: the person whose private chat a routine
// lives in (routine-home.ts), whether a bot's turn may know of it, who its runs and results chats are opened as (its
// person's for a private one, the team's for one of a shared place, whoever made it), what a person may point it at,
// and what happens to a leaver's routines (team-member-left.ts). Without `team`, a server has the home and what follows
// from it, and nothing else of a team's.
import { basename } from "node:path";

import { RESULTS_JUST_ME } from "../../shared/routines.ts";
import { automationForViewer, routineForViewer, routineRunVisible, type RoutineRef, type VisibleSet } from "../bot-visibility.ts";
import { isOwnResultsChat } from "../automation-destinations.ts";
import type { createCloudRoutineAuthors } from "../cloud-lending.ts";
import { CLOUD_NOBODY_KEY, CLOUD_OUTSIDE_KEY } from "../cloud-sharing.ts";
import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { routineHome, type RoutineHomeDeps, type RoutinePlace } from "../routine-home.ts";
import { heldRoutineOf } from "../routine-list.ts";
import type { Routine, RoutineManager } from "../routines.ts";
import type { TaskRecord } from "../store.ts";
import { NO_SUCH_TRIGGER } from "../trigger-tools.ts";

export { NO_SUCH_TRIGGER };

type RunRef = RoutineRef & { threadId?: string; resultsThreadId?: string; sourceThreadId?: string };

export interface TeamRoutinesDeps extends RoutineHomeDeps {
  team: boolean;
  /** Server mode: the person's name, to say whose instructions a summary leaves out. */
  nameOf?(person: string): string | null | undefined;
  /** Server mode: the webhook or app trigger with this id. */
  automation?(id: string): { createdBy?: string; groupId?: string } | undefined;
  /** index.ts's routines, made after this host. */
  routines(): Pick<RoutineManager, "listRoutines" | "update" | "removeForBot"> | null;
  /** A room's own conversation; undefined when the room is gone. */
  roomThread(groupId: string): string | undefined;
  /** For a turn nobody's conversation is behind: whether all who read the first conversation may read the second. */
  readsThread(from: string, other: string): boolean;
  /** Server mode: what this person sees, or nobody in particular. */
  viewOf?(person: string | null): VisibleSet;
  authors: Pick<ReturnType<typeof createCloudRoutineAuthors>, "forget" | "wrote" | "writer" | "remove"> | null;
  /** Runs `work` with `writer` as whoever opens the chats it makes (index.ts's withRoutineWriter). */
  withWriter<T>(writer: string, work: () => T): T;
  tasks(botId: string): ReadonlyArray<Pick<TaskRecord, "threadId" | "title" | "askedAt" | "routineRunId">>;
  /** A new conversation with the bot, opened by (private to) this person. */
  openChat(botId: string, title: string, person: string): string | undefined;
  /** Off a team: why this session may not point a routine's results at this conversation (a Cloud home's rule). */
  threadRefusal(auth: RequestAuth, threadId: string): string | null;
}

export function createTeamRoutines(deps: TeamRoutinesDeps) {
  /** The person whose private chat a routine lives in; null for one of a shared place. */
  const home = (routine: RoutinePlace): string | null => routineHome(routine, deps);
  /** Security invariant (ADR 0011): a turn in a person's conversation reads what that person reads on the page; a turn
   * nobody's conversation is behind (a room's) reads only what its own readers all may. */
  const view = (person: string | null): VisibleSet => deps.viewOf!(person);
  const turnReads = (threadId: string, other: string): boolean => {
    const at = deps.privateTo(threadId);
    return at !== null ? !view(at).hides(other) : deps.readsThread(threadId, other);
  };
  /** A room's automation is read, changed and deleted only by a turn that reads the room. A deleted room is read by
   * nobody; its author still reaches it, to remove it. */
  const roomRead = (groupId: string, createdBy: string | undefined, threadId: string): boolean => {
    const at = deps.privateTo(threadId), room = deps.roomThread(groupId);
    if (room === undefined) return createdBy !== undefined && createdBy === at;
    return at !== null ? view(at).group(groupId) : deps.readsThread(threadId, room);
  };
  /** A turn's bot tools know a routine its person sees at least in summary (ADR 0027). A turn with nobody behind it (a
   * room's, say) reaches the rooms' own and those with no author. */
  const inTurn = (routine: RoutinePlace & { createdBy?: string; groupId?: string }, threadId: string): boolean => {
    if (routine.groupId && !roomRead(routine.groupId, routine.createdBy, threadId)) return false;
    const at = deps.privateTo(threadId);
    if (at !== null && deps.viewOf) return Boolean(routine.groupId && routine.createdBy === at) || view(at).automationLevel(routine as RoutineRef) !== "none";
    // Nobody to ask for: only the person's own and what has no author, where it lives.
    const person = home(routine), author = routine.groupId ? undefined : routine.createdBy;
    return (author !== undefined && author === at) || ((person === null || person === at) && author === undefined);
  };
  /** The same for a webhook or app trigger. */
  const automationInTurn = (item: RoutineRef, threadId: string): boolean => {
    if (item.groupId) return roomRead(item.groupId as string, item.createdBy as string | undefined, threadId);
    const at = deps.privateTo(threadId);
    return at !== null && deps.viewOf ? view(at).automationLevel(item) !== "none" : !item.createdBy || item.createdBy === at;
  };
  /** Whether this turn's person sees it whole, so a receipt may repeat what it says. */
  const seesWhole = (item: RoutineRef, threadId: string): boolean => {
    if (item.groupId) return true;
    const at = deps.privateTo(threadId);
    return at !== null && deps.viewOf ? view(at).automationLevel(item) === "full" : !item.createdBy || item.createdBy === at;
  };
  /** What a turn is told about the automations it knows: of a run, only one of conversations it reads, and of another
   * person's item, nothing that is its author's alone (bot-visibility.ts). */
  /** A summary also says whose it is, by name. */
  const named = <T extends object>(item: T): T => {
    const { contentHidden, createdBy } = item as { contentHidden?: true; createdBy?: unknown };
    return contentHidden && typeof createdBy === "string" ? { ...item, authorName: deps.nameOf?.(createdBy) ?? undefined } : item;
  };
  const seenBy = (threadId: string) => {
    const visible = () => view(deps.privateTo(threadId));
    return {
      routine: <T extends Routine>(routine: T): T => named(routineForViewer(routine, visible())),
      automation: <T extends RoutineRef>(item: T): T => named(automationForViewer(item, visible())),
      run: (run: RunRef): boolean => {
        const at = [run.threadId, run.resultsThreadId, run.sourceThreadId].filter((id): id is string => Boolean(id));
        if (!at.every((id) => turnReads(threadId, id))) return false;
        return Boolean(run.threadId) || !visible().anothersRoutine(run);
      },
    };
  };
  /** A routine whose writer left runs as `to`'s (a person key; null: nobody's, whose asks go to the Admins), and stops
   * reporting into a chat of the person who left. */
  const hand = (id: string, left: string, to: string | null): void => {
    const writer = to ?? CLOUD_NOBODY_KEY;
    deps.authors?.forget(id);
    deps.authors?.wrote(id, writer);
    const routine = heldRoutineOf(deps.routines(), id);
    if (routine?.resultsThreadId && deps.privateTo(routine.resultsThreadId) === left) deps.withWriter(writer, () => deps.routines()!.update(id, { resultsThreadId: null }));
  };
  const field = (body: unknown, key: "botId" | "resultsThreadId" | "name" | "target"): unknown => (body && typeof body === "object" ? (body as Record<string, unknown>)[key] : undefined);
  /** Whom this turn may tell the follow-up of this automation to, or null: in summary only how many, and `sees` says
   * which runs their lists already show. */
  const follows = (threadId: string, item: RoutineRef) => {
    const at = deps.privateTo(threadId);
    if (at === null || !deps.viewOf) return null;
    const seen = view(at), level = seen.automationLevel(item);
    return level === "none" ? null : { person: at, summary: level === "summary", sees: (run: Parameters<typeof routineRunVisible>[0]) => routineRunVisible(run, seen) };
  };
  return {
    home,
    follows,
    /** Whose a routine is to change without editing its bot: its author's, and a room's or one with no author, its
     * home's (server mode). */
    writerOf(id: string): string | null {
      const routine = heldRoutineOf(deps.routines(), id);
      if (!routine) return null;
      return (routine.groupId ? undefined : routine.createdBy) ?? home(routine);
    },
    /** The home of the routine with this id. */
    homeOf(id: string): string | null {
      const routine = heldRoutineOf(deps.routines(), id);
      return routine ? home(routine) : null;
    },
    inTurn,
    automationInTurn,
    seesWhole,
    seenBy,
    /** On a team, who a routine's chats are opened as: its person for a private one; the team (nobody, or outside work)
     * for one of a shared place, whoever made it, so everyone who reads that place reads its runs. On a server only a
     * private one has an opener: another's chats are the bot's owner's (conversation-person.ts). Null for a routine that is not in a private chat. */
    opener(routine: RoutinePlace & { id: string }): string | null {
      if (!deps.team) return home(routine);
      return home(routine) ?? (deps.authors?.writer(routine.id) === CLOUD_OUTSIDE_KEY ? CLOUD_OUTSIDE_KEY : CLOUD_NOBODY_KEY);
    },
    /** A routine's results follow where it lives: one reporting into a chat whose audience is not its own (a private
     * routine's into a shared chat, or a shared one's into the chat it once opened privately for its writer) gets a new
     * results chat of its own audience at its next run. */
    reportsElsewhere(routine: Routine): boolean {
      return deps.team && Boolean(routine.resultsThreadId) && deps.privateTo(routine.resultsThreadId!) !== home(routine);
    },
    /** Why this routine body is refused: on a team, another person's own DmzBot is no bot of theirs (any chat they read
     * may take its results; the visibility gate refuses another person's); off a team, the Cloud's rule for results. */
    bodyRefusal(auth: RequestAuth, body: unknown): { status: number; error: string } | null {
      const botId = field(body, "botId"), results = field(body, "resultsThreadId");
      if (!deps.team) {
        const refused = typeof results === "string" ? deps.threadRefusal(auth, results) : null;
        return refused ? { status: 403, error: refused } : null;
      }
      const own = typeof botId === "string" ? deps.ownBot?.(botId) : null;
      return own && (auth.kind !== "session" || own !== personKey(auth.session)) ? { status: 404, error: "no such bot" } : null;
    },
    /** "Just me" made concrete: the person's own private chat with the bot, else a new one named for the routine.
     * Security invariant: a new routine for a bot that names no audience is its writer's alone, as a new conversation
     * is; only the person's own choice (the shared chat, or an older app's null) makes one the team's. */
    justMe<T>(auth: RequestAuth, body: T, routineId?: string): T {
      if (!deps.team || auth.kind !== "session") return body;
      const person = personKey(auth.session), named = field(body, "botId");
      const unsaid = !routineId && field(body, "resultsThreadId") === undefined && typeof named === "string" &&
        (field(body, "target") ?? "bot") === "bot" && deps.ownBot?.(named) !== person;
      if (field(body, "resultsThreadId") !== RESULTS_JUST_ME && !unsaid) return body;
      const existing = routineId ? heldRoutineOf(deps.routines(), routineId) : undefined;
      const botId = typeof field(body, "botId") === "string" ? field(body, "botId") as string : existing?.botId;
      if (!botId) return body;
      const name = typeof field(body, "name") === "string" ? field(body, "name") as string : existing?.name ?? "Routine";
      const mine = deps.tasks(botId).find((task) => !task.routineRunId && deps.privateTo(task.threadId) === person && !isOwnResultsChat(name, task));
      const threadId = mine?.threadId ?? deps.openChat(botId, name, person);
      return { ...body, resultsThreadId: threadId ?? RESULTS_JUST_ME };
    },
    /** Why a bot's change to a trigger by id is refused in this conversation: one that lives in someone else's private chat. */
    hiddenTrigger(request: { kind: string; proposal?: { routineId?: string }; operation?: { webhookId?: string; triggerId?: string } }, threadId: string): string | null {
      const id = request.kind === "schedule" ? request.proposal?.routineId : undefined;
      const named = id ? heldRoutineOf(deps.routines(), id) : undefined;
      if (named && !inTurn(named, threadId)) return NO_SUCH_TRIGGER;
      const other = request.operation?.webhookId ?? request.operation?.triggerId;
      const item = other ? deps.automation?.(other) : undefined;
      return item && !automationInTurn(item, threadId) ? NO_SUCH_TRIGGER : null;
    },
    /** The leave clean-up's part in routines. */
    leaving: {
      routines: () => (deps.routines()?.listRoutines() ?? []).map((routine) => ({ id: routine.id, name: routine.name, botId: routine.botId, home: home(routine),
        writer: deps.authors?.writer(routine.id), files: (routine.attachments ?? []).map((file) => basename(file.path)) })),
      deleteRoutine: (id: string) => { const routine = heldRoutineOf(deps.routines(), id); if (routine) { deps.routines()!.removeForBot(routine.botId, id); deps.authors?.remove(id); } },
      handRoutine: hand,
    },
  };
}

export type TeamRoutines = ReturnType<typeof createTeamRoutines>;

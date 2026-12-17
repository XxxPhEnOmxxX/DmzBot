// Who sees what on this server (bot-visibility.ts): each session's viewer and its VisibleSet (cached until the next bot,
// room or conversation change), the one check every request naming a bot, conversation, room, routine or file passes, and
// the per-conversation filter a list uses. In server mode every signed-in person is a viewer by their own key, an admin
// and the Owner too: bots.manage gives the settings of every bot and no conversation (ADR 0011).
import { basename } from "node:path";

import { baseBotId } from "../audience.ts";
import { audienceEquals, audienceWithin, narrowestAudience, roomFeeds, routineRunVisible, routineVisible, SEES_EVERYTHING, VisibleSet, type PathSubject, type ThreadAudiences, type ThreadOwner, type Viewer } from "../bot-visibility.ts";
import { audienceOf as botAudience, departmentHasExtraPeople, departmentLevel, departmentShares, inDepartment } from "../department-access.ts";
import { personKey } from "../person-key.ts";
import { may, type RequestAuth } from "../request-auth.ts";
import { heldRoutineOf, runOf } from "../routine-list.ts";
import type { RoutineManager } from "../routines.ts";
import type { BotRecord, GroupRecord, Store } from "../store.ts";

export interface VisibilityHostDeps {
  /** index.ts's store, made after this host. */
  store(): Pick<Store, "bots" | "groups" | "bot" | "group" | "botByThread" | "groupByThread" | "patchGroup">;
  routines(): Pick<RoutineManager, "listRoutines" | "listRuns"> | null;
  /** Server mode: conversations, memory and bots are each person's (index.ts PER_PERSON). */
  perPerson: boolean;
  audiencesFor(viewer: Viewer): ThreadAudiences | undefined;
  threadsReferencing(name: string): readonly string[];
}

export function createVisibilityHost(deps: VisibilityHostDeps) {
  const store = { get bots() { return deps.store().bots; }, get groups() { return deps.store().groups; }, bot: (id: string) => deps.store().bot(id),
    group: (id: string) => deps.store().group(id), botByThread: (id: string) => deps.store().botByThread(id), groupByThread: (id: string) => deps.store().groupByThread(id) };
  function viewerFor(auth: RequestAuth): Viewer {
    // A turn is no person, so it is nobody here; the request gate does not ask this of a turn (index.ts).
    if (auth.kind === "turn") return { kind: "member" };
    if (auth.kind === "loopback" || (!deps.perPerson && may(auth, "bots.manage"))) return SEES_EVERYTHING;
    const email = auth.session.email ? { email: auth.session.email } : {};
    if (!deps.perPerson) return { kind: "member", ...email };
    return { kind: "member", ...email, person: personKey(auth.session), ...(may(auth, "bots.manage") ? { manages: true as const } : {}) };
  }

  const department = { audience: botAudience, level: departmentLevel, member: inDepartment, shares: departmentShares, extraPeople: departmentHasExtraPeople };
  const threadOwners = new Map<string, ThreadOwner | null>();
  const visibleSets = new Map<string, VisibleSet>();
  function threadOwner(threadId: string): ThreadOwner | undefined {
    let owner = threadOwners.get(threadId);
    if (owner === undefined) {
      const bot = store.botByThread(threadId);
      const group = bot ? undefined : store.groupByThread(threadId);
      owner = bot ? { bot: bot.id } : group ? { group: group.id } : null;
      if (threadOwners.size >= 20_000) threadOwners.clear();
      threadOwners.set(threadId, owner);
    }
    return owner ?? undefined;
  }
  function visibleTo(viewer: Viewer): VisibleSet {
    const address = viewer.email?.trim().toLowerCase() ?? "";
    // A person's view is theirs: by their key, their address (what the bots' sharing lists) and whether they manage bots.
    const key = viewer.kind === "all" ? (viewer.email === undefined ? "*" : `admin:${address}`) : `member:${viewer.person ?? ""}:${viewer.manages ? "manages:" : ""}${address}`;
    let set = visibleSets.get(key);
    if (!set) {
      set = new VisibleSet(store.bots, store.groups, viewer, threadOwner, deps.audiencesFor(viewer), department);
      if (visibleSets.size >= 1_000) visibleSets.clear();
      visibleSets.set(key, set);
    }
    return set;
  }
  /** Cached until the next bot, room or thread change (store.onChange). */
  function forgetVisibility(): void {
    threadOwners.clear();
    visibleSets.clear();
  }
  /** Whether a list row about this conversation may go to this session: in server mode someone else's private chat never. */
  const threadShown = (auth: RequestAuth) => {
    const visible = visibleTo(viewerFor(auth));
    return (threadId: string) => !visible.hides(threadId);
  };

  const attachmentThreads = new Map<string, { at: number; threads: readonly string[] }>();
  function threadsUsingAttachment(name: string): readonly string[] {
    const cached = attachmentThreads.get(name);
    if (cached && Date.now() - cached.at < 60_000) return cached.threads;
    const threads = deps.threadsReferencing(name);
    if (attachmentThreads.size >= 2_000) attachmentThreads.clear();
    attachmentThreads.set(name, { at: Date.now(), threads });
    return threads;
  }

  /** In server mode a file a routine carries is refused when only routines hidden from the viewer use it and no
   * conversation they read does. */
  function routineFileShown(name: string, visible: VisibleSet): boolean {
    if (!visible.filtersThreads) return true;
    const users = (deps.routines()?.listRoutines() ?? []).filter((routine) => routine.attachments?.some((file) => basename(file.path) === name));
    return !users.length || users.some((routine) => routineVisible(routine, visible)) || threadsUsingAttachment(name).some((threadId) => visible.thread(threadId));
  }

  /** The one visibility check every member request naming a subject passes through (in server mode an admin's too). */
  function subjectVisible(subject: PathSubject, visible: VisibleSet): boolean {
    switch (subject.kind) {
      case "bot": {
        // Security invariant: in server mode a bot hidden from the viewer and an id no bot has are refused here alike,
        // before any route can answer them differently.
        const bot = store.bot(subject.id) ?? (deps.perPerson ? store.bot(baseBotId(subject.id)) : undefined);
        return bot ? visible.bot(bot.id) : !deps.perPerson;
      }
      case "thread":
        return !threadOwner(subject.id) || visible.thread(subject.id);
      case "group":
        return !store.group(subject.id) || visible.group(subject.id);
      case "routine": {
        const routine = heldRoutineOf(deps.routines(), subject.id);
        return !routine || routineVisible(routine, visible);
      }
      case "routine-run": {
        const run = runOf(deps.routines(), subject.id);
        return !run || routineRunVisible(run, visible);
      }
      case "attachment":
        return visible.attachment(subject.name, threadsUsingAttachment) && routineFileShown(subject.name, visible);
    }
  }

  /** A member may schedule a routine only for a bot or room they can see. */
  function hiddenRoutineTarget(body: unknown, visible: VisibleSet): string | null {
    if (visible.everything || !body || typeof body !== "object") return null;
    const { botId, groupId } = body as { botId?: unknown; groupId?: unknown };
    if (typeof botId === "string" && store.bot(botId) && !visible.bot(botId)) return "no such bot";
    if (typeof groupId === "string" && store.group(groupId) && !visible.group(groupId)) return "no such channel";
    return null;
  }

  function roomMemberAudiences(group: GroupRecord): unknown[] {
    return group.memberIds.flatMap((id) => {
      const member = store.bot(id);
      return member ? [botAudience(member)] : [];
    });
  }
  function roomFeedsBot(group: GroupRecord, bot: Pick<BotRecord, "visibility" | "section" | "hidden" | "defaultBot">): boolean {
    return roomFeeds([...roomMemberAudiences(group), group.audienceFloor], botAudience(bot));
  }

  function readableByThreadAudience(threadId: string, canRead: (otherThreadId: string) => boolean): (otherThreadId: string) => boolean {
    const audienceOf = (id: string) => {
      const group = store.groupByThread(id);
      if (group) return narrowestAudience([...roomMemberAudiences(group), group.audienceFloor]);
      const bot = store.botByThread(id);
      return bot ? narrowestAudience([botAudience(bot)]) : null;
    };
    const audience = audienceOf(threadId);
    return (other) => {
      if (audience === null || !canRead(other)) return false;
      const source = audienceOf(other);
      return source !== null && audienceWithin(audience, source);
    };
  }
  /** A room's floor stays at the narrowest audience it ever had, set before a restricted bot can leave; only an admin's
   * explicit reset widens it. */
  function settleRoomFloor(group: GroupRecord): void {
    if (group.dm) return;
    const next = narrowestAudience([group.audienceFloor, ...roomMemberAudiences(group)]);
    if (audienceEquals(next, group.audienceFloor)) return;
    deps.store().patchGroup(group.id, { audienceFloor: next === "everyone" ? undefined : next });
  }

  return { viewerFor, threadOwner, visibleTo, forgetVisibility, threadShown, subjectVisible, hiddenRoutineTarget, roomFeedsBot, readableByThreadAudience, roomMemberAudiences, settleRoomFloor };
}

// The only module that opens `messenger_groups` and what hangs from it (2026-12-27-96, ADR 0035): the groups of a
// messenger that someone let a bot into, how it takes part in each and which of its connections are used there.
// Security invariant: a bot put in a group by anyone is in a pending one until a person who may manage the channel decides
// at the screen, and what is decided is judged again at every use: it ends with the permission of who answers for it.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import type { GroupBot, GroupMark, GroupMode, GroupState } from "../../shared/messengers.ts";
import type { Standing } from "../messengers/group-intake.ts";
import { appendAudit, type AuditEntry } from "./audit.ts";
import { withTransaction } from "./db.ts";
import { peopleWith } from "./delegation.ts";
import { channelNamed, MessengerError, type MessengerChannel, type MessengerRefusal, type Messengers } from "./messengers.ts";

/** What this module learns from the server. */
export interface GroupFacts {
  /** The channel of a group, by the channels' own id of its conversation; null when there is no such group. */
  channelOf(group: string): string | null;
  /** Whether a bot may read a whole group on this server: there is a term for what it keeps, and someone tells the group. */
  wholeReads(): boolean;
  /** Whether this is a connection of the bot's own, and not one of a person. */
  connects(bot: string, connection: string): boolean;
  /** Whether the engine of this bot can run a turn with no command, file or search of its own: what anyone in a group writes
   * reaches the model, so a bot whose engine cannot is in none. */
  confines(bot: string): boolean;
  /** Who answered for the group may no longer, and it was stopped. */
  lapsed(group: string): void;
}

export interface GroupTool { bot: string; connection: string; mark: GroupMark; /** The reading tools that were shown with it. */ reads: string[] }
export interface GroupBatch { size: number; minutes: number }
/** `bots`: the first answers when nobody else was asked. `reads` null: the list could not be read. */
export interface GroupDecision {
  mode: GroupMode;
  bots: readonly string[];
  tools: readonly (Omit<GroupTool, "reads"> & { reads: readonly string[] | null })[];
  batch?: GroupBatch;
}

export interface MessengerGroup {
  group: string;
  channel: string;
  state: GroupState;
  mode: GroupMode | null;
  bots: string[];
  tools: GroupTool[];
  readsSince: number | null;
  batch: GroupBatch;
  initiativePausedAt: number | null;
  responsible: string | null;
  /** 0 while nobody decided on it. */
  revision: number;
}

const BATCH: GroupBatch = { size: 50, minutes: 30 }, MOST: GroupBatch = { size: 200, minutes: 24 * 60 };
const refuse = (code: MessengerRefusal): never => { throw new MessengerError(code); };
const fitsIn = (value: number, most: number) => Number.isInteger(value) && value > 0 && value <= most;
const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);
const twice = (list: readonly string[]) => new Set(list).size < list.length;

type Row = Record<string, unknown>;

export function createMessengerGroups(db: DatabaseSync, messengers: Messengers, now: () => number = Date.now) {
  let facts: GroupFacts | null = null;

  const rowOf = (group: string): Row | undefined => db.prepare("SELECT * FROM messenger_groups WHERE conversation = ?").get(group);

  function stored(group: string, channel: string): MessengerGroup {
    const row = rowOf(group);
    if (!row) return { group, channel, state: "pending", mode: null, bots: [], tools: [], readsSince: null, batch: BATCH, initiativePausedAt: null, responsible: null, revision: 0 };
    // Security: the two modes that read everything may be kept off after a row was written with one, so a row never gives
    // more than the server offers now. Such a group answers who calls, from when it was decided if the group was never told.
    const off = row.mode !== null && row.mode !== "called" && !facts?.wholeReads();
    return {
      group, channel, state: row.state as GroupState, mode: off ? "called" : row.mode as GroupMode | null,
      bots: db.prepare("SELECT bot FROM messenger_group_bots WHERE group_id = ? ORDER BY main DESC, rowid").all(row.id as string).map(({ bot }) => String(bot)),
      tools: db.prepare("SELECT * FROM messenger_group_tools WHERE group_id = ? ORDER BY rowid").all(row.id as string)
        .map((tool) => ({ bot: String(tool.bot), connection: String(tool.connection), mark: tool.mark as GroupMark, reads: JSON.parse(String(tool.reads)) as string[] })),
      readsSince: (off ? row.reads_since ?? row.updated_at : row.reads_since) as number | null, batch: { size: Number(row.batch_size), minutes: Number(row.batch_minutes) },
      initiativePausedAt: row.initiative_paused_at as number | null, responsible: row.responsible as string | null, revision: Number(row.revision),
    };
  }
  const channelOf = (group: string): MessengerChannel | null => {
    const id = facts?.channelOf(group);
    return id == null ? null : messengers.channel(id);
  };
  const lost = ({ state, responsible, channel }: MessengerGroup) => state === "active" && (responsible === null || !messengers.mayManage(responsible, channel));

  type Event = Extract<AuditEntry["event"], `agents.messenger-group-${string}`>;
  /** Security: never the name of the group, which someone outside wrote. */
  const record = (actor: string, event: Event, at: MessengerChannel, details: AuditEntry["details"]) =>
    appendAudit(db, { actor, event, details: { ...channelNamed(at), ...details } }, now());

  function put(next: MessengerGroup): void {
    const at = now(), had = rowOf(next.group)?.id as string | undefined, id = had ?? randomUUID();
    if (had === undefined) db.prepare("INSERT INTO messenger_groups (id, channel, conversation, state, created_at, updated_at) VALUES (?, ?, ?, 'pending', ?, ?)").run(id, next.channel, next.group, at, at);
    db.prepare("UPDATE messenger_groups SET state = ?, mode = ?, reads_since = ?, batch_size = ?, batch_minutes = ?, initiative_paused_at = ?, responsible = ?, revision = ?, updated_at = ? WHERE id = ?")
      .run(next.state, next.mode, next.readsSince, next.batch.size, next.batch.minutes, next.initiativePausedAt, next.responsible, next.revision, at, id);
    // Its marks go with each bot.
    db.prepare("DELETE FROM messenger_group_bots WHERE group_id = ?").run(id);
    next.bots.forEach((bot, index) => db.prepare("INSERT INTO messenger_group_bots (group_id, bot, main) VALUES (?, ?, ?)").run(id, bot, index === 0 ? 1 : 0));
    for (const { bot, connection, mark, reads } of next.tools) db.prepare("INSERT INTO messenger_group_tools (group_id, bot, connection, mark, reads) VALUES (?, ?, ?, ?, ?)").run(id, bot, connection, mark, JSON.stringify(reads));
  }

  /** Runs a decision over the revision its author saw. A group that lapsed is seen, and decided on, as a stopped one. */
  const deciding = (by: string, group: string, revision: number, from: readonly GroupState[], decide: (was: MessengerGroup, at: MessengerChannel) => MessengerGroup): MessengerGroup => withTransaction(db, () => {
    const at = channelOf(group);
    if (!at || !messengers.maySee(by, at.id)) return refuse("missing");
    if (!messengers.mayManage(by, at.id)) refuse("denied");
    const was = stored(group, at.id);
    if (was.revision !== revision) refuse("stale");
    if (lost(was)) was.state = "stopped";
    if (!from.includes(was.state)) refuse("state");
    const next = decide(was, at);
    if (next === was) return was;
    const kept = { ...next, revision: was.revision + 1 };
    put(kept);
    return kept;
  });

  /** The channel of a group, for who may delete what is kept of it; null when there is no such group. */
  function deletable(by: string, id: string): MessengerChannel | null {
    const at = channelOf(id);
    if (!at) return null;
    if (!messengers.maySee(by, at.id)) return refuse("missing");
    return messengers.mayManage(by, at.id) ? at : refuse("denied");
  }

  const takesGroups = (channel: string, bot: string) => messengers.linkFor(channel, bot)?.permissions.includes("groups") ?? false;
  const barred = (channel: string, bot: string): GroupBot["why"] => (!takesGroups(channel, bot) ? "permission" : facts?.confines(bot) ? undefined : "engine");
  function checked(channel: string, { mode, bots, tools, batch }: Pick<MessengerGroup, "mode" | "bots" | "batch"> & Pick<GroupDecision, "tools">): GroupTool[] {
    if (!bots.length || twice(bots)) refuse("target");
    if (bots.some((bot) => !takesGroups(channel, bot))) refuse("groups");
    if (bots.some((bot) => !facts?.confines(bot))) refuse("engine");
    if (mode !== "called" && !facts?.wholeReads()) refuse("whole");
    if (mode !== "called" && bots.length > 1) refuse("one-bot");
    if (!fitsIn(batch.size, MOST.size) || !fitsIn(batch.minutes, MOST.minutes)) refuse("batch");
    if (twice(tools.map(({ bot, connection }) => JSON.stringify([bot, connection])))) refuse("connection");
    return tools.map(({ bot, connection, mark, reads }) => {
      if (!bots.includes(bot) || !facts?.connects(bot, connection)) refuse("connection");
      return { bot, connection, mark, reads: mark === "act" ? [] : [...(reads ?? refuse("unreadable"))] };
    });
  }

  /** What the service told, by nobody's decision. */
  const moved = (group: string, event: Event, to: (was: MessengerGroup) => GroupState | null): void => withTransaction(db, () => {
    const at = channelOf(group);
    if (!at) return;
    const was = stored(group, at.id), state = to(was);
    if (state === null || state === was.state) return;
    put({ ...was, state, readsSince: null, revision: was.revision + 1 });
    record("system", event, at, { group });
  });

  function group(id: string): MessengerGroup | null {
    const at = channelOf(id), found = at && stored(id, at.id);
    return found && (lost(found) ? { ...found, state: "stopped" } : found);
  }

  function adding(by: string, channel: string): void {
    if (!messengers.maySee(by, channel)) refuse("missing");
    if (!messengers.mayManage(by, channel)) refuse("denied");
  }

  return {
    /** Once, by the server: until then there is no group. */
    judgeWith(next: GroupFacts): void {
      facts = next;
      // Security: the modes kept off are written off the rows too, so a server that offers them later gives back none that
      // nobody decided on since. Here, once as the server starts, and never on a read.
      if (!next.wholeReads()) db.prepare("UPDATE messenger_groups SET mode = 'called', reads_since = COALESCE(reads_since, updated_at) WHERE mode != 'called'").run();
    },

    /** Whether whoever asks may look for the groups of this channel and add one: who manages it. */
    adding,
    added(by: string, channel: string, id: string): void {
      withTransaction(db, () => {
        adding(by, channel);
        record(by, "agents.messenger-group-changed", messengers.channel(channel)!, { group: id, changed: "found" });
      });
    },

    /** As it stands now, with nothing written. */
    group,
    mayDecide(by: string, id: string): boolean {
      const at = channelOf(id);
      return at !== null && messengers.mayManage(by, at.id);
    },

    /** The bots linked to the channel, each with what keeps it out of its groups now, if anything does. */
    botsFor: (channel: string): GroupBot[] => (messengers.channel(channel) ? messengers.linksOf(channel) : []).flatMap(({ to }) => {
      if (!("bot" in to)) return [];
      const why = barred(channel, to.bot);
      return [{ bot: to.bot, ...(why ? { why } : {}) }];
    }),

    /** What decides whether a message of the group is kept. One whose responsible may no longer answer for it is stopped
     * here for good, so a permission given back later does not open it again. */
    standing(id: string): Standing | null {
      const at = channelOf(id);
      if (!at) return null;
      const found = stored(id, at.id);
      if (lost(found)) {
        withTransaction(db, () => {
          db.prepare("UPDATE messenger_groups SET state = 'stopped', updated_at = ? WHERE conversation = ?").run(now(), id);
          record("system", "agents.messenger-group-stopped", at, { group: id, reason: "responsible" });
        });
        facts?.lapsed(id);
        return { is: "stopped" };
      }
      if (found.state !== "active") return { is: found.state };
      return found.mode === null ? null : { is: "active", mode: found.mode, bots: found.bots.filter((bot) => barred(at.id, bot) === undefined), readsSince: found.readsSince, batch: found.batch };
    },

    /** Whoever lets a bot in answers for it from then on. */
    activate(by: string, id: string, revision: number, { mode, bots, tools, batch = BATCH }: GroupDecision): MessengerGroup {
      return deciding(by, id, revision, ["pending", "stopped", "refused"], (was, at) => {
        const marked = checked(at.id, { mode, bots: [...bots], tools, batch });
        record(by, "agents.messenger-group-activated", at, { group: id, mode, bots: bots.length, connections: marked.length });
        // In a mode that reads everything, reading waits until the group was told.
        return { ...was, state: "active", mode, bots: [...bots], tools: marked, batch, readsSince: mode === "called" ? now() : null, initiativePausedAt: null, responsible: by };
      });
    },

    change(by: string, id: string, revision: number, patch: Partial<GroupDecision>): MessengerGroup {
      return deciding(by, id, revision, ["active"], (was, at) => {
        const mode = patch.mode ?? was.mode!, bots = [...(patch.bots ?? was.bots)], batch = patch.batch ?? was.batch;
        const tools = checked(at.id, { mode, bots, batch, tools: patch.tools ?? was.tools.filter(({ bot }) => bots.includes(bot)) });
        const next = { mode, bots, tools, batch }, changed = (["mode", "bots", "tools", "batch"] as const).filter((key) => !same(next[key], was[key]));
        if (!changed.length) return was;
        record(by, "agents.messenger-group-changed", at, { group: id, changed: changed.join(", "), mode, bots: bots.length, connections: tools.length });
        // Security: from following to acting is a step up too: the group is told that it now speaks on its own first.
        const told = was.mode !== "called" && mode !== "called" && !(was.mode === "follows" && mode === "acts");
        return { ...was, ...next, readsSince: mode === was.mode || told ? was.readsSince : mode === "called" ? was.readsSince ?? now() : null };
      });
    },

    stop(by: string, id: string, revision: number): MessengerGroup {
      return deciding(by, id, revision, ["active", "stopped"], (was, at) => {
        if (stored(id, at.id).state === "stopped") return was;
        record(by, "agents.messenger-group-stopped", at, { group: id });
        return { ...was, state: "stopped" };
      });
    },

    /** The group was told that the bot reads it, so it is read from `at`. */
    presented(id: string, at: number): void {
      db.prepare("UPDATE messenger_groups SET reads_since = ? WHERE conversation = ? AND state = 'active' AND mode != 'called' AND reads_since IS NULL").run(at, id);
    },

    /** Whether whoever asks may have it told again, over what they saw. */
    presentable(by: string, id: string, revision: number): MessengerGroup {
      return deciding(by, id, revision, ["active"], (was, at) => {
        if (was.mode === "called") refuse("state");
        record(by, "agents.messenger-group-changed", at, { group: id, changed: "presentation" });
        return was;
      });
    },

    /** It speaks first again, after someone there asked for silence. */
    resumeInitiative(by: string, id: string, revision: number): MessengerGroup {
      return deciding(by, id, revision, ["active"], (was, at) => {
        if (was.initiativePausedAt === null) return was;
        record(by, "agents.messenger-group-changed", at, { group: id, changed: "initiative" });
        return { ...was, initiativePausedAt: null };
      });
    },

    refuse(by: string, id: string, revision: number): MessengerGroup {
      return deciding(by, id, revision, ["pending", "active", "stopped"], (was, at) => {
        record(by, "agents.messenger-group-refused", at, { group: id });
        return { ...was, state: "refused" };
      });
    },

    /** Whether whoever asks may delete it, over what they saw, with nothing written. False when there is no such group. */
    forgettable(by: string, id: string, revision: number): boolean {
      const at = deletable(by, id);
      if (at && stored(id, at.id).revision !== revision) refuse("stale");
      return at !== null;
    },

    /** What was decided about it goes, with its bots and marks; a group met again is a new one. */
    forget(by: string, id: string): void {
      withTransaction(db, () => {
        const at = deletable(by, id);
        if (!at) return;
        db.prepare("DELETE FROM messenger_groups WHERE conversation = ?").run(id);
        record(by, "agents.messenger-group-forgotten", at, { group: id });
      });
    },

    /** The bot is no longer in it, or it is no more. */
    left: (id: string): void => moved(id, "agents.messenger-group-out", ({ state }) => (state === "refused" ? null : "out")),
    /** The bot was put in it. Whoever is there may be others now, so it is asked again, whatever was decided before. */
    back: (id: string): void => moved(id, "agents.messenger-group-back", ({ state }) => (state === "refused" ? null : "pending")),

    /** Someone there asked it to speak only when called (G11). The new revision, the first time; else null. `asked`: who,
     * where the server itself read the request: their account when they have one, and their number in the group. */
    quiet: (id: string, asked?: { person: string | null; member: number }): number | null => withTransaction(db, () => {
      const at = channelOf(id), was = at && stored(id, at.id);
      if (!was || was.state !== "active" || was.mode !== "acts" || was.initiativePausedAt !== null) return null;
      record(asked?.person ?? "system", "agents.messenger-group-changed", at, { group: id, changed: "initiative", ...(asked ? { member: asked.member } : {}) });
      put({ ...was, initiativePausedAt: now(), revision: was.revision + 1 });
      return was.revision + 1;
    }),

    responsibleOf: (id: string): string | null => group(id)?.responsible ?? null,

    /** Who is told of what happens to it: who answers for it, or whoever can settle it on the channel. On a channel of
     * someone's own nobody but them, and nobody at all once their account is off. */
    toTellOfGroup(id: string): string[] {
      const at = channelOf(id), found = at && stored(id, at.id);
      if (!found) return [];
      if (found.state !== "pending" && found.responsible !== null && messengers.mayManage(found.responsible, at.id)) return [found.responsible];
      if (at.owner !== null) return messengers.toTell(at.id);
      return messengers.mayManage(at.createdBy, at.id) ? [at.createdBy] : peopleWith(db, "connectors.manage").map((person) => person.id).filter((person) => messengers.mayManage(person, at.id));
    },
  };
}
export type MessengerGroups = ReturnType<typeof createMessengerGroups>;

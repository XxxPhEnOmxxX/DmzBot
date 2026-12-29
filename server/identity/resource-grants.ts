// The only module that opens `resource_grants` (ADR 0025): which bots may use a resource of the company. No row is no.
// One instance per identity.db: a subscriber hears only of the writes made through the instance it subscribed to.
import type { DatabaseSync } from "node:sqlite";

import {
  botTarget, groupTarget, isGrantTarget, isResourceKey,
  type GrantTarget, type ResourceGrant, type ResourceGrantChange, type ResourceKey, type RevokeResult,
} from "../../shared/resource-grants.ts";
import { appendAudit } from "./audit.ts";
import { withTransaction } from "./db.ts";
import { studioChanged } from "../studio/live.ts";

export interface GrantNames {
  /** The bot's name for the audit line; its id stands in without one. */
  botName?: (botId: string) => string | undefined;
}

/** Where the bots are in the groups: the bot registry and the structure live outside this module. */
export interface BotGroups {
  botIds(): readonly string[];
  /** The bot's group and those above it; none for a bot in no group, or whose group is archived. */
  lineOf(botId: string): readonly string[];
  /** The group's name for the audit line. */
  nameOf(groupId: string): string | undefined;
}

type Listener = (changes: ResourceGrantChange[]) => void;

export function createResourceGrants(db: DatabaseSync, now: () => number = Date.now) {
  const listeners = new Set<Listener>();
  let groups: BotGroups | null = null;
  /** The bots each group release reaches, as of the last write or `settle`; null until the first. */
  let reached: Map<ResourceKey, Set<string>> | null = null;

  /** Fails closed: a group that cannot be read releases nothing. */
  const groupTargetsOf = (botId: string): GrantTarget[] => {
    try {
      return (groups?.lineOf(botId) ?? []).map(groupTarget);
    } catch (error) {
      console.error("the bot's groups could not be read:", error);
      return [];
    }
  };
  const groupNow = (): Map<ResourceKey, Set<string>> => {
    const now = new Map<ResourceKey, Set<string>>();
    const rows = list().filter((row) => row.target.startsWith("group:"));
    if (!rows.length) return now;
    for (const botId of groups?.botIds() ?? []) {
      const line = new Set(groupTargetsOf(botId));
      for (const { resource, target } of rows) if (line.has(target)) now.set(resource, (now.get(resource) ?? new Set()).add(botId));
    }
    return now;
  };

  /** What the groups' releases now give or take from each bot, as changes of that bot: the subscribers ask by bot. */
  function regrouped(written: readonly ResourceGrantChange[]): ResourceGrantChange[] {
    const before = reached, now = groupNow();
    reached = now;
    if (!before) return [];
    const living = new Set(groups?.botIds() ?? []);
    const changes: ResourceGrantChange[] = [];
    for (const resource of new Set([...before.keys(), ...now.keys()])) {
      const reason = written.find((one) => one.resource === resource)?.reason ?? "set";
      const was = before.get(resource), is = now.get(resource);
      for (const botId of was ?? []) {
        if (!is?.has(botId) && living.has(botId) && !granted(botId, resource)) changes.push({ change: "revoked", resource, target: botTarget(botId), reason });
      }
      for (const botId of is ?? []) if (!was?.has(botId)) changes.push({ change: "granted", resource, target: botTarget(botId), reason });
    }
    return changes;
  }

  function tell(changes: ResourceGrantChange[]): void {
    if (!changes.length) return;
    studioChanged();
    for (const listener of listeners) {
      try {
        listener(changes);
      } catch (error) {
        console.error("a subscriber of the resource grants failed:", error);
      }
    }
  }

  function granted(botId: string, resource: ResourceKey): boolean {
    if (!botId || !isResourceKey(resource)) return false;
    try {
      const targets = ["all", botTarget(botId), ...groupTargetsOf(botId)];
      return db.prepare(`SELECT 1 FROM resource_grants WHERE resource = ? AND target IN (${targets.map(() => "?").join(", ")})`).get(resource, ...targets) !== undefined;
    } catch (error) {
      console.error("the resource grants could not be read:", error);
      return false;
    }
  }

  /** `granted` for many bots at one moment: the releases are read once, and each bot's groups once. What cannot be read is
   * no. Nothing keeps it past the answer it is for: a release written later is not in it. */
  function atOnce(): (botId: string, resource: ResourceKey) => boolean {
    const targets = new Map<ResourceKey, Set<GrantTarget>>(), reaches = new Map<string, GrantTarget[]>();
    try {
      for (const row of list()) targets.set(row.resource, (targets.get(row.resource) ?? new Set()).add(row.target));
    } catch (error) {
      console.error("the resource grants could not be read:", error);
      return () => false;
    }
    return (botId, resource) => {
      const to = botId && isResourceKey(resource) ? targets.get(resource) : undefined;
      if (!to) return false;
      const reach = reaches.get(botId) ?? (["all", botTarget(botId), ...groupTargetsOf(botId)] satisfies GrantTarget[]);
      reaches.set(botId, reach);
      return reach.some((target) => to.has(target));
    };
  }

  const list = (resource?: ResourceKey): ResourceGrant[] =>
    db.prepare(`SELECT resource, target, granted_by AS grantedBy, granted_at AS grantedAt FROM resource_grants
      ${resource === undefined ? "" : "WHERE resource = ?"} ORDER BY resource, target`)
      .all(...(resource === undefined ? [] : [resource]))
      .map((row) => ({ ...row }) as unknown as ResourceGrant);

  /** What the groups of `line` give a bot that neither those of `other`, nor its own releases, nor everyone's do. */
  function reachedOnly(botId: string, line: readonly string[], other: readonly string[]): ResourceKey[] {
    const otherwise = new Set<string>(["all", botTarget(botId), ...other.map(groupTarget)]), through = new Set<string>(line.map(groupTarget));
    const rows = list();
    const held = new Set(rows.filter((row) => otherwise.has(row.target)).map((row) => row.resource));
    return [...new Set(rows.filter((row) => through.has(row.target) && !held.has(row.resource)).map((row) => row.resource))];
  }

  const has = (resource: ResourceKey, target: GrantTarget): boolean =>
    db.prepare("SELECT 1 FROM resource_grants WHERE resource = ? AND target = ?").get(resource, target) !== undefined;

  function assertKey(resource: ResourceKey): void {
    if (!isResourceKey(resource)) throw new Error(`unknown resource: ${JSON.stringify(resource)}`);
  }
  function assertTarget(target: GrantTarget): void {
    if (!isGrantTarget(target)) throw new Error(`unknown grant target: ${JSON.stringify(target)}`);
  }

  /** Runs `write` in its own transaction, records each change in it, and tells the subscribers once it is committed. */
  function commit<T>(actor: string, names: GrantNames, write: (changes: ResourceGrantChange[]) => T): T {
    if (db.isTransaction) throw new Error("a resource grant is written in its own transaction, so that its news is of what was committed");
    const changes: ResourceGrantChange[] = [];
    // What the groups reached before this write, when nothing has settled yet.
    reached ??= groups ? groupNow() : null;
    const result = withTransaction(db, () => {
      const value = write(changes);
      const at = now();
      for (const { change, resource, target } of changes) {
        const botId = target.startsWith("bot:") ? target.slice("bot:".length) : undefined;
        const groupId = target.startsWith("group:") ? target.slice("group:".length) : undefined;
        appendAudit(db, {
          actor,
          event: change === "granted" ? "agents.resource-granted" : "agents.resource-revoked",
          target: botId,
          details: {
            resource: resource.slice(resource.indexOf(":") + 1),
            ...(botId !== undefined ? { scope: "bot", bot: names.botName?.(botId) ?? botId }
              : groupId !== undefined ? { scope: "group", group: groups?.nameOf(groupId) ?? groupId } : { scope: "all" }),
          },
        }, at);
      }
      return value;
    });
    if (changes.length) tell([...changes, ...regrouped(changes)]);
    return result;
  }

  function add(changes: ResourceGrantChange[], actor: string, resource: ResourceKey, target: GrantTarget): boolean {
    if (has(resource, target)) return false;
    db.prepare("INSERT INTO resource_grants (resource, target, granted_by, granted_at) VALUES (?, ?, ?, ?)").run(resource, target, actor, now());
    changes.push({ change: "granted", resource, target, reason: "set" });
    return true;
  }

  function remove(changes: ResourceGrantChange[], resource: ResourceKey, target: GrantTarget, reason: ResourceGrantChange["reason"]): boolean {
    if (!has(resource, target)) return false;
    db.prepare("DELETE FROM resource_grants WHERE resource = ? AND target = ?").run(resource, target);
    changes.push({ change: "revoked", resource, target, reason });
    return true;
  }

  return {
    /** The one answer to "may this bot use this resource?". What cannot be read is no. */
    granted,
    atOnce,
    /** Once, by the server: until then a release to a group reaches no bot. */
    readGroupsWith(next: BotGroups): void {
      groups = next;
      reached = null;
    },
    /** After the structure or a bot's group changed, with no grant written: tells who got and who lost a resource. */
    settle(): void {
      tell(regrouped([]));
    },
    /** The groups something is released to. */
    groups(): string[] {
      return [...new Set(list().flatMap((row) => (row.target.startsWith("group:") ? [row.target.slice("group:".length)] : [])))];
    },
    /** The bots that get `resource` through a group they are in. */
    through(resource: ResourceKey): string[] {
      const targets = new Set(list(resource).map((row) => row.target));
      return groups ? groups.botIds().filter((botId) => groups!.lineOf(botId).some((id) => targets.has(groupTarget(id)))) : [];
    },
    /** For an archived group. */
    forgetGroup(groupId: string, actor: string): void {
      commit(actor, {}, (changes) => {
        for (const { resource, target } of list()) if (target === groupTarget(groupId)) remove(changes, resource, target, "set");
      });
    },
    /** The resources a bot would get by going from one line of groups to another, having them no other way. */
    gains: (botId: string, from: readonly string[], to: readonly string[]): ResourceKey[] => reachedOnly(botId, to, from),
    /** The resources a bot would stop having by that move, keeping them no other way. */
    losses: (botId: string, from: readonly string[], to: readonly string[]): ResourceKey[] => reachedOnly(botId, from, to),
    list,
    /** False when it was already there. */
    grant(resource: ResourceKey, target: GrantTarget, actor: string, names: GrantNames = {}): boolean {
      assertKey(resource);
      assertTarget(target);
      return commit(actor, names, (changes) => add(changes, actor, resource, target));
    },
    /** Takes one grant away. While "all" stands, taking a bot's own grant away does not keep the bot from the resource:
     * that takes `setTargets` without "all". */
    revoke(resource: ResourceKey, target: GrantTarget, actor: string, names: GrantNames = {}): RevokeResult {
      assertKey(resource);
      assertTarget(target);
      return commit(actor, names, (changes) => {
        const removed = remove(changes, resource, target, "set");
        if (target !== "all" && has(resource, "all")) return "still-granted-by-all";
        return removed ? "revoked" : "not-granted";
      });
    },
    /** Makes these the only grants of the resource: the choice of "all bots", "these bots" or "nobody". */
    setTargets(resource: ResourceKey, targets: readonly GrantTarget[], actor: string, names: GrantNames = {}): void {
      assertKey(resource);
      targets.forEach(assertTarget);
      commit(actor, names, (changes) => {
        for (const { target } of list(resource)) if (!targets.includes(target)) remove(changes, resource, target, "set");
        for (const target of targets) add(changes, actor, resource, target);
      });
    },
    /** For a removed resource: one made again under the same name inherits nothing. */
    forgetResource(resource: ResourceKey, actor: string, names: GrantNames = {}): void {
      assertKey(resource);
      commit(actor, names, (changes) => {
        for (const { target } of list(resource)) remove(changes, resource, target, "resource-removed");
      });
    },
    /** For a deleted bot. What is for all bots stays. */
    forgetBot(botId: string, actor: string, names: GrantNames = {}): void {
      commit(actor, names, (changes) => {
        for (const { resource, target } of list()) if (target === botTarget(botId)) remove(changes, resource, target, "bot-removed");
      });
    },
    /** Returns how to stop listening. */
    subscribe(listener: Listener): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
export type ResourceGrants = ReturnType<typeof createResourceGrants>;

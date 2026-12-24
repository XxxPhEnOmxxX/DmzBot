// The only module that opens `resource_grants` (ADR 0025): which bots may use a resource of the company. No row is no.
// One instance per identity.db: a subscriber hears only of the writes made through the instance it subscribed to.
import type { DatabaseSync } from "node:sqlite";

import {
  botTarget, isGrantTarget, isResourceKey,
  type GrantTarget, type ResourceGrant, type ResourceGrantChange, type ResourceKey, type RevokeResult,
} from "../../shared/resource-grants.ts";
import { appendAudit } from "./audit.ts";
import { withTransaction } from "./db.ts";

export interface GrantNames {
  /** The bot's name for the audit line; its id stands in without one. */
  botName?: (botId: string) => string | undefined;
}

type Listener = (changes: ResourceGrantChange[]) => void;

export function createResourceGrants(db: DatabaseSync, now: () => number = Date.now) {
  const listeners = new Set<Listener>();

  const list = (resource?: ResourceKey): ResourceGrant[] =>
    db.prepare(`SELECT resource, target, granted_by AS grantedBy, granted_at AS grantedAt FROM resource_grants
      ${resource === undefined ? "" : "WHERE resource = ?"} ORDER BY resource, target`)
      .all(...(resource === undefined ? [] : [resource]))
      .map((row) => ({ ...row }) as unknown as ResourceGrant);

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
    const result = withTransaction(db, () => {
      const value = write(changes);
      const at = now();
      for (const { change, resource, target } of changes) {
        const botId = target === "all" ? undefined : target.slice("bot:".length);
        appendAudit(db, {
          actor,
          event: change === "granted" ? "agents.resource-granted" : "agents.resource-revoked",
          target: botId,
          details: {
            resource: resource.slice(resource.indexOf(":") + 1),
            ...(botId === undefined ? { scope: "all" } : { scope: "bot", bot: names.botName?.(botId) ?? botId }),
          },
        }, at);
      }
      return value;
    });
    if (changes.length) {
      for (const listener of listeners) {
        try {
          listener(changes);
        } catch (error) {
          console.error("a subscriber of the resource grants failed:", error);
        }
      }
    }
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
    granted(botId: string, resource: ResourceKey): boolean {
      if (!botId || !isResourceKey(resource)) return false;
      try {
        return db.prepare("SELECT 1 FROM resource_grants WHERE resource = ? AND target IN ('all', ?)").get(resource, botTarget(botId)) !== undefined;
      } catch (error) {
        console.error("the resource grants could not be read:", error);
        return false;
      }
    },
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

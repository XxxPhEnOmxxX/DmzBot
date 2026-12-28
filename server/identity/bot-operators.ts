// The only module that opens `bot_operators` (ADR 0034): who may look and act across a bot's work lines. Whether a grant
// counts is judged at each use, so a disabled account, an undone link or a deleted bot ends it with nothing written.
import type { DatabaseSync } from "node:sqlite";

import { isOperatorKey, type OperatorKey } from "../../shared/bot-operators.ts";
import type { AuditEventName } from "../../shared/identity/audit-events.ts";
import type { LineAction } from "../work-lines/access.ts";
import { appendAudit } from "./audit.ts";
import { withTransaction } from "./db.ts";

const LINE_EVENTS = {
  read: "agents.line-read", guide: "agents.line-guided", pause: "agents.line-paused", resume: "agents.line-resumed",
  cancel: "agents.line-cancelled", take: "agents.line-taken", return: "agents.line-returned", demand: "agents.line-demand-changed",
} as const satisfies Record<LineAction, AuditEventName>;

/** What this module learns from the server: the bots, the people and the links live outside it. */
export interface OperatorFacts {
  bot(botId: string): { name: string; personal: boolean } | null;
  person(personKey: string): { id: string; active: boolean } | null;
  /** An active link lets the first bot ask the second. */
  connected(fromBotId: string, toBotId: string): boolean;
}

export type SetOperatorsResult = { ok: true } | { ok: false; reason: "no-bot" } | { ok: false; reason: "personal" } | { ok: false; reason: "unknown"; who: OperatorKey };

const splitKey = (who: OperatorKey): { kind: "person" | "bot"; id: string } => {
  const at = who.indexOf(":");
  return { kind: who.slice(0, at) as "person" | "bot", id: who.slice(at + 1) };
};

export function createBotOperators(db: DatabaseSync, now: () => number = Date.now) {
  let facts: OperatorFacts | null = null;

  const granted = (botId: string): OperatorKey[] =>
    db.prepare("SELECT operator FROM bot_operators WHERE bot_id = ? ORDER BY operator").all(botId).map((row) => String(row.operator) as OperatorKey);

  /** Whether `who` could be an operator of this bot now, granted or not. */
  function counts(botId: string, who: OperatorKey): boolean {
    if (!facts || !isOperatorKey(who)) return false;
    const bot = facts.bot(botId), { kind, id } = splitKey(who);
    if (!bot || bot.personal) return false;
    if (kind === "person") return facts.person(id)?.active === true;
    return id !== botId && facts.bot(id) !== null && facts.connected(id, botId);
  }

  function record(event: "agents.operator-granted" | "agents.operator-revoked", actor: string, botId: string, botName: string, who: OperatorKey, gone?: { id: string; name: string }): void {
    const { kind, id } = splitKey(who);
    appendAudit(db, {
      actor, event, target: kind === "person" ? facts?.person(id)?.id ?? id : id,
      details: { bot: botName, botId, scope: kind, ...(kind === "bot" ? { name: gone?.id === id ? gone.name : facts?.bot(id)?.name ?? id } : {}) },
    }, now());
  }

  return {
    /** Once, by the server: until then nobody operates any bot. */
    judgeWith(next: OperatorFacts): void {
      facts = next;
    },

    /** The one answer to "does this person or bot operate this bot now?". What cannot be read is no. */
    isOperator(botId: string, who: OperatorKey): boolean {
      try {
        return db.prepare("SELECT 1 FROM bot_operators WHERE bot_id = ? AND operator = ?").get(botId, who) !== undefined && counts(botId, who);
      } catch (error) {
        console.error("the operators of a bot could not be read:", error);
        return false;
      }
    },

    list: (botId: string): { key: OperatorKey; active: boolean }[] => granted(botId).map((key) => ({ key, active: counts(botId, key) })),

    /** Makes these the bot's only operators, each change recorded in the same transaction. Whoever is new must count now;
     * one already there may stay without it. `by` is the id of the person who asks: whether they may is the caller's. */
    setOperators(botId: string, next: readonly OperatorKey[], by: string): SetOperatorsResult {
      const bot = facts?.bot(botId);
      if (!bot) return { ok: false, reason: "no-bot" };
      if (bot.personal) return { ok: false, reason: "personal" };
      return withTransaction(db, (): SetOperatorsResult => {
        const before = new Set(granted(botId)), after = new Set(next);
        const stranger = [...after].find((who) => !before.has(who) && !counts(botId, who));
        if (stranger !== undefined) return { ok: false, reason: "unknown", who: stranger };
        for (const who of before) if (!after.has(who)) {
          db.prepare("DELETE FROM bot_operators WHERE bot_id = ? AND operator = ?").run(botId, who);
          record("agents.operator-revoked", by, botId, bot.name, who);
        }
        for (const who of after) if (!before.has(who)) {
          db.prepare("INSERT INTO bot_operators (bot_id, operator, granted_by, granted_at) VALUES (?, ?, ?, ?)").run(botId, who, by, now());
          record("agents.operator-granted", by, botId, bot.name, who);
        }
        return { ok: true };
      });
    },

    /** An operator is about to use a line of the bot. Throws when it cannot be written: then they do not. */
    recordUse(botId: string, who: OperatorKey, line: { id: string; origin: string; ref: string | null }, action: LineAction): void {
      const { kind, id } = splitKey(who), of = line.origin === "person" && line.ref !== null ? facts?.person(line.ref)?.id ?? line.ref : undefined;
      withTransaction(db, () => { appendAudit(db, {
        actor: kind === "person" ? facts?.person(id)?.id ?? id : "system", event: LINE_EVENTS[action], ...(of === undefined ? {} : { target: of }),
        details: { bot: facts?.bot(botId)?.name ?? botId, botId, scope: kind, ...(kind === "bot" ? { name: facts?.bot(id)?.name ?? id } : {}), line: line.id, origin: line.origin },
      }, now()); });
    },

    /** The bot left the registry: its operators go, and it operates no other bot. */
    botGone(botId: string, name: string): void {
      withTransaction(db, () => {
        const rows = db.prepare("SELECT bot_id AS botId, operator FROM bot_operators WHERE bot_id = ? OR operator = ?").all(botId, `bot:${botId}`);
        db.prepare("DELETE FROM bot_operators WHERE bot_id = ? OR operator = ?").run(botId, `bot:${botId}`);
        for (const row of rows) {
          const operated = String(row.botId);
          record("agents.operator-revoked", "system", operated, operated === botId ? name : facts?.bot(operated)?.name ?? operated, String(row.operator) as OperatorKey, { id: botId, name });
        }
      });
    },
  };
}
export type BotOperators = ReturnType<typeof createBotOperators>;

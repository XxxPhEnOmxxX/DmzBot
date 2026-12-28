// What the records an admin reads may say on a Team Cloud (docs/team-cloud.md "Team admin"): usage, the decision log
// and admin activity. Admins read how much each person used, by person and team bot, and when a bot decided something;
// never on what, in which conversation, or anything of a person's own DmzBot. Off a team every row is read as it is.
import type { AdminActionRow } from "../admin-activity.ts";
import { routineVisible, type RoutineRef, type VisibleSet } from "../bot-visibility.ts";
import type { DecisionRow } from "../decision-log.ts";
import { isSetupField } from "../team-backup-fields.ts";
import { may, type RequestAuth } from "../request-auth.ts";
import { mayManageBot } from "./bot-manages.ts";
import { decisionWords } from "../setup-card-view.ts";
import type { OptionCardData } from "../../shared/wire.ts";
import type { AuditEvent } from "../../shared/identity/types.ts";
import { PRIVATE_ROUTINE, type UsageRow } from "../usage-ledger.ts";

/** A person's own DmzBot, to anyone else. */
export const PRIVATE_BOT = { botId: "private", botName: "Private bot" } as const;

/** The id of a bot's setup-suggestion call (side-jobs.ts): made from the bot and its apps, of no conversation anyone holds.
 * The other one-off calls are made out of somebody's conversation, and stay masked. */
const SETUP_CALL = /^setup-suggestions-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface PrivateRecordsDeps {
  visibleFor(auth: RequestAuth): VisibleSet;
  botExists(botId: string): boolean;
  routine(routineId: string): RoutineRef | undefined;
  /** The card a decision answered, while its conversation holds it. */
  card(threadId: string, requestId: string): OptionCardData | undefined;
}

/** Whether the decision's record says this reader is who acted. */
const actedBy = (auth: RequestAuth, { actor }: DecisionRow): boolean => auth.kind === "session" && actor?.kind === "session" &&
  (actor.sessionId === auth.session.id || Boolean(actor.userId && actor.userId === auth.session.userId) || Boolean(actor.email && actor.email === auth.session.email));

export function createPrivateRecords(deps: PrivateRecordsDeps) {
  /** A bot that is someone else's alone; one since deleted counts when its conversation was theirs. */
  const hidesBot = (visible: VisibleSet, botId: string | undefined, hiddenThread: boolean): boolean =>
    botId !== undefined && (deps.botExists(botId) ? !visible.bot(botId) : hiddenThread);
  /** Whether the reader is shown how this bot is set up; one that is gone is left to who manages every bot. */
  const seesSetup = (auth: RequestAuth, visible: VisibleSet, botId: string): boolean =>
    (deps.botExists(botId) ? visible.level(botId) === "edit" : mayManageBot(auth, botId));
  return {
    /** Security invariant: a row from someone else's private conversation, private routine or own DmzBot keeps its
     * amounts, time, model and person, and loses everything that says what it was: the conversation's id, the routine's
     * name and id, the bot when it is theirs alone. */
    usageRow(auth: RequestAuth) {
      const visible = deps.visibleFor(auth);
      return (row: UsageRow): UsageRow => {
        if (!visible.filtersThreads) return row;
        const setupCall = SETUP_CALL.test(row.threadId) && deps.botExists(row.botId) && visible.bot(row.botId);
        const hiddenThread = !setupCall && visible.hides(row.threadId);
        const hiddenBot = hidesBot(visible, row.botId, hiddenThread);
        const routine = row.trigger.kind === "routine" && row.trigger.routineId ? deps.routine(row.trigger.routineId) : undefined;
        const hiddenRoutine = row.trigger.kind === "routine" && (hiddenThread || hiddenBot || Boolean(routine && !routineVisible(routine, visible)));
        if (!hiddenThread && !hiddenBot && !hiddenRoutine) return row;
        const { turnId: _turnId, parent: _parent, unit, unitName, ...kept } = row;
        const person = row.trigger.email ? { email: row.trigger.email } : {};
        return {
          ...kept,
          threadId: "",
          ...(hiddenBot ? PRIVATE_BOT : unit === undefined ? {} : { unit, unitName }),
          trigger: hiddenRoutine ? { kind: "routine", ...PRIVATE_ROUTINE, ...person }
            : row.trigger.kind === "bot" || row.trigger.kind === "helper" ? { kind: row.trigger.kind, ...person } : row.trigger,
        };
      };
    },
    /** Security invariant: a decision in a conversation the reader may not see keeps its when, which team bot, which
     * tool and what was decided; never its words, where, or a bot that is someone else's alone. */
    decisionRow(auth: RequestAuth) {
      const visible = deps.visibleFor(auth);
      return (row: DecisionRow): DecisionRow => {
        // A row of no conversation may still quote somebody's private one: its words are its actor's alone.
        if (!visible.hides(row.threadId) || (!row.threadId && actedBy(auth, row))) {
          const summary = decisionWords(row, () => (row.threadId && row.requestId ? deps.card(row.threadId, row.requestId) : undefined), (id) => visible.level(id));
          return summary === row.summary ? row : { ...row, summary };
        }
        const { summary: _summary, summaryCode: _code, summaryParams: _params, rule: _rule, requestId: _requestId, ...kept } = row;
        return { ...kept, threadId: "", ...(visible.filtersThreads && hidesBot(visible, row.botId, true) ? PRIVATE_BOT : {}) };
      };
    },
    /** Security invariant: an admin action on a bot the reader may not see is not theirs to read. */
    adminActionShown(auth: RequestAuth) {
      const visible = deps.visibleFor(auth);
      const own = (row: AdminActionRow) => row.actor.kind === "bot" && hidesBot(visible, row.actor.botId, false);
      return (row: AdminActionRow): boolean => !visible.filtersThreads || !own(row) && (row.target?.kind !== "bot" || !row.target.id || !hidesBot(visible, row.target.id, false));
    },
    /** Security invariant: who audits sees that a bot changed, when, by whom and in what; what it is set up with, only who
     * edits it. Who may reach the bot (its sharing, its owner, its group) is what an audit is for, and stays. */
    adminActionRow(auth: RequestAuth) {
      const visible = deps.visibleFor(auth);
      return (row: AdminActionRow): AdminActionRow => {
        const { before, after, ...kept } = row, fields = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])];
        const hidden = row.target?.kind === "bot" ? fields.filter(isSetupField) : [];
        if (!hidden.length || (row.target?.id && seesSetup(auth, visible, row.target.id))) return row;
        const shown = (values: Record<string, unknown> | undefined) => {
          const left = Object.entries(values ?? {}).filter(([field]) => !isSetupField(field));
          return left.length ? Object.fromEntries(left) : undefined;
        };
        const was = shown(before), now = shown(after);
        return { ...kept, changed: row.changed ?? fields, ...(was ? { before: was } : {}), ...(now ? { after: now } : {}), valuesHidden: hidden };
      };
    },
    /** The same of the audit's line on the places one bot reaches, which who looks after the network sees too. */
    auditEvent(auth: RequestAuth) {
      const visible = deps.visibleFor(auth);
      return (event: AuditEvent): AuditEvent => {
        const { added, removed, ...details } = event.details;
        if (event.event !== "agents.network-changed" || details.scope !== "bot" || (added === undefined && removed === undefined) || may(auth, "agents.network")) return event;
        return seesSetup(auth, visible, String(details.botId ?? "")) ? event : { ...event, details };
      };
    },
  };
}

export type PrivateRecords = ReturnType<typeof createPrivateRecords>;

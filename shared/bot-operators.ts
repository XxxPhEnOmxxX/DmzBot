// Who operates a bot (ADR 0034): people and connected bots who may look and act across its work lines. The grant stands
// apart from the levels view, chat and edit, and gives none of them.

/** `person:` with the person's key (shared/bot-access.ts), `bot:` with the bot's id. */
export type OperatorKey = `person:${string}` | `bot:${string}`;

export const MAX_OPERATORS = 100;

export const personOperator = (personKey: string): OperatorKey => `person:${personKey}`;
export const botOperator = (botId: string): OperatorKey => `bot:${botId}`;

export const isOperatorKey = (value: unknown): value is OperatorKey => typeof value === "string" && /^(?:person|bot):[\w-]{1,128}$/.test(value);

export interface OperatorView {
  key: OperatorKey;
  name: string;
  /** The grant stands but counts for nothing now: a disabled account, or no active link. Told only to who may change it. */
  inactive?: true;
}

/** `GET` and `PUT /api/bots/:id/operators`. `connectable`: the connected bots that may be made operators, to who may change the list. */
export interface BotOperatorsView { operators: OperatorView[]; mayChange: boolean; connectable?: { id: string; name: string }[] }

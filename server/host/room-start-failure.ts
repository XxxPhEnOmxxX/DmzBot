// A room turn that cannot start is told as a one-on-one conversation's is (2026-12-17-24): the bot's owner gets the
// failure (the inbox takes it from there, host/person-inbox.ts) and a problem report is filed, with who asked, so they
// hear too (host/chief-notices.ts).
import { TurnAuthenticationRefusedError, TurnUsageLimitRefusedError } from "../contracts.ts";
import type { IncidentKind } from "../incidents.ts";
import { buildNotification, type Notification } from "../notify.ts";
import { redactSecretsInText } from "../redact.ts";
import type { BotRecord } from "../store.ts";

export interface RoomStartFailureDeps {
  notify(notification: Notification | null): void;
  reportIncident(input: { kind: IncidentKind; bot: BotRecord; threadId: string; detail: string; askedBy?: string | null }): void;
  /** A sign-out or a usage limit is told once a stretch, not once a turn. */
  firstIncident(scope: "signed-out" | TurnUsageLimitRefusedError["scope"], resetsAt: number | undefined): boolean;
}

export function tellRoomStartFailure(deps: RoomStartFailureDeps, turn: {
  bot: BotRecord; group: { id: string; name: string }; threadId: string; message: string; error?: unknown; askedBy: string | null;
  /** A card's continuation, work handed on and a routine's run are reported where they started. */
  reportedElsewhere: boolean;
}): void {
  if (turn.reportedElsewhere) return;
  const { bot, threadId, error } = turn;
  const limited = error instanceof TurnUsageLimitRefusedError ? error : null;
  const scope = limited ? limited.scope : error instanceof TurnAuthenticationRefusedError ? "signed-out" as const : null;
  if (scope && !deps.firstIncident(scope, limited?.resetsAt)) return;
  deps.notify(buildNotification("turn-failed", bot, threadId, redactSecretsInText(turn.message, bot.id), {
    avatarUrl: bot.avatarUrl, group: { id: turn.group.id, name: turn.group.name },
  }));
  deps.reportIncident({ kind: "could-not-start", bot, threadId, detail: turn.message, askedBy: turn.askedBy });
}

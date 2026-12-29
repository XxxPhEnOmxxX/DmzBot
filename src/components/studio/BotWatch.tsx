import { memo, useEffect, useMemo } from "react";
import type { Bot } from "@/state/store";
import { useBotState, type BotState, type Held } from "@/lib/studio/bot-state";
import { newestReply, type BotReading, type Happenings } from "@/lib/studio/happenings";

/** Follows one bot without drawing anything, in view or not: a bot that called while it was off the screen has its
 * balloon when it comes in. */
export const BotWatch = memo(function BotWatch({ bot, held, handed, open, happenings, onState }: {
  bot: Bot;
  held?: Held;
  /** Whom its work is with (`handedTo`), or nothing while the map does not know. */
  handed?: BotReading["handed"];
  /** Its conversation is on the screen. */
  open?: boolean;
  happenings: Happenings;
  onState?: (botId: string, state: BotState) => void;
}) {
  const { id, messages, activeLeafId, settingsOnly } = bot, { state, stopped } = useBotState(bot, held);
  const newest = useMemo(() => newestReply({ messages, activeLeafId, settingsOnly }), [messages, activeLeafId, settingsOnly]);
  const reply = stopped ? null : newest;

  useEffect(() => { onState?.(id, state); }, [id, state, onState]);
  useEffect(() => { happenings.note(id, { state, reply, handed, open }); });
  useEffect(() => { if (open) happenings.opened(id); }, [happenings, id, open]);
  useEffect(() => () => happenings.forget(id), [happenings, id]);
  return null;
});

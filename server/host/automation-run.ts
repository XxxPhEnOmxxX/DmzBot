// The automation run whose own turn is calling, of an entry channel or of a routine: what a number it writes first to is
// proved against (spec 2026-12-27-97, section 2). Which kind of automation may write is the mandate's to say.
// Security invariant: the same proof a channel's run gives (routes/channel-event.ts, `ownRunOf`), so a run that only
// waits in a conversation where a person talks is nobody's turn.
import { type ChannelEventCaller, ownRunOf, type OwnRunDeps } from "../routes/channel-event.ts";

export function automationRunOf(caller: ChannelEventCaller, deps: OwnRunDeps): { id: string; channel: string } | null {
  const own = ownRunOf(caller, deps);
  return own && { id: own.run.id, channel: own.run.routineId };
}

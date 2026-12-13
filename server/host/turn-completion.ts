type Terminal = { ok: boolean; turnId?: string; stopReason?: string | null; denials?: string[] };
type Signals = { turnId?: string; personStopped: boolean; stopped: boolean; replayed: boolean };

export function classifyCompletion(event: Terminal, signals: Signals) {
  const clientStopped = signals.personStopped || signals.stopped;
  const stopped = event.stopReason === "interrupted" || clientStopped;
  const success = !!event.turnId && event.turnId === signals.turnId && event.ok && !stopped && !signals.replayed
    && !event.denials?.length && (!event.stopReason || ["end_turn", "stop", "completed"].includes(event.stopReason));
  return { success, stopped, clientStopped, personStopped: signals.personStopped };
}

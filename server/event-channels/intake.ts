import type { Intake } from "./connector.ts";
import { decide } from "./engine.ts";
import type { Applied, EventChannels } from "./store.ts";

export interface IntakeOptions {
  /** After the event is stored: runs to cancel, and maybe a batch to wait for. What it throws does not undo the event. */
  stored?(channel: string, applied: Applied): void;
}

export function createIntake(store: EventChannels, { stored }: IntakeOptions = {}): Intake {
  const flowOf = (id: string) => store.get(id)?.flow;
  return {
    take(id, delivery) {
      const flow = flowOf(id);
      if (!flow) throw Object.assign(new Error("There is no such channel."), { status: 404 });
      const applied = store.apply(id, (known) => decide(flow, delivery, known));
      try { stored?.(id, applied); } catch (error) { console.error(`event channels: ${id} stored an event, and what follows it failed`, error); }
      return applied;
    },
    unreadable(id) {
      store.apply(id, () => ({ omitted: 0, outcomes: [{ event: null, subject: null, effect: { is: "unexpected", what: "body" }, steps: [] }] }));
    },
  };
}

import type { Intake } from "./connector.ts";
import { decide } from "./engine.ts";
import type { Applied, EventChannels } from "./store.ts";

export interface IntakeOptions {
  /** After the event is stored: runs to cancel, and maybe a batch to wait for. What it throws does not undo the event. */
  stored?(channel: string, applied: Applied): void;
}

export function createIntake(store: EventChannels, { stored }: IntakeOptions = {}): Intake {
  return {
    take(id, delivery) {
      const channel = store.get(id);
      if (!channel) throw Object.assign(new Error("There is no such channel."), { status: 404 });
      if (channel.state === "draft") { store.collect(id, delivery); return { results: [], cancelled: [] }; }
      const applied = store.apply(id, (known) => decide(channel.flow, delivery, known), delivery);
      try { stored?.(id, applied); } catch (error) { console.error(`event channels: ${id} stored an event, and what follows it failed (${error instanceof Error ? error.name : "error"})`); }
      return applied;
    },
    unreadable(id) {
      if (store.get(id)?.state === "draft") return;
      store.apply(id, () => ({ omitted: 0, outcomes: [{ event: null, subject: null, effect: { is: "unexpected", what: "body" }, steps: [] }] }));
    },
  };
}

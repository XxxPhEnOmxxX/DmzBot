// An automation writes first only to a number its authorised source brought (spec 2026-12-27-97, section 2 and U2).
// Security invariants: the number is proved by the events of the very run that is calling, never by what the model read
// or wrote elsewhere; only an event from outside counts, since a bot writes the others; only a whole value counts.
import type { Mandate, TurnRef } from "../../shared/mandate.ts";
import type { BatchEvent } from "../event-channels/batches.ts";

export interface MessengerSourceDeps {
  mandate(automation: string): Mandate | undefined;
  /** The entry channel's run whose own turn is calling (routes/channel-event.ts, `channelRunOf`), or null. */
  runOf(turn: TurnRef): { id: string; channel: string } | null;
  /** What that run was told about; null once it ended. */
  events(run: string): readonly BatchEvent[] | null;
}

export type SourceAnswer = "proven" | "not-authorised" | "tool-source" | "no-run" | "not-in-source";

const PHONE = /^\+?\d(?:[\s().-]*\d){7,14}$/;
const digits = (value: unknown): string | null => {
  const text = typeof value === "number" ? String(value) : typeof value === "string" ? value.trim() : "";
  return PHONE.test(text) ? text.replace(/\D/g, "") : null;
};

export function createMessengerSource(deps: MessengerSourceDeps) {
  return function proves(turn: TurnRef, automation: string, phone: string): SourceAnswer {
    const mandate = deps.mandate(automation), outside = mandate?.writeOutside;
    if (!outside || !mandate.classes.includes("send-pay")) return "not-authorised";
    const { source } = outside;
    if (source.kind !== "event") return "tool-source";
    const run = deps.runOf(turn), events = run?.channel === automation ? deps.events(run.id) : null;
    if (!events) return "no-run";
    const wanted = digits(phone);
    const brought = wanted !== null && events.some((event) => event.outside === true && event.fields.some((field) => field.name === source.field && "value" in field && !field.kept && digits(field.value) === wanted));
    return brought ? "proven" : "not-in-source";
  };
}

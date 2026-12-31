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

export type SourceAnswer = "proven" | "not-authorised" | "tool-source" | "no-run" | "not-in-source" | "no-country" | "invalid-number";

/** E.164: the country code counts. */
const E164_MAX = 15;
const PHONE = /^[+(]?\d(?:[\s().-]*\d){7,14}$/;
/** A whole value that is a phone: `coded` when it says its country with +. */
const written = (value: unknown): { digits: string; coded: boolean } | null => {
  const text = typeof value === "number" ? String(value) : typeof value === "string" ? value.trim() : "";
  return PHONE.test(text) ? { digits: text.replace(/\D/g, ""), coded: text.startsWith("+") } : null;
};

/** Security invariant: the country is never guessed. A value with + stands as it came; one without is read with the country
 * the authorisation declares, and is never taken to hold a code already; with no country declared it is no number. */
export function fullNumber(value: unknown, country: string | undefined): string | null {
  const one = written(value);
  if (!one) return null;
  const full = one.coded ? one.digits : country ? country + one.digits : null;
  return full !== null && full.length <= E164_MAX ? full : null;
}

export function createMessengerSource(deps: MessengerSourceDeps) {
  return function proves(turn: TurnRef, automation: string, phone: string): SourceAnswer {
    const mandate = deps.mandate(automation), outside = mandate?.writeOutside;
    if (!outside || !mandate.classes.includes("send-pay")) return "not-authorised";
    const { source } = outside;
    if (source.kind !== "event") return "tool-source";
    const run = deps.runOf(turn), events = run?.channel === automation ? deps.events(run.id) : null;
    if (!events) return "no-run";
    const wanted = written(phone)?.digits;
    const brought = events.flatMap((event) => (event.outside === true ? event.fields.flatMap((field) => (field.name === source.field && "value" in field && !field.kept ? [field.value] : [])) : []));
    if (wanted !== undefined && brought.some((value) => fullNumber(value, outside.defaultCountry) === wanted)) return "proven";
    if (brought.some((value) => (written(value)?.coded === false) && !outside.defaultCountry)) return "no-country";
    return brought.some((value) => written(value) && fullNumber(value, outside.defaultCountry) === null) ? "invalid-number" : "not-in-source";
  };
}

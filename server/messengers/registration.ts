// A contact someone who administers a channel registers by name and phone, where the service writes to a phone and does
// not tell who has one (spec 2026-12-27-98, section 7).
// Security invariant: what is written down of it names who did it and the channel, never the contact or the phone.
import type { MessengerDb } from "./db.ts";
import type { MessengerConnection } from "./driver.ts";
import { createWho } from "./who.ts";

export interface RegistrationDeps {
  store: MessengerDb;
  spaceOf(channel: string): string;
  connectionOf(channel: string): MessengerConnection | null;
  record(by: string, channel: string): void;
}

export function createRegistration({ store, spaceOf, connectionOf, record }: RegistrationDeps) {
  const who = createWho({ store, spaceOf, personOf: () => null });
  return {
    /** "off": the channel is not connected. "no": its connection registers nobody by phone. */
    reach(channel: string): "ok" | "off" | "no" {
      const connection = connectionOf(channel);
      return !connection ? "off" : connection.byPhone ? "ok" : "no";
    },
    known: (channel: string, phone: string): boolean => who.contactByPhone(channel, phone) !== null,
    add(by: string, channel: string, name: string, phone: string): void {
      const connection = connectionOf(channel);
      if (!connection?.byPhone) throw new Error("This channel registers nobody by phone.");
      const at = connection.byPhone(phone);
      if (store.transaction(() => who.register(channel, at, phone, name, by)).fresh) record(by, channel);
    },
  };
}
export type Registration = ReturnType<typeof createRegistration>;

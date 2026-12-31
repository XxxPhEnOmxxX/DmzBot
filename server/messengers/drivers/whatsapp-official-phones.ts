// Who was written to by their phone alone, until the service says their id (spec 2026-12-27-98, section 7). The service
// is never asked who has a phone: its first notice of what was sent, or what the person answers, brings the id.
// Privacy: a phone is kept only in the channel's sealed session, and goes to no log.
import type { DriverContext, Incoming } from "../driver.ts";
import type { News } from "./whatsapp-official-news.ts";

/** An address that is a phone: nobody's id at the service starts with a plus. */
export const BY_PHONE = /^\+[1-9]\d{6,14}$/;
const KEPT_MS = 30 * 24 * 60 * 60_000;

/** The same number as the service may give it back: Brazil's with or without the 9 before it, Mexico's with or without the 1. */
const numberOf = (phone: string): string => phone.replace(/\D/g, "").replace(/^(55\d\d)9(\d{8})$/, "$1$2").replace(/^521(\d{10})$/, "52$1");

export function createByPhone(session: DriverContext["session"]) {
  /** The messages that went to a phone, each with the address it went to. */
  const gone = (): [string, string][] => {
    const names = session.names("phone");
    return names.length ? [...session.read(names)].map(([name, value]) => [name, value.toString("utf8")]) : [];
  };
  return {
    /** Before it leaves: the notice may come before the answer. */
    sent(id: string, address: string): void {
      session.commit({ write: [{ name: `phone/${id}`, value: Buffer.from(address), conversation: address, until: Date.now() + KEPT_MS }] });
    },
    /** What to take in, before the messages of this call, of who now has an id. `kept` once it is stored: then it is not said again. */
    known({ settled, incoming }: News): { change: Incoming; kept(): void }[] {
      const all = gone();
      if (!all.length) return [];
      const found = new Map<string, { user: string; phone: string }>();
      for (const { id, user } of settled) {
        const address = user === undefined ? undefined : all.find(([name]) => name === `phone/${id}`)?.[1];
        if (address !== undefined) found.set(address, { user: user!, phone: address });
      }
      for (const message of incoming) {
        const { phone, id } = message.from;
        const address = phone === undefined ? undefined : all.find(([, at]) => numberOf(at) === numberOf(phone))?.[1];
        if (address !== undefined && !found.has(address)) found.set(address, { user: id, phone: phone! });
      }
      return [...found].map(([address, { user, phone }]) => ({
        change: { is: "renamed", id: `phone/${user}`, at: Date.now(), conversation: { id: address, kind: "direct" }, from: { id: address }, to: { id: user, phone } },
        kept: () => session.commit({ remove: gone().filter(([, at]) => at === address).map(([name]) => name) }),
      }));
    },
  };
}

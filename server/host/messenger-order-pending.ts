// The orders that had their yes and no outcome yet, kept so that a server that stops in between tells who asked
// (2026-12-27-97, D16). Security invariant: ids only, never the words, a name or a phone.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { writeFileAtomic } from "../atomic.ts";

export const PENDING_ORDERS_FILE = "messenger-orders-pending.json";

/** `request`: of the card; `thread`: where it was asked. `conversation` and `contact`: once there is one. */
export interface PendingOrder { request: string; thread: string; bot: string; person: string; conversation?: string; contact?: string }

/** `contactOf`: whom a conversation is with. */
export function createPendingOrders(dataDir: string, contactOf: (conversation: string) => string | null = () => null) {
  const file = join(dataDir, PENDING_ORDERS_FILE);
  /** Read each time: it is a few lines, and seldom. */
  function all(): PendingOrder[] {
    try {
      const saved: unknown = JSON.parse(readFileSync(file, "utf8"));
      return Array.isArray(saved) ? saved.filter((one: Partial<PendingOrder>) => [one?.request, one?.thread, one?.bot, one?.person].every((id) => typeof id === "string")) : [];
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.error("messengers: the orders without an outcome could not be read");
      return [];
    }
  }
  /** Never throws: an order goes on whatever becomes of this note. */
  function change(next: (kept: PendingOrder[]) => PendingOrder[]): void {
    const kept = all(), now = next(kept);
    if (JSON.stringify(now) === JSON.stringify(kept)) return;
    try { writeFileAtomic(file, JSON.stringify(now), { mode: 0o600 }); }
    catch (error) { console.error(`messengers: the orders without an outcome could not be saved (${error instanceof Error ? error.name : "unknown"})`); }
  }
  const whom = <T extends Pick<PendingOrder, "conversation">>(where: T): T & Pick<PendingOrder, "contact"> => {
    const contact = where.conversation === undefined ? null : contactOf(where.conversation);
    return contact === null ? where : { ...where, contact };
  };
  return {
    all,
    begin(order: PendingOrder): void { change((kept) => [...kept, whom(order)]); },
    at(request: string, where: Pick<PendingOrder, "conversation" | "contact">): void { change((kept) => kept.map((one) => (one.request === request ? { ...one, ...whom(where) } : one))); },
    done(request: string): void { change((kept) => kept.filter((one) => one.request !== request)); },
    dropContact(contact: string): void { change((kept) => kept.filter((one) => one.contact !== contact)); },
    dropBot(bot: string): void { change((kept) => kept.filter((one) => one.bot !== bot)); },
  };
}
export type PendingOrders = ReturnType<typeof createPendingOrders>;

// The order of the bots, and of the rooms, is each person's own (`bot-orders.json`, `room-orders.json`): in server mode
// everyone's, the Owner included; on a Team Cloud a User's, and an Owner's or Admin's is the team's. Whoever has never
// ordered theirs sees the fleet's own order.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import { reorderStable } from "../../shared/bot-order.ts";
import { writeFileAtomic } from "../atomic.ts";
import { personKey } from "../person-key.ts";
import { may, type RequestAuth } from "../request-auth.ts";

const fileSchema = z.object({ version: z.literal(1), orders: z.record(z.string(), z.array(z.string())) });

/** One kind of list: where each person's order of it is kept, and the frame that tells a new order of it. */
function createPersonList(dataDir: string, name: string, what: string, frame: { kind: string; ids: string }) {
  const file = join(dataDir, name);
  let orders: Record<string, string[]> = {};
  try {
    const parsed = fileSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
    if (parsed.success) orders = parsed.data.orders;
    else console.warn(`${what} orders: ${file} is not a ${what} orders file; starting fresh`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.warn(`${what} orders: ${file} is unreadable; starting fresh`);
  }
  const save = () => {
    try {
      writeFileAtomic(file, `${JSON.stringify({ version: 1, orders })}\n`, { mode: 0o600 });
    } catch (error) {
      console.warn(`${what} orders: could not save ${file}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  /** The team's list as this person orders it: what they ordered keeps its order among the places it holds in the
   * team's; what was made since keeps its place in the team's. */
  function ordered<T extends { id: string }>(person: string, items: readonly T[]): T[] {
    const own = orders[person];
    return own ? reorderStable(items, own) : [...items];
  }
  return {
    ordered,
    /** A stable partial reorder of this person's own list (shared/bot-order.ts); the whole list is kept as theirs. */
    reorder<T extends { id: string }>(person: string, items: readonly T[], ids: readonly string[]): T[] {
      const next = reorderStable(ordered(person, items), ids);
      orders[person] = next.map((item) => item.id);
      save();
      return next;
    },
    /** An order frame as this person's own list; null when it is theirs as it is. */
    ownFrame(person: string, payload: Record<string, unknown>): Record<string, unknown> | null {
      const sent = payload[frame.ids];
      if (payload.kind !== frame.kind || !orders[person] || !Array.isArray(sent)) return null;
      const ids = sent.filter((id): id is string => typeof id === "string");
      const own = ordered(person, ids.map((id) => ({ id }))).map((item) => item.id);
      return own.every((id, index) => id === ids[index]) ? null : { ...payload, [frame.ids]: own };
    },
    forgetPerson(person: string): void {
      if (!orders[person]) return;
      delete orders[person];
      save();
    },
  };
}

export function createPersonBotOrder(dataDir: string, options: { perPerson?: boolean } = {}) {
  /** An admin's order is the team's only on a Team Cloud. */
  const theirOwn = (admin: boolean) => options.perPerson === true || !admin;
  const bots = createPersonList(dataDir, "bot-orders.json", "bot", { kind: "bots.order", ids: "botIds" });
  const rooms = createPersonList(dataDir, "room-orders.json", "room", { kind: "groups.order", ids: "groupIds" });
  return {
    ordered: bots.ordered,
    reorder: bots.reorder,
    ownOrderFrame: bots.ownFrame,
    rooms,
    /** Whose own order a request reads and writes; null where it is the fleet's own. */
    personOf: (auth: RequestAuth): string | null => (auth.kind === "session" && theirOwn(may(auth, "bots.manage")) ? personKey(auth.session) : null),
    /** An order frame as that person's stream should get it; null when it goes as it is. */
    streamFrame(client: { person?: Parameters<typeof personKey>[0]; admin: boolean }, payload: Record<string, unknown>): Record<string, unknown> | null {
      if (!client.person || !theirOwn(client.admin)) return null;
      const person = personKey(client.person);
      return bots.ownFrame(person, payload) ?? rooms.ownFrame(person, payload);
    },
    forgetPerson(person: string): void {
      bots.forgetPerson(person);
      rooms.forgetPerson(person);
    },
  };
}

export type PersonBotOrder = ReturnType<typeof createPersonBotOrder>;

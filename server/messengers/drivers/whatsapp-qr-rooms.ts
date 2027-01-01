// The groups of the account, in the thread. Privacy: who is in one is held in memory alone, and only for a while.
import { areJidsSameUser, jidDecode, type GroupMetadata, type WASocket } from "baileys";

import type { LineOrder, LineSays } from "./whatsapp-qr-link.ts";
import { entriesOf } from "./whatsapp-qr-news.ts";

/** How long the list of who is there serves, when no event says it changed. */
const ROSTER_MS = 5 * 60_000;

export interface RoomsDeps {
  socket(): WASocket;
  say(what: LineSays): void;
  /** The account, by its hidden id and by its phone. */
  me(): { id: string; lid?: string | undefined };
}
type Standing = { announce: boolean; suspended: boolean };

export function createRooms({ socket, say, me }: RoomsDeps) {
  const rosters = new Map<string, { at: number; data: GroupMetadata }>(), standings = new Map<string, Standing>();
  // The library tells itself apart only by the phone, so both are compared here.
  const isMe = (...who: (string | null | undefined)[]) => who.some((one) => one && [me().id, me().lid].some((own) => own && areJidsSameUser(one, own)));

  function keep(data: GroupMetadata): GroupMetadata {
    rosters.set(data.id, { at: Date.now(), data });
    standings.set(data.id, { announce: data.announce === true, suspended: data.suspended === true });
    return data;
  }
  async function roster(jid: string): Promise<GroupMetadata> {
    const had = rosters.get(jid);
    return had && Date.now() - had.at < ROSTER_MS ? had.data : keep(await socket().groupMetadata(jid));
  }
  /** Whether the account may write there; what cannot be told counts against it. */
  async function writes(jid: string): Promise<boolean> {
    const { announce, suspended } = standings.get(jid) ?? { announce: false, suspended: false };
    if (suspended) return false;
    if (!announce) return true;
    try { return (await roster(jid)).participants.some((one) => one.admin && isMe(one.id, one.lid, one.phoneNumber)); }
    catch { return false; }
  }
  const state = async (id: string) => say({ say: "room", id, what: "state", writes: await writes(id) });
  const joined = async (id: string, by: string | undefined) => {
    let name: string | undefined;
    try { name = (await roster(id)).subject; } catch { /* Not everything that tells of a group says what it is called. */ }
    say({ say: "room", id, what: "joined", ...(by ? { by } : {}), ...(name ? { name } : {}) });
  };

  function watch(): void {
    const { ev } = socket();
    // The event of who came has no id of its own; the stub message of the same notice has, and its time.
    ev.on("messages.upsert", ({ messages }) => {
      for (const stub of messages) {
        const found = entriesOf(stub, jidDecode(me().lid)?.user ?? "", (jid) => isMe(jid));
        if (found) say({ say: "entered", id: found.group, entries: found.entries });
      }
    });
    ev.on("groups.upsert", (groups) => {
      for (const group of groups) {
        keep(group);
        void joined(group.id, (group as GroupMetadata & { author?: string }).author).then(() => (group.announce || group.suspended ? state(group.id) : undefined));
      }
    });
    ev.on("group-participants.update", ({ id, author, participants, action }) => {
      // The list changed: it is asked again when it is next needed.
      rosters.delete(id);
      if (!participants.some((one) => isMe(one.id, one.lid, one.phoneNumber))) return;
      if (action === "add") void joined(id, author);
      else if (action === "remove") {
        standings.delete(id);
        say({ say: "room", id, what: "left", ...(author ? { by: author } : {}) });
      } else if (action === "promote" || action === "demote") void state(id);
    });
    ev.on("groups.update", (groups) => {
      for (const { id, announce, suspended, subject } of groups) {
        if (!id) continue;
        if (subject !== undefined) rosters.delete(id);
        if (announce === undefined && suspended === undefined) continue;
        const had = standings.get(id) ?? { announce: false, suspended: false };
        standings.set(id, { announce: announce ?? had.announce, suspended: suspended ?? had.suspended });
        void state(id);
      }
    });
  }

  async function ask(order: Extract<LineOrder, { do: "leave-group" | "groups" }>): Promise<void> {
    let value: boolean | { id: string; name: string }[] | null = order.do === "groups" ? null : false;
    try {
      if (order.do === "leave-group") {
        await socket().groupLeave(order.id);
        rosters.delete(order.id);
        value = true;
      } else {
        const all = Object.values(await socket().groupFetchAllParticipating());
        value = all.filter((group) => group.participants.some((one) => isMe(one.id, one.lid, one.phoneNumber))).map((group) => ({ id: keep(group).id, name: group.subject }));
      }
    } catch { /* As `value` already says. */ }
    say({ say: "asked", ask: order.ask, value });
  }

  return {
    watch, ask,
    /** What the library asks before it sends to a group. */
    roster: async (jid: string): Promise<GroupMetadata | undefined> => { try { return await roster(jid); } catch { return undefined; } },
  };
}
export type Rooms = ReturnType<typeof createRooms>;

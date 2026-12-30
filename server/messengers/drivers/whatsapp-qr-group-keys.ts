// The keys a group's messages are opened with are named after the group, who writes in it and their device. Security: of
// a group not let in they are held in memory alone (2026-12-27-96). What is lost with them is asked for again by the
// library. The session with that person's device is the person's, as of a direct conversation, and stays on disk.
import type { DriverContext, SessionEntry } from "../driver.ts";

/** How much is held of the groups not let in: past a cap, what was least lately written goes. */
export const HELD = { groups: 64, "sender-key": 256, "message-secret": 64 };

type Kind = "sender-key" | "message-secret";
const KINDS: readonly Kind[] = ["sender-key", "message-secret"];

export function groupOf(name: string): { kind: Kind; jid: string } | null {
  const found = /^(sender-key|message-secret)\/(\d[\d-]*@g\.us)/.exec(name.replace(/%([0-9a-f]{2})/gi, (_all, code: string) => String.fromCharCode(Number.parseInt(code, 16))));
  return found ? { kind: found[1] as Kind, jid: found[2]! } : null;
}

export function createGroupKeys({ session, account, keeps, closing }: {
  session: DriverContext["session"];
  /** Null while it is not known, and then nothing is let in. */
  account(): string | null;
  keeps(conversation: string): boolean;
  /** A connection that closes is told that nothing is let in, which is no reason to forget a key. */
  closing(): boolean;
}) {
  const held = new Map<string, Map<string, SessionEntry>>();
  const letIn = (jid: string) => { const me = account(); return me !== null && keeps(`${me}/${jid}`); };
  const find = (name: string) => { const group = groupOf(name); return group ? held.get(group.jid)?.get(name) : undefined; };

  function forget(name: string): void {
    const group = groupOf(name), mine = group ? held.get(group.jid) : undefined;
    if (mine?.delete(name) && mine.size === 0) held.delete(group!.jid);
  }
  function hold({ kind, jid }: { kind: Kind; jid: string }, entry: SessionEntry): void {
    const mine = held.get(jid) ?? new Map<string, SessionEntry>();
    held.delete(jid);
    held.set(jid, mine);
    mine.delete(entry.name);
    mine.set(entry.name, entry);
    const same = [...mine.keys()].filter((name) => groupOf(name)!.kind === kind);
    if (same.length > HELD[kind]) mine.delete(same[0]!);
    if (held.size > HELD.groups) held.delete(held.keys().next().value!);
    
  }

  const kept: DriverContext["session"] = {
    read(names) {
      const found = session.read(names);
      for (const name of names) { const one = find(name); if (one) found.set(name, one.value); }
      return found;
    },
    names(kind) {
      const inMemory = [...held.values()].flatMap((mine) => [...mine.keys()]).filter((name) => name.startsWith(`${kind}/`));
      return [...new Set([...session.names(kind), ...inMemory])];
    },
    commit({ write = [], remove = [] }) {
      const disk: SessionEntry[] = [], aside: [{ kind: Kind; jid: string }, SessionEntry][] = [], gone = [...remove];
      for (const entry of write) {
        const group = groupOf(entry.name);
        if (!group || letIn(group.jid)) disk.push(entry);
        else {
          aside.push([group, entry]);
          // What was kept while it was let in goes too.
          if (!closing()) gone.push(entry.name);
        }
      }
      session.commit({ write: disk, remove: gone });
      for (const name of [...remove, ...disk.map(({ name }) => name)]) forget(name);
      for (const [group, entry] of aside) hold(group, entry);
    },
  };

  return {
    session: kept,
    /** Puts on disk what is held of a group now let in, and takes off it what is of a group no longer. */
    settle(): void {
      if (closing() || account() === null) return;
      // Asked once of each group, however many parts it has.
      const asked = new Map<string, boolean>();
      const stays = (jid: string) => asked.get(jid) ?? asked.set(jid, letIn(jid)).get(jid)!;
      for (const [jid, mine] of held) {
        if (!stays(jid)) continue;
        session.commit({ write: [...mine.values()] });
        held.delete(jid);
      }
      for (const kind of KINDS) {
        const out = session.names(kind).filter((name) => { const group = groupOf(name); return group !== null && !stays(group.jid); });
        if (!out.length) continue;
        // A secret only serves who reads the group. A key still opens what comes while the account is in it.
        const values = kind === "sender-key" ? session.read(out) : new Map<string, Buffer>();
        session.commit({ remove: out });
        for (const [name, value] of values) hold(groupOf(name)!, { name, value });
      }
    },
  };
}

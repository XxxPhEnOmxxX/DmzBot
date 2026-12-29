import { describe, expect, it } from "vitest";

import type { DriverContext, SessionEntry } from "../driver.ts";
import { createGroupKeys, HELD } from "./whatsapp-qr-group-keys.ts";

const GROUP = "120363000000000001@g.us";
const keyOf = (group: string, member: number) => `sender-key/${group}::${member}_1::0`;
const entry = (name: string): SessionEntry => ({ name, value: Buffer.from(name) });

function fixture() {
  const disk = new Map<string, Buffer>(), allowed = new Set<string>();
  const session: DriverContext["session"] = {
    read: (names) => new Map(names.flatMap((name) => (disk.has(name) ? [[name, disk.get(name)!] as const] : []))),
    names: (kind) => [...disk.keys()].filter((name) => name.startsWith(`${kind}/`)),
    commit({ write = [], remove = [] }) { for (const name of remove) disk.delete(name); for (const { name, value } of write) disk.set(name, value); },
  };
  let closing = false, account: string | null = "1";
  const keys = createGroupKeys({ session, account: () => account, keeps: (conversation) => allowed.has(conversation), closing: () => closing });
  return { disk, allowed, keys, close: () => { closing = true; }, unknown: () => { account = null; } };
}

describe("the keys of the groups of a WhatsApp account", () => {
  it("holds, of a group not let in, no more than its cap, and lets the oldest go", () => {
    const f = fixture(), names = Array.from({ length: HELD["sender-key"] + 1 }, (_, member) => keyOf(GROUP, member));
    for (const name of names) f.keys.session.commit({ write: [entry(name)] });
    expect(f.disk.size).toBe(0);
    expect(f.keys.session.names("sender-key")).toEqual(names.slice(1));
  });

  it("holds the keys of no more groups than its cap", () => {
    const f = fixture(), names = Array.from({ length: HELD.groups + 1 }, (_, group) => keyOf(`${group}@g.us`, 1));
    for (const name of names) f.keys.session.commit({ write: [entry(name)] });
    expect(f.keys.session.names("sender-key")).toEqual(names.slice(1));
  });

  it("knows the group of a secret by its name, however it is written", () => {
    const f = fixture();
    f.keys.session.commit({ write: [entry(`message-secret/${GROUP}_55@s.whatsapp.net_A`), entry(`message-secret/${GROUP.replace("@", "%40")}_55_B`), entry("message-secret/55@s.whatsapp.net_C")] });
    expect([...f.disk.keys()]).toEqual(["message-secret/55@s.whatsapp.net_C"]);
  });

  it("takes nothing off the disk while the connection closes, or before it knows its account", () => {
    for (const end of ["close", "unknown"] as const) {
      const f = fixture(), name = keyOf(GROUP, 1);
      f.disk.set(name, Buffer.from("k"));
      f[end]();
      f.keys.settle();
      expect(f.disk.has(name)).toBe(true);
    }
  });
});

import { rmSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DATA_DIR } from "../config.ts";
import { personKeyOf } from "../person-key.ts";
import { Store } from "../store.ts";
import { nameSharingByPerson } from "./person-sharing.ts";

const ANA = personKeyOf("ana"), DIEGO = personKeyOf("diego");
const people = { keyOfEmail: (email: string) => ({ "ana@acme.test": ANA, "diego@acme.test": DIEGO })[email] ?? null };

let lines: string[];
beforeEach(() => {
  rmSync(DATA_DIR, { recursive: true, force: true });
  lines = [];
  vi.spyOn(console, "log").mockImplementation((line: unknown) => { lines.push(String(line)); });
});
afterEach(() => { vi.restoreAllMocks(); });

const newStore = () => new Store(() => ({ instanceId: "claude", model: "claude-sonnet-5" }));

describe("bots shared by address, opened in server mode", () => {
  it("names each person by their key, drops an address without an account, and logs only how many", () => {
    const store = newStore();
    const listed = store.createBot({ name: "Listed", visibility: { people: ["ana@acme.test", "gone@acme.test", "@acme.test"] } });
    const other = store.createBot({ name: "Other", visibility: { people: ["gone@acme.test", "left@acme.test"] } });
    nameSharingByPerson(store, people);
    expect(store.bot(listed.id)).toMatchObject({ access: { everyone: "none", people: { [ANA]: "chat", "@acme.test": "chat" } }, visibility: { people: [ANA, "@acme.test"] } });
    expect(store.bot(other.id), "nobody left is nobody, never everyone").toMatchObject({ access: { everyone: "none", people: {} }, visibility: "admins" });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("2");
    expect(lines[0]).not.toContain("@");
  });

  it("keeps what everyone and admins meant, a bot without sharing, and one that already has levels", () => {
    const store = newStore();
    const open = store.createBot({ name: "Open" });
    const admins = store.createBot({ name: "Admins", visibility: "admins" });
    const levels = store.createBot({ name: "Levels" });
    store.patchBot(open.id, { visibility: "everyone" });
    store.patchBot(levels.id, { access: { everyone: "none", people: { [DIEGO]: "view" } }, visibility: { people: [DIEGO] } });
    const plain = store.createBot({ name: "Plain" });
    nameSharingByPerson(store, people);
    expect(store.bot(open.id)).toMatchObject({ access: { everyone: "chat", people: {} }, visibility: "everyone" });
    expect(store.bot(admins.id)).toMatchObject({ access: { everyone: "none", people: {} }, visibility: "admins" });
    expect(store.bot(levels.id)).toMatchObject({ access: { everyone: "none", people: { [DIEGO]: "view" } }, visibility: { people: [DIEGO] } });
    expect([store.bot(plain.id)!.access, store.bot(plain.id)!.visibility]).toEqual([undefined, undefined]);
    expect(lines).toEqual([]);
  });

  it("names the people of a room's own limit the same way, so its readers keep the room", () => {
    const store = newStore();
    const bot = store.createBot({ name: "Listed", visibility: { people: ["ana@acme.test", "diego@acme.test"] } });
    const room = store.createGroup("Launch", [bot.id]);
    store.patchGroup(room.id, { audienceFloor: { people: ["ana@acme.test", "gone@acme.test"] } });
    nameSharingByPerson(store, people);
    expect(store.group(room.id)!.audienceFloor).toEqual({ people: [ANA] });
    expect(lines).toHaveLength(1);
  });

  it("changes nothing the second time", () => {
    const store = newStore();
    const bot = store.createBot({ name: "Listed", visibility: { people: ["ana@acme.test", "gone@acme.test"] } });
    nameSharingByPerson(store, people);
    const after = structuredClone(store.bot(bot.id));
    nameSharingByPerson(store, people);
    expect(store.bot(bot.id)).toEqual(after);
    expect(lines).toHaveLength(1);
  });
});

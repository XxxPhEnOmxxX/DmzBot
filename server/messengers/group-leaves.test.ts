// What is kept of a group deleted while its channel was down, until the bot leaves it (spec 2026-12-27-96, U2).
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { openMessengers, type MessengerDb } from "./db.ts";
import type { Incoming } from "./driver.ts";
import { createGroupLeaves } from "./group-leaves.ts";
import { createVault } from "./secrets.ts";

const GROUP = "900:-7005550123", OTHER = "900:-55";
let dir: string, store: MessengerDb, lets: boolean, asked: string[], at: number;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "dmz-group-leaves-")); store = openMessengers(dir); lets = true; asked = []; at = 1_000; });
afterEach(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
const make = (left?: (channel: string, group: string) => void) => createGroupLeaves({ store, leave: async (channel, group) => { asked.push(`${channel} ${group}`); return lets; }, left, now: () => at });
const rows = () => Number(store.db.prepare("SELECT count(*) AS n FROM group_leaves").get()!.n);
const news = (is: string, more: object = {}, id = GROUP) => ({ is, id: "1", at: at + 1, conversation: { id, kind: "group" }, from: { id: "7" }, ...more }) as unknown as Incoming;

describe("a group deleted while its channel was down", () => {
  it("is kept by the id that leaving takes, sealed, and by nothing else", () => {
    make().add("office", GROUP);
    store.close();
    for (const file of readdirSync(dir)) expect(readFileSync(join(dir, file)).includes("7005550123"), file).toBe(false);
    store = openMessengers(dir);
    expect(Object.keys(store.db.prepare("SELECT * FROM group_leaves").get()!)).toEqual(["channel", "ref", "sealed", "left_at"]);
  });

  it("is left when asked, once, and again only while the service does not let it go", async () => {
    const leaves = make();
    leaves.add("office", GROUP);
    lets = false;
    await leaves.settle("office");
    lets = true;
    await leaves.settle("office");
    await leaves.settle("office");
    expect(asked).toEqual([`office ${GROUP}`, `office ${GROUP}`]);
  });

  it("lets go of what is heard of it, of no other group nor channel, and has the bot leave", async () => {
    const leaves = make();
    leaves.add("office", GROUP);
    expect([leaves.heard("office", news("message", {}, OTHER)), leaves.heard("home", news("message"))]).toEqual([false, false]);
    expect(leaves.heard("office", news("message"))).toBe(true);
    await vi.waitFor(() => expect(asked).toEqual([`office ${GROUP}`]));
  });

  it("lets go of what was said before the bot left and arrives after, and hears the group once it is put there again", async () => {
    const leaves = make(), before = news("message");
    leaves.add("office", GROUP);
    at = 5_000;
    await leaves.settle("office");
    expect(leaves.heard("office", before)).toBe(true);
    expect(leaves.heard("office", news("joined", { bot: true }))).toBe(false);
    expect(rows()).toBe(0);
  });

  it("goes with the news that the bot is out, or a day after leaving", async () => {
    const leaves = make();
    leaves.add("office", GROUP);
    expect(leaves.heard("office", news("left"))).toBe(true);
    expect(rows()).toBe(0);
    leaves.add("office", GROUP);
    await leaves.settle("office");
    at += 24 * 60 * 60_000 + 1;
    await leaves.settle("office");
    expect(rows()).toBe(0);
  });

  it("is not left once it is to stay after all, and is heard from then on", async () => {
    const leaves = make();
    leaves.add("office", GROUP);
    leaves.cancel("office", GROUP);
    await leaves.settle("office");
    expect([leaves.heard("office", news("message")), asked, rows()]).toEqual([false, [], 0]);
  });

  it("is not left when it is to stay while the leaving of another is still being asked", async () => {
    let done!: () => void;
    const leaves = createGroupLeaves({ store, leave: (channel, group) => { asked.push(`${channel} ${group}`); return asked.length > 1 ? Promise.resolve(true) : new Promise<boolean>((resolve) => { done = () => resolve(true); }); }, now: () => at });
    leaves.add("office", GROUP);
    leaves.add("office", OTHER);
    const settling = leaves.settle("office");
    const [first] = asked, stays = first === `office ${GROUP}` ? OTHER : GROUP;
    leaves.cancel("office", stays);
    done();
    await settling;
    expect(asked).toEqual([first]);
  });

  it("says, when it is to stay, whether the leaving was already being asked", async () => {
    let done!: () => void;
    const leaves = createGroupLeaves({ store, leave: () => new Promise<boolean>((resolve) => { done = () => resolve(true); }), now: () => at });
    leaves.add("office", GROUP);
    expect(leaves.cancel("office", GROUP)).toBe(false);
    leaves.add("office", GROUP);
    const settling = leaves.settle("office");
    expect(leaves.cancel("office", GROUP)).toBe(true);
    done();
    await settling;
    expect(leaves.cancel("office", GROUP)).toBe(false);
  });

  it("says that the bot is out, once the leaving is done or the service says so, and not while it refuses", async () => {
    const out: string[] = [], leaves = make((channel, group) => { out.push(`${channel} ${group}`); });
    lets = false;
    leaves.add("office", GROUP);
    await leaves.settle("office");
    expect(out).toEqual([]);
    lets = true;
    await leaves.settle("office");
    expect(out).toEqual([`office ${GROUP}`]);
    leaves.add("office", OTHER);
    leaves.heard("office", news("left", {}, OTHER));
    expect(out).toEqual([`office ${GROUP}`, `office ${OTHER}`]);
  });

  it("is followed to the id it goes on under", async () => {
    const leaves = make();
    lets = false;
    leaves.add("office", GROUP);
    expect(leaves.heard("office", news("moved", { to: OTHER }))).toBe(true);
    expect([leaves.heard("office", news("message", {}, OTHER)), leaves.heard("office", news("message"))]).toEqual([true, false]);
  });

  it("goes with its channel, and with the account that was in it", () => {
    const leaves = make(), vault = createVault(store);
    for (const channel of ["office", "home", "gone"]) leaves.add(channel, GROUP);
    leaves.clear("home");
    vault.forget("office");
    vault.keepOnly(["home"]);
    expect(rows()).toBe(0);
  });
});

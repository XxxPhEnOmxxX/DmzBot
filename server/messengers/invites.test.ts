import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { openMessengers } from "./db.ts";
import type { Sender } from "./driver.ts";
import { createSimulated } from "./drivers/simulated.ts";
import { createInvites, serviceOf, type LinkedPeople } from "./invites.ts";
import { openSender, sealSender } from "./sender.ts";
import { PROFILES } from "./testing/profiles.ts";

const ends: (() => void)[] = [];
afterEach(() => { for (const end of ends.splice(0)) end(); });

const LIA: Sender = { id: "id-1", name: "Lia", phone: "+5511987654321" };
const TOKEN = "abcdefghijklmnopqrstuv";

function fixture(more: Partial<LinkedPeople> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-invites-")), store = openMessengers(dir);
  ends.push(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  const wrote = (channel: string, sender: Sender, id = `k-${channel}`) => {
    const ref = store.refOf("one", sender.id);
    store.db.prepare("INSERT INTO contacts (id, channel, ref, sealed, first_at, last_at) VALUES (?, ?, ?, ?, 1, 1)").run(id, channel, ref, sealSender(store, "contact", id, sender));
    store.db.prepare("INSERT INTO conversations (id, channel, ref, kind, contact, sealed, last_at) VALUES (?, ?, ?, 'direct', ?, ?, 1)").run(`v-${channel}`, channel, ref, id, store.seal("conversation", `v-${channel}`, "x"));
    return id;
  };
  const people: LinkedPeople = {
    offerCode: vi.fn(() => "none" as const), bindByHand: vi.fn(),
    acceptInvite: vi.fn((_channel, sender, token) => token === TOKEN ? { is: "linked" as const, person: "p_lia", bot: "orders", ref: store.refOf("one", sender.id) } : null), ...more,
  };
  const owners = () => store.db.prepare("SELECT channel, owner, owner_since AS since FROM conversations ORDER BY channel").all().map((row) => ({ ...row }));
  return { store, people, invites: createInvites({ store, people, now: () => 7 }), wrote, owners };
}

describe("an invitation accepted", () => {
  it("gives the conversation to the bot of the invitation, on that channel alone", () => {
    const { invites, wrote, owners } = fixture();
    wrote("a", LIA);
    wrote("b", LIA);
    expect(invites.acceptInvite("a", LIA, TOKEN)).toEqual({ is: "linked", person: "p_lia", bot: "orders", ref: expect.any(String) });
    expect(owners()).toEqual([{ channel: "a", owner: "orders", since: 7 }, { channel: "b", owner: null, since: null }]);
  });

  it("moves nothing when it is refused or names no bot", () => {
    const { invites, wrote, owners } = fixture({ acceptInvite: (_channel, _sender, token) => token === TOKEN ? { is: "linked", person: "p", bot: null, ref: "r" } : { is: "taken" } });
    wrote("a", LIA);
    invites.acceptInvite("a", LIA, TOKEN);
    invites.acceptInvite("a", LIA, "another");
    expect(owners()).toEqual([{ channel: "a", owner: null, since: null }]);
  });
});

describe("what a message brings", () => {
  it("is an invitation, by the link's token or at the end of a text, or a code, or nothing", () => {
    const { invites, people } = fixture({ offerCode: vi.fn((_channel, _sender, text) => text === "123456" ? "offered" as const : text === "999999" ? "limit" as const : "none" as const) });
    expect(invites.brought("a", LIA, { startToken: TOKEN })).toMatchObject({ is: "linked", person: "p_lia" });
    expect(invites.brought("a", LIA, { text: `Server: ${TOKEN}\n` })).toMatchObject({ is: "linked" });
    expect(invites.brought("a", LIA, { startToken: "123456" })).toEqual({ is: "offered" });
    expect(invites.brought("a", LIA, { text: "123456" })).toEqual({ is: "offered" });
    expect(invites.brought("a", LIA, { text: "999999" })).toEqual({ is: "limit" });
    expect(invites.brought("a", LIA, { text: "good morning" })).toBeNull();
    expect(invites.brought("a", LIA, {})).toBeNull();
    expect(vi.mocked(people.acceptInvite).mock.calls.map(([, , token]) => token)).toEqual([TOKEN, TOKEN]);
  });
});

describe("a contact linked by hand", () => {
  it("is linked as who wrote", () => {
    const { invites, people, wrote } = fixture(), contact = wrote("a", LIA);
    invites.bindByHand("p_admin", contact, "p_lia");
    expect(people.bindByHand).toHaveBeenCalledWith("p_admin", "a", LIA, "p_lia");
  });

  it("is refused when it is not there or does not open", () => {
    const { invites, people, wrote, store } = fixture(), contact = wrote("a", LIA);
    expect(() => invites.bindByHand("p_admin", "nobody", "p_lia")).toThrow(expect.objectContaining({ code: "missing" }));
    store.db.prepare("UPDATE contacts SET sealed = ?").run(sealSender(store, "contact", "another row", LIA));
    expect(() => invites.bindByHand("p_admin", contact, "p_lia")).toThrow(expect.objectContaining({ code: "missing" }));
    expect(people.bindByHand).not.toHaveBeenCalled();
  });
});

it("a sender keeps only what the server uses, tied to its row, with a name that is safe to show", () => {
  const { store } = fixture(), sealed = sealSender(store, "contact", "k", { ...LIA, name: `\u202eLia\n${"a".repeat(200)}`, aliases: ["x"] });
  expect(openSender(store, "contact", "other", sealed)).toBeNull();
  const opened = openSender(store, "contact", "k", sealed)!;
  expect(opened).toEqual({ id: LIA.id, phone: LIA.phone, name: `Lia ${"a".repeat(76)}` });
});

it("the link carries the code alone where the service takes it apart, and after the server's name where it is the text", () => {
  const channel = { id: "c", kind: "x", settings: {} }, open = (can: (typeof PROFILES)[keyof typeof PROFILES]) => serviceOf(createSimulated({ can, space: "one" }), channel, () => "Acme");
  expect(open(PROFILES.replies).space).toBe("one");
  expect(new URL(open(PROFILES.replies).link("tok")!).searchParams.get("start")).toBe("tok");
  expect(new URL(open(PROFILES.free).link(TOKEN)!).searchParams.get("text")).toBe(`Acme: ${TOKEN}`);
  expect(new URL(open(PROFILES.free).link("123456")!).searchParams.get("text")).toBe("123456");
});

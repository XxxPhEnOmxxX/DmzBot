import { describe, expect, it } from "vitest";

import { CLOUD_NOBODY_KEY, CLOUD_OUTSIDE_KEY } from "../cloud-sharing.ts";
import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { namedPerson, personCardRefusal } from "./person-cards.ts";

const person = (userId: string, permissions: readonly string[] = [], admin = false): RequestAuth => ({
  kind: "session", via: "cookie", scopes: admin ? ["admin", "client"] : ["client"],
  session: { id: userId, userId, identityPerson: true, email: `${userId}@acme.test` }, principal: { permissions: new Set(permissions) },
}) as never;
const key = (userId: string) => personKey({ id: "", userId, identityPerson: true });

const ana = person("ana"), diego = person("diego"), manager = person("mia", ["bots.manage"]), owner = person("otto", ["server.manage"], true);

/** Where a card is: a conversation that is `privateTo` someone or nobody, read or not, with the rooms read besides. */
const place = (options: { privateTo?: string; reads?: boolean; rooms?: readonly string[] } = {}) => ({
  threadId: "here", privateTo: options.privateTo ?? null,
  visible: { thread: (id: string) => id === "here" && options.reads !== false, group: (id: string) => (options.rooms ?? []).includes(id) },
});
const refusal = (auth: RequestAuth, card: Parameters<typeof personCardRefusal>[1], known: ReadonlyArray<string | undefined>, where = place()) => personCardRefusal(auth, card, known, where);

describe("who answers a card on a server", () => {
  it("is whoever started the conversation or sent the request, and no admin in their place", () => {
    for (const known of [[key("ana"), undefined], [undefined, key("ana")], [key("sam"), key("ana")]]) {
      expect(refusal(ana, {}, known)).toBeNull();
      for (const other of [diego, manager, owner]) expect(refusal(other, {}, known)).toMatch(/person who started/);
    }
  });

  it("is whoever manages bots when neither is known", () => {
    expect(refusal(manager, {}, [undefined, undefined])).toBeNull();
    for (const other of [ana, owner]) expect(refusal(other, {}, [undefined, undefined])).toMatch(/manages bots/);
  });

  it("takes the marker of a conversation no person opened for nobody", () => {
    expect(refusal(manager, {}, [CLOUD_NOBODY_KEY, CLOUD_OUTSIDE_KEY])).toBeNull();
    expect(refusal(ana, {}, [CLOUD_NOBODY_KEY, key("ana")])).toBeNull();
    expect([namedPerson(CLOUD_NOBODY_KEY), namedPerson(CLOUD_OUTSIDE_KEY), namedPerson(undefined), namedPerson(key("ana"))]).toEqual([undefined, undefined, undefined, key("ana")]);
  });

  it("keeps the review of the bot's shared memory to whoever manages bots and reads the conversation", () => {
    const card = { teamMemoryRequest: {} };
    expect(refusal(manager, card, [key("ana")])).toBeNull();
    for (const other of [ana, owner]) expect(refusal(other, card, [key("ana")])).toMatch(/manages bots/);
    expect(refusal(manager, card, [key("ana")], place({ reads: false }))).toMatch(/manages bots/);
  });

  describe("what came in from outside", () => {
    const memory = { outsideWrite: { kind: "memory" as const } };
    const bulletin = { outsideWrite: { kind: "room-bulletin" as const, roomId: "launch" } };

    it("is saved into memory from a private chat by its person alone, without bots.manage", () => {
      const mine = place({ privateTo: key("ana") });
      expect(refusal(ana, memory, [], mine)).toBeNull();
      for (const other of [diego, manager, owner]) expect(refusal(other, memory, [key("diego")], mine)).toMatch(/private chat/);
    });

    it("is saved into memory from a shared chat or a room by whoever manages bots and reads it", () => {
      for (const where of [place(), place({ privateTo: CLOUD_NOBODY_KEY })]) {
        expect(refusal(manager, memory, [key("ana")], where)).toBeNull();
        for (const other of [ana, owner]) expect(refusal(other, memory, [key("ana")], where)).toMatch(/manages bots/);
      }
      expect(refusal(manager, memory, [], place({ reads: false }))).toMatch(/manages bots/);
    });

    it("goes to a room's board only through whoever manages bots and reads both the conversation and the room", () => {
      expect(refusal(manager, bulletin, [], place({ rooms: ["launch"] }))).toBeNull();
      expect(refusal(ana, bulletin, [key("ana")], place({ rooms: ["launch"] }))).toMatch(/manages bots/);
      expect(refusal(ana, bulletin, [key("ana")], place({ privateTo: key("ana"), rooms: ["launch"] }))).toMatch(/manages bots/);
      expect(refusal(manager, bulletin, [], place({ rooms: [] }))).toMatch(/manages bots/);
      expect(refusal(manager, bulletin, [], place({ reads: false, rooms: ["launch"] }))).toMatch(/manages bots/);
    });
  });
});

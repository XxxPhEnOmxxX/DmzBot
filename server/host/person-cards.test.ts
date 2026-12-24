import { describe, expect, it } from "vitest";

import { CLOUD_NOBODY_KEY, CLOUD_OUTSIDE_KEY } from "../cloud-sharing.ts";
import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { readBotResponsibilityWith } from "../bot-responsibility.ts";
import { namedPerson, personCardRefusal } from "./person-cards.ts";

const person = (userId: string, permissions: readonly string[] = []): RequestAuth => ({
  kind: "session", via: "cookie",
  session: { id: userId, userId, identityPerson: true, email: `${userId}@acme.test` }, principal: { permissions: new Set(permissions) },
}) as never;
const key = (userId: string) => personKey({ id: "", userId, identityPerson: true });

const ana = person("ana"), diego = person("diego"), manager = person("mia", ["bots.manage"]), owner = person("otto", ["server.manage"]);

/** Where a card is: a conversation read or not. */
const place = (options: { asked?: string | null; reads?: boolean; skillOwner?: string } = {}) => ({
  skillOwner: options.skillOwner ?? null,
  threadId: "here", asked: options.asked === undefined ? key("sue") : options.asked,
  visible: { thread: (id: string) => id === "here" && options.reads !== false },
});
const refusal = (auth: RequestAuth, card: Parameters<typeof personCardRefusal>[1], known: ReadonlyArray<string | undefined>, where = place()) => personCardRefusal(auth, card, known, where);

describe("who answers a card on a server", () => {
  it("is whoever started the conversation or sent the request, and no admin in their place", () => {
    for (const known of [[key("ana"), undefined], [undefined, key("ana")], [key("sam"), key("ana")]]) {
      expect(refusal(ana, {}, known)).toBeNull();
      for (const other of [diego, manager, owner]) expect(refusal(other, {}, known)).toMatch(/person who started/);
    }
  });

  it("is the bot's owner too, beside whoever started it or asked, and nobody in the owner's place", () => {
    const diegos = place({ asked: key("diego") });
    for (const known of [[key("ana")], []]) {
      expect(refusal(diego, {}, known, diegos)).toBeNull();
      for (const other of [manager, owner]) expect(refusal(other, {}, known, diegos)).toMatch(/owner/);
    }
    expect(refusal(ana, {}, [key("ana")], diegos)).toBeNull();
    expect(refusal(ana, {}, [], diegos)).toMatch(/owner/);
  });

  it("is whoever manages bots and reads the conversation when the bot has no active owner, beside who started it", () => {
    const ownerless = place({ asked: null });
    for (const who of [ana, manager]) expect(refusal(who, {}, [key("ana")], ownerless)).toBeNull();
    for (const other of [diego, owner]) expect(refusal(other, {}, [key("ana")], ownerless)).toMatch(/manages bots/);
    expect(refusal(manager, {}, [undefined, undefined], ownerless)).toBeNull();
    expect(refusal(manager, {}, [key("ana")], place({ asked: null, reads: false }))).toMatch(/manages bots/);
  });

  it("is nobody who does not read the conversation, whether started it, asked, or owns the bot", () => {
    const unread = place({ asked: key("diego"), reads: false });
    expect(refusal(ana, {}, [key("ana")], unread)).toMatch(/owner/);
    expect(refusal(ana, {}, [undefined, key("ana")], unread)).toMatch(/owner/);
    expect(refusal(diego, {}, [], unread)).toMatch(/owner/);
    expect(refusal(ana, {}, [key("ana")], place({ asked: null, reads: false }))).toMatch(/manages bots/);
  });

  it("takes the marker of a conversation no person opened for nobody", () => {
    expect(refusal(manager, {}, [CLOUD_NOBODY_KEY, CLOUD_OUTSIDE_KEY], place({ asked: null }))).toBeNull();
    expect(refusal(ana, {}, [CLOUD_NOBODY_KEY, key("ana")])).toBeNull();
    expect([namedPerson(CLOUD_NOBODY_KEY), namedPerson(CLOUD_OUTSIDE_KEY), namedPerson(undefined), namedPerson(key("ana"))]).toEqual([undefined, undefined, undefined, key("ana")]);
  });

  it("keeps the review of the bot's shared memory to whoever manages bots and reads the conversation", () => {
    const card = { teamMemoryRequest: {} };
    expect(refusal(manager, card, [key("ana")])).toBeNull();
    for (const other of [ana, owner]) expect(refusal(other, card, [key("ana")])).toMatch(/manages bots/);
    expect(refusal(manager, card, [key("ana")], place({ reads: false }))).toMatch(/manages bots/);
  });
});

describe("a card that changes a bot's skills", () => {
  it("is answered by whose the bot is now, or by who manages bots, not by whoever asked while it was theirs", () => {
    const where = place({ skillOwner: "p_someoneelse" });
    expect(refusal(ana, undefined, [key("ana")], where)).toContain("Only the person this bot belongs to");
    expect(refusal(manager, undefined, [], where)).not.toContain("Only the person this bot belongs to");
    expect(refusal(manager, undefined, [], place({ skillOwner: "p_someoneelse", asked: null }))).toBeNull();
  });
});

it("counts the responsible of the bot's group as whoever manages it, for its own cards and nothing else", () => {
  readBotResponsibilityWith((id) => ({ unitId: id === "branch" ? "u1" : "u2" }), (who, unit) => who === key("diego") && unit === "u1");
  const at = (botId: string, reads = true) => ({ ...place({ asked: null, reads }), botId });
  expect(refusal(diego, {}, [], at("branch"))).toBeNull();
  expect(refusal(diego, { teamMemoryRequest: {} } as never, [], at("branch"))).toBeNull();
  expect(refusal(diego, {}, [], at("outside"))).toMatch(/manages bots/);
  expect(refusal(diego, {}, [], at("branch", false))).toMatch(/manages bots/);
  readBotResponsibilityWith(() => undefined, () => false);
});

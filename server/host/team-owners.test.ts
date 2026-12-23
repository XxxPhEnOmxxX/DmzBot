import { describe, expect, it } from "vitest";

import { memberAudience, roomAudience, subjectAudience, type Audience } from "../audience.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { BotRecord } from "../store.ts";
import { createTeamOwners } from "./team-owners.ts";

const ANA = personKeyOf("ana"), DIEGO = personKeyOf("diego"), MIA = personKeyOf("mia");
const person = (id: string, permissions: string[] = []): RequestAuth => ({
  kind: "session", via: "cookie",
  session: { id: `s-${id}`, userId: id, identityPerson: true }, principal: { permissions: new Set(permissions) },
}) as unknown as RequestAuth;
const ana = person("ana"), diego = person("diego"), mia = person("mia", ["bots.manage"]), otto = person("otto", ["server.manage"]);
const SERVICE = { kind: "turn" } as RequestAuth;

const BOTS = [
  { id: "reports", createdBy: ANA }, { id: "handed", createdBy: ANA, reportsTo: DIEGO }, { id: "stray" },
  { id: "old", createdBy: "ana@acme.test" }, { id: "dmz", defaultBot: { person: DIEGO }, reportsTo: ANA },
] as unknown as BotRecord[];
const AUDIENCES: Record<string, Audience> = { "reports-diego": memberAudience(DIEGO), room: roomAudience("r1"), launch: subjectAudience("launch") };

function owners(options: { active?: string[]; author?: string; opened?: Array<[string, string]> } = {}) {
  const active = options.active ?? [ANA, DIEGO, MIA];
  const names: Record<string, string> = { [ANA]: "Ana", [DIEGO]: "Diego", [MIA]: "Mia" };
  const people = Object.entries(names).map(([key, name]) => ({ key, id: name.toLowerCase(), name, email: `${name.toLowerCase()}@acme.test` }));
  return createTeamOwners({
    store: () => ({ bots: BOTS, bot: (id: string) => BOTS.find((bot) => bot.id === id) ?? null, patchBot: () => null }) as never,
    audienceOf: (threadId) => AUDIENCES[threadId] ?? "team", starters: { get: () => undefined, set: (thread, key) => { options.opened?.push([thread, key]); } },
    serverPeople: { active: () => people.filter((one) => active.includes(one.key)), isActive: (key) => active.includes(key) },
    ...(options.author ? { channelAuthor: () => options.author! } : {}),
    sees: (one, threadId) => threadId === "launch" && one.key !== MIA,
  });
}
const asked = (host: ReturnType<typeof owners>, kind: string, botId: string, threadId: string) =>
  [ana, diego, mia, otto].map((auth) => host.routing.notificationReaches(host.viewer(auth), { kind, botId, threadId }));

describe("whose a bot's question is on a server", () => {
  it("is the person's in their private chat, whoever owns the bot", () => {
    expect(owners().routing.askedPerson("reports", "reports-diego")).toBe(DIEGO);
    expect(asked(owners(), "question", "reports", "reports-diego")).toEqual([false, true, false, false]);
  });

  it("is the owner's anywhere else: whom it was handed to before whoever made it, and a person's own DmzBot always theirs", () => {
    const host = owners();
    const places = [["reports", "main"], ["handed", "main"], ["reports", "room"], ["dmz", "main"]] as const;
    expect(places.map(([bot, thread]) => host.routing.askedPerson(bot, thread))).toEqual([ANA, DIEGO, ANA, DIEGO]);
    expect(asked(host, "approval", "reports", "main")).toEqual([true, false, false, false]);
    expect(asked(host, "done", "reports", "main"), "what is no question reaches whoever sees it").toEqual([true, true, true, true]);
  });

  it("is for who manages bots when the owner is disabled or there is none, and the owner's again once they are back", () => {
    const active = [ANA, DIEGO, MIA], host = owners({ active });
    active.splice(0, active.length, DIEGO, MIA);
    expect(["reports", host.routing.askedPerson("reports", "main")]).toEqual(["reports", null]);
    expect(asked(host, "question", "reports", "main")).toEqual([false, false, true, false]);
    active.splice(0, active.length, ANA, DIEGO, MIA);
    expect(host.routing.askedPerson("reports", "main"), "the same instance, no cache").toBe(ANA);
    for (const [host, bot] of [[owners(), "stray"], [owners(), "old"]] as const) {
      expect([bot, host.routing.askedPerson(bot, "main")]).toEqual([bot, null]);
      expect([bot, ...asked(host, "question", bot, "main")]).toEqual([bot, false, false, true, false]);
    }
  });

  it("still reaches a local service, which sees everything", () => {
    const host = owners();
    expect(host.routing.notificationReaches(host.viewer(SERVICE), { kind: "question", botId: "reports", threadId: "main" })).toBe(true);
  });

  it("reaches a Chief of Staff only of the same person, in a notices chat that is theirs", () => {
    const opened: Array<[string, string]> = [];
    const routing = owners({ opened }).noticeRouting;
    expect([routing.personOf({ id: "chief", reportsTo: ANA } as never), routing.personOf({ id: "chief" } as never)]).toEqual([ANA, null]);
    routing.open("notices", ANA);
    expect(opened).toEqual([["notices", ANA]]);
  });

  it("reads a conversation for a Chief's notice only as the person who would get it does", () => {
    const routing = owners().noticeRouting;
    expect([routing.reads(ANA, "launch"), routing.reads(MIA, "launch"), routing.reads(ANA, "main"), routing.reads(personKeyOf("gone"), "launch")]).toEqual([true, false, false, false]);
  });
});

describe("who a room's conversation may be given to on a server", () => {
  it("is an active person who reads it, kept by key and name without an address", () => {
    const { resolveThreadOwner, threadOwnerChoices } = owners().threadOwners;
    expect(threadOwnerChoices("launch").map((one) => one.key)).toEqual([ANA, DIEGO]);
    expect(resolveThreadOwner({ id: "ana@acme.test", name: "Somebody", email: "ana@acme.test" })).toEqual({ id: ANA, name: "Ana" });
    expect(resolveThreadOwner({ id: DIEGO })).toEqual({ id: DIEGO, name: "Diego" });
    expect(resolveThreadOwner({ id: "nobody@acme.test", name: "Nobody" })).toBeNull();
    expect(owners({ active: [DIEGO] }).threadOwners.resolveThreadOwner({ id: ANA })).toBeNull();
  });
});

describe("whose a channel's question is", () => {
  it("is its author's while they are active and read the conversation, and nobody's otherwise", () => {
    expect(asked(owners({ author: ANA }), "question", "handed", "launch")).toEqual([true, false, false, false]);
    expect(asked(owners({ author: ANA, active: [DIEGO, MIA] }), "question", "handed", "launch")).toEqual([false, false, false, false]);
    expect(asked(owners({ author: MIA }), "question", "handed", "launch"), "she does not read it").toEqual([false, false, false, false]);
    expect(asked(owners(), "question", "handed", "launch")).toEqual([false, false, false, false]);
  });
});

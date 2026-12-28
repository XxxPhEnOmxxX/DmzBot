import { describe, expect, it } from "vitest";

import { PERMISSIONS, type Permission } from "../../shared/identity/permissions.ts";
import { personKey, personKeyOf } from "../person-key.ts";
import { may, type RequestAuth } from "../request-auth.ts";
import { narrowedHere } from "../request-context.ts";
import { createMessengerCards } from "./messenger-authority.ts";

const ANA = personKeyOf("ana");
function fixture(state = "active") {
  const seen: { auth: RequestAuth; narrowed: boolean; input: object }[] = [];
  const now = { refusal: null as string | null, state };
  const cards = createMessengerCards({
    people: {
      byKey: (key: string) => (key === ANA ? { key, id: "ana", name: "Ana", email: "ana@example.test", state: now.state } : null) as never,
      permissionsOf: (key: string) => new Set<Permission>(narrowedHere(key) ? ["bots.create", "bots.trust"] : PERMISSIONS),
    },
    refusal: (auth, threadId, requestId, behavior) => { seen.push({ auth, narrowed: narrowedHere(ANA), input: { threadId, requestId, behavior } }); return now.refusal; },
    respond: async (input) => { await Promise.resolve(); const { auth, ...rest } = input; seen.push({ auth, narrowed: narrowedHere(ANA), input: rest }); return { ok: true }; },
  });
  return { cards, seen, now };
}
const answer = { person: "ana", threadId: "t", requestId: "r", key: "k".repeat(43) };

describe("who answers a card from a messenger", () => {
  it("is the person, with nothing administrative but the trust in their bot, and without a session of the web", async () => {
    const { cards, seen } = fixture();
    expect(cards.mayAnswer("ana", "t", "r")).toBe(true);
    await cards.answer({ ...answer, behavior: "allow" });
    expect(seen).toHaveLength(2);
    for (const { auth, narrowed } of seen) {
      expect(narrowed).toBe(true);
      expect(auth.kind === "session" && personKey(auth.session)).toBe(ANA);
      expect([may(auth, "bots.trust"), may(auth, "bots.manage"), may(auth, "server.manage")]).toEqual([true, false, false]);
      expect(auth.kind === "session" && auth.principal!.profile.kind, "never the owner of the server").toBe("member");
    }
    expect(seen[1]!.input).toEqual({ threadId: "t", requestId: "r", behavior: "allow", via: "messenger", sendId: `messenger-${answer.key}` });
    expect(narrowedHere(ANA), "only while it is answered").toBe(false);
  });

  it("is nobody once they are not active, whatever was asked before", async () => {
    const { cards, seen, now } = fixture();
    now.state = "disabled";
    expect(cards.mayAnswer("ana", "t", "r")).toBe(false);
    expect(await cards.answer({ ...answer, behavior: "allow" })).toEqual({ ok: false, status: 403 });
    expect(await cards.answer({ ...answer, person: "nobody", behavior: "allow" })).toEqual({ ok: false, status: 403 });
    expect(seen).toEqual([]);
  });

  it("may not where the web would refuse them", () => {
    const { cards, now } = fixture();
    now.refusal = "someone else's";
    expect(cards.mayAnswer("ana", "t", "r")).toBe(false);
  });

  it("holds less no longer than the answer, in what goes on after it too", async () => {
    let after!: Promise<boolean>;
    const late = createMessengerCards({
      people: { byKey: () => ({ id: "ana", key: ANA, name: "", email: "a@b.c", state: "active" }) as never, permissionsOf: () => new Set() }, refusal: () => null,
      respond: async () => { after = new Promise((resolve) => setTimeout(() => resolve(narrowedHere(ANA)), 5)); return { ok: true }; },
    });
    await late.answer({ ...answer, behavior: "deny" });
    expect(await after).toBe(false);
  });
});

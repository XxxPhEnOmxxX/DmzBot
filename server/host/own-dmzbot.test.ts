import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DATA_DIR } from "../config.ts";
import type { ModelSelection } from "../contracts.ts";
import { personKey, personKeyOf } from "../person-key.ts";
import { enterRequest } from "../request-context.ts";
import type { RequestAuth } from "../request-auth.ts";
import { Store, type BotRecord } from "../store.ts";
import { createOwnDmzBot } from "./own-dmzbot.ts";

const selection = (): ModelSelection => ({ instanceId: "claude", model: "claude-sonnet-5" });
const session = (id: string, email: string, identityPerson = true as const) => ({ id: `s-${id}-${email}`, userId: id, email, identityPerson, });
const asSession = (id: string, email: string, identityPerson = true) => ({ kind: "session", session: { ...session(id, email), identityPerson }, via: "cookie", }) as unknown as RequestAuth;
const dmzBots = (store: Store) => store.bots.filter((bot) => bot.defaultBot);

describe("a server person's own DmzBot, made on their first request", () => {
  let dataDir: string, store: Store, active: Set<string>, claimed: BotRecord[];
  const own = () => createOwnDmzBot({ store: () => store, dataDir, active: (key) => active.has(key), claim: (bot) => void claimed.push(bot) });
  beforeEach(() => {
    rmSync(DATA_DIR, { recursive: true, force: true });
    dataDir = mkdtempSync(join(tmpdir(), "own-dmzbot-"));
    store = new Store(selection);
    active = new Set([personKeyOf("ana"), personKeyOf("diego")]);
    claimed = [];
  });
  afterEach(() => rmSync(dataDir, { recursive: true, force: true }));

  it("gives Ana a DmzBot marked with her key, and opens her conversation before anyone is told", () => {
    const bot = own().ensureFor(asSession("ana", "ana@acme.test"))!;
    expect(bot.defaultBot).toEqual({ person: personKeyOf("ana") });
    expect(claimed.map((one) => one.id)).toEqual([bot.id]);
    expect(claimed[0]?.defaultBot).toEqual({ person: personKeyOf("ana") });
  });

  it("connects what the server says a personal bot starts with, told of its limits, and before anyone is told of it", () => {
    const seen: unknown[] = [];
    store.onChange((change) => { if (change.type === "bot") seen.push(store.bot(change.botId)?.connections); });
    const made = createOwnDmzBot({ store: () => store, dataDir, active: () => true, claim: () => {}, limits: () => ({ browser: false }), starts: (bot) => (bot.browser === false ? ["web"] : ["browser"]) }).ensureFor(asSession("ana", "ana@acme.test"))!;
    expect([made.connections, seen[0]]).toEqual([["web"], ["web"]]);
  });

  it("makes no second one on a second request, a new address or a fresh instance, and none for another person's key", () => {
    const first = own().ensureFor(asSession("ana", "ana@acme.test"))!;
    const again = own();
    expect(again.ensureFor(asSession("ana", "ana@acme.test"))?.id).toBe(first.id);
    expect(again.ensureFor(asSession("ana", "ana.souza@acme.test"))?.id, "an address that changed").toBe(first.id);
    expect(own().ensureFor(asSession("ana", "ana@acme.test"))?.id, "after a restart").toBe(first.id);
    expect(dmzBots(store)).toHaveLength(1);
    const diego = again.ensureFor(asSession("diego", "diego@acme.test"))!;
    expect([dmzBots(store).length, diego.defaultBot?.person]).toEqual([2, personKeyOf("diego")]);
  });

  it("makes none for a person the directory does not hold active, and brings back the same one when they are active again", () => {
    const stranger = own().ensureFor(asSession("zed", "zed@acme.test"));
    expect([stranger, dmzBots(store)]).toEqual([null, []]);
    const first = own().ensureFor(asSession("ana", "ana@acme.test"))!;
    active.delete(personKeyOf("ana"));
    expect(own().ensureFor(asSession("ana", "ana@acme.test"))).toBeNull();
    active.add(personKeyOf("ana"));
    expect(own().ensureFor(asSession("ana", "ana@acme.test"))?.id, "reactivated").toBe(first.id);
    expect(dmzBots(store)).toHaveLength(1);
  });

  it("never remakes a DmzBot that is gone from the store, though it was remembered", () => {
    const o = own();
    const first = o.ensureFor(asSession("ana", "ana@acme.test"))!;
    store.patchBot(first.id, { defaultBot: undefined, sidebarHidden: undefined });
    store.deleteBot(first.id);
    expect(o.ensureFor(asSession("ana", "ana@acme.test"))).toBeNull();
    expect(dmzBots(store)).toEqual([]);
  });

  it("gives a deactivated person none at all", () => {
    active.delete(personKeyOf("ana"));
    expect(own().ensureFor(asSession("ana", "ana@acme.test"))).toBeNull();
    expect(dmzBots(store)).toEqual([]);
  });

  it("makes the DmzBot inside a GET, where writes are refused, and the next GET writes nothing", () => {
    vi.stubEnv("DMZ_GET_WRITES", "throw");
    try {
      enterRequest("GET", "/api/bots");
      const first = own().ensureFor(asSession("ana", "ana@acme.test"))!;
      expect(own().ensureFor(asSession("ana", "ana@acme.test"))?.id).toBe(first.id);
      expect(() => store.createBot({ name: "Other" }), "the exception ends with the call").toThrow("GET wrote");
    } finally { enterRequest("POST", "/x"); vi.unstubAllEnvs(); }
  });

  it("makes none for a request that is not a server person's: no session, or a session of another mode", () => {
    const o = own();
    expect(o.ensureFor({ kind: "turn" })).toBeNull();
    expect(o.ensureFor(asSession("ana", "ana@acme.test", false))).toBeNull();
    expect(dmzBots(store)).toEqual([]);
  });

  it("keeps the key the server derives for the session", () => {
    expect(personKey(session("ana", "ana@acme.test"))).toBe(personKeyOf("ana"));
  });
});

import { rmSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";

import type { WireBot } from "../../shared/wire.ts";
import { DATA_DIR } from "../config.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { Store } from "../store.ts";
import { createBotAccessRoutes, type BotAccessRouteDeps } from "./bot-access.ts";
import { callRoute } from "./call-route.ts";

const ANA = personKeyOf("ana"), DIEGO = personKeyOf("diego"), GONE = personKeyOf("gone");

beforeEach(() => { rmSync(DATA_DIR, { recursive: true, force: true }); });

const person = (permissions: string[]) => ({ kind: "session", session: { id: "s1" }, principal: { permissions: new Set(permissions) } }) as unknown as RequestAuth;
const manager = person(["bots.manage"]), editor = person(["bots.create"]);

function fixture(extra: Partial<BotAccessRouteDeps> = {}) {
  const store = new Store(() => ({ instanceId: "claude", model: "claude-sonnet-5" }));
  const bot = store.createBot({ name: "Reports", createdBy: DIEGO, visibility: { people: [DIEGO] } });
  store.patchBot(bot.id, { access: { everyone: "none", people: {} } });
  const rows: unknown[] = [];
  let moved = 0;
  const route = createBotAccessRoutes({
    serverPeople: { isActive: (key) => key === ANA || key === DIEGO }, store,
    wireBot: (record) => record as unknown as WireBot, publicGroupState: (group) => group, broadcast: () => {},
    audienceChanged: () => { moved += 1; }, record: (_auth, row) => rows.push(row), ...extra,
  });
  const put = (body: unknown, auth = manager) => callRoute(route, { method: "PUT", path: `/api/bots/${bot.id}/access`, body, auth });
  return { store, bot, put, rows, moved: () => moved };
}

describe("PUT /api/bots/:id/access on a server", () => {
  it("gives a person a level by their key, keeps the owner in, and says so in the activity without an address", async () => {
    const { store, bot, put, rows, moved } = fixture();
    expect((await put({ everyone: "none", people: { [ANA]: "chat", [DIEGO]: "view" } })).status).toBe(200);
    expect(store.bot(bot.id)).toMatchObject({ access: { everyone: "none", people: { [ANA]: "chat" } }, visibility: { people: [DIEGO, ANA] } });
    expect(moved()).toBe(1);
    expect(rows).toMatchObject([{ action: "access.update", before: { access: { people: {} } }, after: { access: { people: { [ANA]: "chat" } } } }]);
    expect(JSON.stringify(rows)).not.toContain("@");
  });

  it("is only for who manages bots: the owner and anyone else who can edit the bot are refused", async () => {
    const { store, bot, put } = fixture();
    expect((await put({ everyone: "chat", people: {} }, editor)).status).toBe(403);
    expect(store.bot(bot.id)!.access).toEqual({ everyone: "none", people: {} });
  });

  it("adds nobody by address and nobody without an active account, and keeps someone who had access before leaving", async () => {
    const { store, bot, put } = fixture();
    for (const entry of ["ana@acme.test", GONE]) {
      const refused = await put({ everyone: "none", people: { [entry]: "chat" } });
      expect([entry, refused.status]).toEqual([entry, 400]);
    }
    store.patchBot(bot.id, { access: { everyone: "none", people: { [GONE]: "view" } }, visibility: { people: [DIEGO, GONE] } });
    expect((await put({ everyone: "none", people: { [GONE]: "view", [ANA]: "chat" } })).status).toBe(200);
    expect(store.bot(bot.id)!.access).toEqual({ everyone: "none", people: { [GONE]: "view", [ANA]: "chat" } });
  });

  it("refuses a change made over a list that is not the one there now, and takes one made over it", async () => {
    const { store, bot, put, rows } = fixture();
    const now = { everyone: "none", people: { [ANA]: "chat" } };
    expect((await put(now)).status).toBe(200);
    for (const seen of [{ everyone: "none", people: {} }, { everyone: "chat", people: { [ANA]: "chat" } }, { everyone: "none", people: { [ANA]: "edit" } }, { everyone: "none", people: { [ANA]: "chat", [GONE]: "view" } }]) {
      expect(await put({ everyone: "view", people: {}, seen })).toMatchObject({ status: 409, body: { errorKey: "serverError.botAccess.changedSince" } });
    }
    expect(store.bot(bot.id)!.access).toEqual(now);
    expect(rows).toHaveLength(1);
    const older = { everyone: "none", people: { "bia@acme.test": "chat" } } as const;
    store.patchBot(bot.id, { access: older });
    expect((await put({ everyone: "none", people: { [ANA]: "chat" }, seen: older })).status, "an older list still has addresses").toBe(200);
    expect((await put({ everyone: "view", people: {}, seen: "all" })).status).toBe(400);
    expect((await put({ everyone: "view", people: {}, seen: now })).status).toBe(200);
    expect(store.bot(bot.id)!.access).toEqual({ everyone: "view", people: {} });
  });

});

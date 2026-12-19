// POST /api/bots/:id/helper-followup: DmzBot's follow-up after its first look around, written once under its intro as
// a real bot message, by DmzBot's own person only.
import { readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { personKeyOf } from "../person-key.ts";
import { englishFollowup, FOLLOWUP_ENGLISH } from "../../shared/helper-followup.ts";
import { DATA_DIR } from "../config.ts";
import type { ModelSelection } from "../contracts.ts";
import { createDefaultBot } from "../default-bot.ts";
import { isContextMessage } from "../delta-context.ts";
import { json, readBody } from "../harness/http.ts";
import type { RequestAuth } from "../request-auth.ts";
import { testSession } from "../testing/session.ts";
import { Store } from "../store.ts";
import { createBotMessageRoutes, type BotMessageRouteDeps } from "./bot-messages.ts";
import { dispatchRoutes } from "./table.ts";

const sonnet: ModelSelection = { instanceId: "claude", model: "claude-sonnet-5" };
const servers: Server[] = [];
/** A person told by their address alone (no identity key), as an address-keyed place sees them. */
const session = (email: string, admin = false): RequestAuth =>
  ({ ...testSession({ email, permissions: admin ? ["connectors.manage"] : "everyday" }), session: { email } }) as unknown as RequestAuth;
const OWNER: RequestAuth = session("owner@example.com", true);
const NO_SESSION: RequestAuth = { kind: "turn" };

beforeEach(() => rmSync(DATA_DIR, { recursive: true, force: true }));
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
});

async function fixture(person = "owner@example.com", teamAiOwnerName?: () => string) {
  const store = new Store(() => sonnet);
  const maus = createDefaultBot(store, { person });
  const routines = [{ botId: maus.id, enabled: true }, { botId: maus.id, enabled: false }, { botId: "elsewhere", enabled: true }];
  const deps = { store, routines: () => ({ listRoutines: () => routines }), ...(teamAiOwnerName ? { teamAiOwnerName } : {}) } as unknown as BotMessageRouteDeps;
  const routes = [createBotMessageRoutes(deps)];
  let auth = OWNER;
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    try {
      const handled = await dispatchRoutes(routes, { req, res, url, path: url.pathname, method: req.method ?? "GET", auth, json, readBody });
      if (!handled) json(res, 404, { from: "inline routes" });
    } catch (error) {
      json(res, (error as { status?: number }).status ?? 500, { error: error instanceof Error ? error.message : String(error) });
    }
  });
  servers.push(server);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = async (body: unknown, as: RequestAuth = OWNER, botId = maus.id) => {
    auth = as;
    const res = await fetch(`${base}/api/bots/${botId}/helper-followup`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() as { message?: { id: string; text: string; helperFollowup?: unknown } } };
  };
  return { store, maus, post };
}

describe("DmzBot's follow-up", () => {
  it("is written once under the intro, as a bot message the model reads, with the server's own counts", async () => {
    const { store, maus, post } = await fixture();
    store.createBot({ name: "Scout" });
    store.createBot({ name: "Gone" });
    store.patchBot(store.bots.find((bot) => bot.name === "Gone")!.id, { hidden: true });
    const first = await post({ ai: "own", apps: ["Gmail", " GitHub\n"] });
    expect(first.status).toBe(201);
    expect(first.body.message?.helperFollowup).toEqual({ ai: "own", apps: ["Gmail", "GitHub"], bots: 1, routines: 1 });
    expect(first.body.message?.text).toBe(englishFollowup({ ai: "own", apps: ["Gmail", "GitHub"], bots: 1, routines: 1 }));
    const thread = store.messagesFor(maus.threadId);
    expect(thread.map((message) => [message.role, message.kind, Boolean(message.helperIntro), Boolean(message.helperFollowup)]))
      .toEqual([["bot", "options", true, false], ["bot", "text", false, true]]);
    expect(isContextMessage(thread[1]!), "the model sees it").toBe(true);

    const again = await post({ ai: "none", apps: [] });
    expect(again.status, "idempotent: the one already there").toBe(200);
    expect(again.body.message?.id).toBe(first.body.message?.id);
    expect(store.messagesFor(maus.threadId)).toHaveLength(2);
  });

  it("is DmzBot's own person's only: never a caller without a session, nor another member on a Team Cloud", async () => {
    const place = await fixture();
    expect((await place.post({ ai: "own" }, NO_SESSION)).status).toBe(403);
    expect((await place.post({ ai: "own" }, session("someone@example.com"))).status).toBe(403);
    expect(place.store.messagesFor(place.maus.threadId)).toHaveLength(1);

    const team = await fixture("ada@example.com");
    expect((await team.post({ ai: "own" }, session("bob@example.com", true))).status, "not even an admin").toBe(403);
    expect((await team.post({ ai: "own" }, session("Ada@Example.com"))).status).toBe(201);
  });

  it("is a server person's own, by their key: another person's and an admin's request is refused, and what they see is counted by key", async () => {
    const ana = personKeyOf("ana"), diego = personKeyOf("diego");
    const person = (id: string, admin = false): RequestAuth => ({
      ...testSession({ email: `${id}@acme.test`, permissions: admin ? ["connectors.manage"] : "everyday" }),
      session: { id: `s-${id}`, userId: id, email: `${id}@acme.test`, identityPerson: true },
    } as unknown as RequestAuth);
    const own = await fixture(ana);
    own.store.createBot({ name: "Hers", visibility: { people: [ana] } });
    own.store.createBot({ name: "His", visibility: { people: [diego] } });
    own.store.createBot({ name: "Everyone's", visibility: "everyone" });
    expect((await own.post({ ai: "own" }, person("diego", true))).status, "not even an admin").toBe(403);
    expect((await own.post({ ai: "own" }, NO_SESSION)).status, "no session, no person").toBe(403);
    expect((await own.post({ ai: "own" }, session("ana@acme.test"))).status, "an address is not a key").toBe(403);
    const written = await own.post({ ai: "own" }, person("ana"));
    expect([written.status, (written.body.message?.helperFollowup as { bots: number } | undefined)?.bots]).toEqual([201, 2]);
  });

  it("tells a User on a team that the owner connects the AI, in what it stores and what the model reads", async () => {
    const { post } = await fixture("ada@example.com", () => "Olive");
    const written = (await post({ ai: "none" }, session("ada@example.com"))).body.message;
    expect(written?.helperFollowup).toMatchObject({ ai: "none", connects: "Olive" });
    expect(written?.text).toBe("I looked around. Before I can do real work, I need an AI to think with. Olive connects that for the team, and I'll take it from there.");
    expect(written?.text).not.toMatch(/sign in/i);
    const unknown = await fixture("ada@example.com", () => "");
    expect((await unknown.post({ ai: "none" }, session("ada@example.com"))).body.message?.text).toContain("The team's owner connects that");
    const helped = await fixture("ada@example.com", () => "Olive");
    expect((await helped.post({ ai: "backup" }, session("ada@example.com"))).body.message?.text).toBe("I looked around. For now I'm thinking with a free backup model. Olive can connect a better one for the team.");
  });

  it("still asks someone who can connect an AI to sign in: an admin of the team, and everyone off a team", async () => {
    const admin = await fixture("ben@example.com", () => "Olive");
    const theirs = (await admin.post({ ai: "none" }, session("ben@example.com", true))).body.message;
    expect(theirs?.text).toBe(FOLLOWUP_ENGLISH["helperIntro.followup.noAi"]);
    expect(theirs?.helperFollowup).not.toHaveProperty("connects");
    const solo = await fixture();
    expect((await solo.post({ ai: "none" })).body.message?.text).toBe(FOLLOWUP_ENGLISH["helperIntro.followup.noAi"]);
  });

  it("refuses another bot, a conversation without the intro, and a body it cannot read", async () => {
    const { store, maus, post } = await fixture();
    const scout = store.createBot({ name: "Scout" });
    expect((await post({ ai: "own" }, OWNER, scout.id)).status).toBe(404);
    expect((await post({ ai: "own", threadId: scout.threadId })).status, "another bot's conversation").toBe(404);
    const task = store.createTask(maus.id, "Later");
    expect((await post({ ai: "own", threadId: task!.threadId })).status).toBe(409);
    expect((await post({ ai: "maybe" })).status).toBe(400);
    expect((await post({ ai: "own", apps: ["x".repeat(61)] })).status).toBe(400);
  });
});

describe("its words", () => {
  it("are the English the app shows, so the model and the person read the same", () => {
    const en = JSON.parse(readFileSync(new URL("../../src/locales/en.json", import.meta.url), "utf8")) as Record<string, string>;
    for (const [key, value] of Object.entries(FOLLOWUP_ENGLISH)) expect(en[key], key).toBe(value);
  });
});

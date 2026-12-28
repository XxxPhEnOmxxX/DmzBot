// The demands' routes (2026-12-27-81, P10): a person's own session alone, 404 for what is not theirs to know, and what
// each refusal says.
import { describe, expect, it } from "vitest";

import { ADMIN, ANA, boardWorld, HEAD, MEMBER, NOBODY, OPERATOR } from "../demands/testing/board-world.ts";
import type { RequestAuth } from "../request-auth.ts";
import { callRoute } from "./call-route.ts";
import { createDemandsRoutes } from "./demands.ts";

const as = (id: string, token = false) => ({ kind: "session", session: { id, userId: id, ...(token ? { token: true } : {}) } }) as unknown as RequestAuth;
function world() {
  const fx = boardWorld(), set = { on: true };
  const route = createDemandsRoutes({ on: () => set.on, person: (auth) => (auth.kind === "session" ? (auth.session as unknown as { id: string }).id : null), view: fx.view, runDemand: fx.runDemand, may: fx.may, get: (id) => fx.life.demands.get(id) });
  const get = (who: string | RequestAuth, path: string) => callRoute(route, { method: "GET", path, auth: typeof who === "string" ? as(who) : who });
  const post = (who: string | RequestAuth, path: string, body: unknown) => callRoute(route, { method: "POST", path, auth: typeof who === "string" ? as(who) : who, body });
  return { ...fx, set, get, post };
}

describe("who is answered", () => {
  it("gives each board to who has it, 404 to the rest, and no title where they read only where it stands", async () => {
    const fx = world(), { id } = fx.add("ana");
    fx.add(null);
    const boards = { mine: "/api/demands/mine", bot: "/api/bots/kiwi/demands", unit: "/api/org/units/g1/demands", one: `/api/demands/${id}` };
    const statuses = async (who: string) => Object.fromEntries(await Promise.all(Object.entries(boards).map(async ([name, path]) => [name, (await fx.get(who, path)).status])));
    expect(await statuses(ANA)).toEqual({ mine: 200, bot: 200, unit: 404, one: 200 });
    expect(await statuses(OPERATOR)).toEqual({ mine: 200, bot: 200, unit: 404, one: 200 });
    for (const who of [MEMBER, HEAD]) expect(await statuses(who)).toEqual({ mine: 200, bot: 200, unit: 200, one: 200 });
    expect(await statuses(ADMIN)).toEqual({ mine: 200, bot: 200, unit: 404, one: 200 });
    expect(await statuses(NOBODY)).toEqual({ mine: 200, bot: 404, unit: 404, one: 404 });
    for (const who of [MEMBER, HEAD, ADMIN]) for (const path of Object.values(boards)) expect(JSON.stringify((await fx.get(who, path)).body)).not.toContain("Secret");
    expect((await fx.get(ANA, boards.one)).body).toMatchObject({ demand: { view: "all", title: "Secret title" }, can: ["update", "assign", "link", "cancel"] });
    expect((await fx.get(ANA, "/api/bots/gone/demands")).status).toBe(404);
  });

  it("has nothing for a script, a turn, nor with the single line off", async () => {
    const fx = world(), { id } = fx.add("ana"), paths = ["/api/demands/mine", "/api/bots/kiwi/demands", `/api/demands/${id}`];
    for (const who of [as(ANA, true), { kind: "turn" } as unknown as RequestAuth]) for (const path of paths) expect((await fx.get(who, path)).status).toBe(404);
    fx.set.on = false;
    for (const path of paths) expect((await fx.get(ANA, path)).status).toBe(404);
    expect((await fx.post(ANA, "/api/demands", { bot: "kiwi", title: "x" })).status).toBe(404);
  });

  it("goes by page, and to what ended when asked", async () => {
    const fx = world(), ended = fx.add("ana", { status: "cancelled", nextCheckAt: null });
    for (let i = 0; i < 51; i++) fx.add("ana");
    expect([(await fx.get(ANA, "/api/bots/kiwi/demands?page=1")).body, (await fx.get(ANA, "/api/demands/mine?page=-3")).body].map((body) => [(body.demands as unknown[]).length, body.total])).toEqual([[1, 51], [50, 51]]);
    expect((await fx.get(ANA, "/api/demands/mine?closed=1")).body).toMatchObject({ total: 1, demands: [{ id: ended.id }] });
  });
});

describe("what a change answers", () => {
  it("is what it left, as they read it, and what they may do next", async () => {
    const fx = world(), made = await fx.post(ANA, "/api/demands", { bot: "kiwi", title: "Shirts" });
    expect(made).toMatchObject({ status: 200, body: { demand: { view: "all", title: "Shirts", version: 1 } } });
    const { id } = made.body.demand as { id: string };
    expect(await fx.post(ANA, `/api/demands/${id}/actions`, { action: "cancel", version: 1 })).toMatchObject({ status: 200, body: { demand: { status: "cancelled", version: 2 }, can: ["reopen", "undo"] } });
    expect(await fx.post(HEAD, `/api/demands/${fx.add(null, { person: NOBODY }).id}/actions`, { action: "assign", version: 1, to: "kiwi" }), "whoever it is for does not reach that bot").toMatchObject({ status: 409, body: { errorKey: "serverError.demands.unreachable" } });
  });

  it("is a refusal that says why", async () => {
    const fx = world(), { id } = fx.add("ana"), act = async (who: string, body: unknown, one = id) => { const { status, body: said } = await fx.post(who, `/api/demands/${one}/actions`, body); return [status, said.errorKey]; };
    expect(await act(ANA, { action: "update", version: 1, title: "New" })).toEqual([200, undefined]);
    expect(await act(ANA, { action: "update", version: 1, title: "Late" })).toEqual([409, "serverError.demands.changed"]);
    expect(await act(MEMBER, { action: "update", version: 2, title: "Mine" })).toEqual([403, "serverError.demands.notYours"]);
    expect(await act(NOBODY, { action: "update", version: 2, title: "Mine" })).toEqual([404, "serverError.demands.missing"]);
    expect(await act(ANA, { action: "answer", version: 2, text: "Yes" })).toEqual([409, "serverError.demands.notWaiting"]);
    expect(await act(ANA, { action: "reopen", version: 2 })).toEqual([409, "serverError.demands.open"]);
    for (const body of [{ action: "update", title: "No version" }, { action: "burn", version: 2 }, { action: "cancel", version: 2, by: "server" }, { action: "authorize", version: 2, answer: "yes" }, null]) expect(await act(ANA, body)).toEqual([400, "serverError.demands.bad"]);
    expect(await act(ANA, { action: "take", version: 2 }), "a bot takes, a screen gives").toEqual([400, "serverError.demands.bad"]);
    expect((await fx.post(ANA, "/api/demands", { bot: "kiwi" })).status).toBe(400);
    expect((await fx.post(ANA, "/api/demands", { bot: "own", title: "x", person: OPERATOR })).status).toBe(400);
  });
});

import { describe, expect, it } from "vitest";

import { botOperator, personOperator, type OperatorKey } from "../../shared/bot-operators.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createBotOperatorsRoutes, type BotOperatorsRouteDeps } from "./bot-operators.ts";
import { callRoute } from "./call-route.ts";

const as = (id: string, token = false) => ({ kind: "session", session: { id, userId: id, ...(token ? { token: true } : {}) } }) as unknown as RequestAuth;
const LEAD = as("lead"), USER = as("user"), STRANGER = as("stranger");
const ANA = personOperator("p_ana"), GONE = personOperator("p_gone"), HELPER = botOperator("helper");

function fixture(extra: Partial<BotOperatorsRouteDeps> = {}) {
  let rows: { key: OperatorKey; active: boolean }[] = [{ key: ANA, active: true }, { key: GONE, active: false }];
  const wrote: unknown[] = [];
  const idOf = (auth: RequestAuth) => auth.kind === "session" ? auth.session.id : null;
  const route = createBotOperatorsRoutes({
    on: () => true,
    bot: (id) => id === "shared" ? { name: "Orders", personal: false } : id === "own" ? { name: "Mine", personal: true } : null,
    sees: (auth) => idOf(auth) !== "stranger", manages: (auth) => idOf(auth) === "lead", personId: idOf,
    operators: {
      list: () => rows,
      setOperators: (botId, next, by) => {
        const who = next.find((one) => one === botOperator("loose") || one === personOperator("p_nobody"));
        if (who) return { ok: false, reason: "unknown", who };
        wrote.push([botId, next, by]);
        rows = next.map((key) => ({ key, active: true }));
        return { ok: true };
      },
    },
    nameOf: (who) => ({ [ANA]: "Ana", [GONE]: "Gone", [HELPER]: "Helper" })[who] ?? null,
    connectedBots: () => [{ id: "helper", name: "Helper" }], ...extra,
  });
  const call = (method: string, auth: RequestAuth, body?: unknown, bot = "shared") => callRoute(route, { method, path: `/api/bots/${bot}/operators`, body, auth });
  return { call, wrote };
}

describe("/api/bots/:id/operators", () => {
  it("is not there while the single line is off, to read or to change", async () => {
    const { call, wrote } = fixture({ on: () => false });
    expect([(await call("GET", LEAD)).status, (await call("PUT", LEAD, { operators: [HELPER] })).status, wrote]).toEqual([404, 404, []]);
  });

  it("shows who uses the bot the operators that count, and nothing to change them with", async () => {
    const { call } = fixture();
    expect(await call("GET", USER)).toEqual({ status: 200, body: { operators: [{ key: ANA, name: "Ana" }], mayChange: false } });
  });

  it("shows who may change the list the ones that stopped counting and the connected bots", async () => {
    const { call } = fixture();
    expect((await call("GET", LEAD)).body).toEqual({
      operators: [{ key: ANA, name: "Ana" }, { key: GONE, name: "Gone", inactive: true }], mayChange: true, connectable: [{ id: "helper", name: "Helper" }],
    });
  });

  it("refuses a change made over a list that is not the one there now, in whatever order it was read", async () => {
    const { call, wrote } = fixture();
    for (const seen of [[ANA], [ANA, GONE, HELPER], [ANA, HELPER]]) {
      expect(await call("PUT", LEAD, { operators: [HELPER], seen })).toMatchObject({ status: 409, body: { errorKey: "serverError.operators.changedSince" } });
    }
    expect((await call("PUT", LEAD, { operators: [HELPER], seen: ["Ana"] })).status).toBe(400);
    expect(wrote).toEqual([]);
    expect((await call("PUT", LEAD, { operators: [HELPER], seen: [GONE, ANA] })).status).toBe(200);
    expect(wrote).toEqual([["shared", [HELPER], "lead"]]);
  });

  it("sets the list whole, in the name of who asked, and answers with it", async () => {
    const { call, wrote } = fixture();
    const reply = await call("PUT", LEAD, { operators: [HELPER, personOperator("lead")] });
    expect(reply).toMatchObject({ status: 200, body: { operators: [{ key: HELPER, name: "Helper" }, { key: personOperator("lead") }], mayChange: true } });
    expect(wrote).toEqual([["shared", [HELPER, personOperator("lead")], "lead"]]);
  });

  it("answers 404 to who may not: reading without the bot, changing without managing it, and a bot that is not there", async () => {
    const { call, wrote } = fixture();
    const replies = [await call("GET", STRANGER), await call("PUT", USER, { operators: [] }), await call("GET", LEAD, undefined, "nowhere")];
    expect(replies.map((reply) => reply.status)).toEqual([404, 404, 404]);
    expect(wrote).toEqual([]);
  });

  it("takes no change from a script token or from a bot's turn", async () => {
    const { call, wrote } = fixture();
    expect((await call("PUT", as("lead", true), { operators: [] })).status).toBe(404);
    expect((await call("PUT", { kind: "internal" } as unknown as RequestAuth, { operators: [] })).status).toBe(404);
    expect(wrote).toEqual([]);
  });

  it("answers 409 for a person's own bot", async () => {
    const { call } = fixture();
    expect([(await call("GET", LEAD, undefined, "own")).status, (await call("PUT", LEAD, { operators: [ANA] }, "own")).status]).toEqual([409, 409]);
  });

  it("refuses a bot that is not connected, a person without an active account and what is no key", async () => {
    const { call, wrote } = fixture();
    expect(await call("PUT", LEAD, { operators: [botOperator("loose")] })).toMatchObject({ status: 400, body: { errorKey: "serverError.operators.notConnected" } });
    expect(await call("PUT", LEAD, { operators: [personOperator("p_nobody")] })).toMatchObject({ status: 400, body: { errorKey: "serverError.operators.notActive" } });
    for (const body of [{}, { operators: "all" }, { operators: ["ana@example.test"] }, { operators: [ANA], also: 1 }]) {
      expect(await call("PUT", LEAD, body)).toMatchObject({ status: 400, body: { errorKey: "serverError.operators.invalid" } });
    }
    expect(wrote).toEqual([]);
  });

  it("writes nothing when the asker lost the right while the body arrived", async () => {
    let manages = true;
    const { call, wrote } = fixture({ manages: () => { const now = manages; manages = false; return now; } });
    expect((await call("PUT", LEAD, { operators: [ANA] })).status).toBe(404);
    expect(wrote).toEqual([]);
  });
});

// The follow-up of an automation (2026-12-14-28): what was refused, what waits and what was answered, for who sees the
// automation; the yes or no is its responsible's, once.
import { describe, expect, it } from "vitest";

import type { WorkLine } from "../host/automation-log.ts";
import type { PendingAction } from "../host/mandate-store.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createAutomationActivityRoutes } from "./automation-activity.ts";
import { PASS, type RouteContext } from "./table.ts";

const ANA = "p_ana", MARCOS = "p_marcos";
const as = (person: string | null): RequestAuth => (person ? { kind: "session", person } : { kind: "turn" }) as never;
const event = (id: string, at: number, more: Partial<WorkLine> = {}): WorkLine =>
  ({ at, type: "mandate-refused", subject: { kind: "routine", id }, threadId: "t-secret", cls: "send-pay", tool: "send_mail", needsAttention: true, count: 1, ...more });
const pending = (id: string, item: string, more: Partial<PendingAction> = {}): PendingAction => ({
  id, botId: "bot", threadId: "t-secret", generation: "g", cls: "send-pay", tool: "send_mail", target: "boss@example.com",
  subject: { kind: "routine", id: item }, responsible: MARCOS, reason: "outside-mandate", state: "waiting", at: 5, expiresAt: 100, ...more,
});

function setup(now: { author?: string; blind?: boolean; summary?: boolean } = {}) {
  const pendings = [pending("p1", "r1"), pending("p2", "r2"), pending("p0", "r1", { state: "refused" })];
  const handler = createAutomationActivityRoutes({
    item: (id) => (id === "r1" || id === "r2" ? { id, name: "Digest", botId: "bot", createdBy: now.author ?? MARCOS, enabled: true } : undefined),
    sees: (auth, id) => { const person = (auth as { person?: string }).person; if (now.blind) return false; return person === MARCOS || (person === ANA && id === "r1"); },
    answers: (auth, id) => { const person = (auth as { person?: string }).person; return !now.blind && (person === MARCOS || (person === ANA && id === "r1")); },
    summary: () => Boolean(now.summary),
    results: (_auth, id) => (id === "r1" ? [{ id: "run-1", at: 7, status: "completed", answer: "OUTPUT-BLIND" }] : []),
    personOf: (auth) => (auth as { person?: string }).person,
    events: () => [event("r1", 1), event("r1", 3, { type: "mandate-answered", needsAttention: false }), event("r2", 2)],
    mandates: {
      pendings: () => pendings,
      answer: (id, allow, person) => {
        const found = pendings.find((one) => one.id === id);
        if (!found || found.state !== "waiting" || found.responsible !== person) return false;
        found.state = allow ? "allowed" : "refused";
        return true;
      },
    },
  });
  const call = async (method: string, path: string, person: string | null, body?: unknown) => {
    let sent: { status: number; body: Record<string, any> } | undefined;
    const answer = await handler({
      method, path, auth: as(person), req: {}, res: {}, url: new URL(`http://x${path}`),
      json: (_res: unknown, status: number, out: Record<string, unknown>) => { sent = { status, body: out }; },
      readBody: async () => body,
    } as unknown as RouteContext);
    return answer === PASS ? PASS as never : sent!;
  };
  return { call, pendings };
}

describe("one automation's follow-up", () => {
  it("gives its events newest first and what waits, to its responsible", async () => {
    const { body } = await setup().call("GET", "/api/automations/r1/activity", MARCOS);
    expect(body.events.map((one: { at: number }) => one.at)).toEqual([3, 1]);
    expect(body.events[0].threadId).toBe("t-secret");
    expect(body.pendings).toEqual([{ id: "p1", cls: "send-pay", tool: "send_mail", target: "boss@example.com", reason: "outside-mandate", at: 5, expiresAt: 100, mine: true }]);
  });

  it("keeps the conversation and the target from who only sees the automation", async () => {
    const { body } = await setup().call("GET", "/api/automations/r1/activity", ANA);
    expect(body.events).toHaveLength(2);
    expect(JSON.stringify(body)).not.toMatch(/t-secret|boss@/);
    expect(body.pendings[0]).toMatchObject({ id: "p1", mine: false });
  });

  it("does not exist for who can't see the automation", async () => {
    expect((await setup().call("GET", "/api/automations/r2/activity", ANA)).status).toBe(404);
  });
});

describe("who only sees it in summary", () => {
  it("gets the two counts, and no event, wait, tool, target or reason", async () => {
    const { body } = await setup({ summary: true }).call("GET", "/api/automations/r1/activity", ANA);
    expect(body).toEqual({ summary: true, waiting: 1, refused: 1, events: [], pendings: [] });
  });
});

describe("the answers its author can't open", () => {
  it("are given to the author alone", async () => {
    expect((await setup().call("GET", "/api/automations/r1/activity", MARCOS)).body.runs).toEqual([{ id: "run-1", at: 7, status: "completed", answer: "OUTPUT-BLIND" }]);
    expect((await setup().call("GET", "/api/automations/r1/activity", ANA)).body).not.toHaveProperty("runs");
  });
});

describe("the list's counts", () => {
  it("count only what this person sees, and what waits for them", async () => {
    const { call } = setup();
    expect((await call("GET", "/api/automations/activity", MARCOS)).body).toEqual({ automations: { r1: { waiting: 1, mine: 1 }, r2: { waiting: 1, mine: 1 } } });
    expect((await call("GET", "/api/automations/activity", ANA)).body).toEqual({ automations: { r1: { waiting: 1, mine: 0 } } });
  });
});

describe("answering what waits", () => {
  const path = "/api/automations/r1/pendings/p1";

  it("is the responsible person's, once", async () => {
    const { call, pendings } = setup();
    expect((await call("POST", path, ANA, { allow: true })).status).toBe(403);
    // What is no signed-in person sees no automation here.
    expect((await call("POST", path, null, { allow: true })).status).toBe(404);
    expect((await call("POST", path, MARCOS, { allow: true })).status).toBe(200);
    expect((await call("POST", path, MARCOS, { allow: false })).status).toBe(409);
    expect(pendings[0]!.state).toBe("allowed");
  });

  it("is refused to one who is no longer the responsible, or lost the automation, between reading it and clicking", async () => {
    const taken = setup({ author: ANA });
    expect((await taken.call("POST", path, MARCOS, { allow: true })).status).toBe(403);
    const lost = setup({ blind: true });
    expect((await lost.call("POST", path, MARCOS, { allow: true })).status).toBe(403);
    expect([...taken.pendings, ...lost.pendings].filter((one) => one.state === "allowed")).toEqual([]);
  });

  it("takes only a yes or a no, of a wait of that automation", async () => {
    const { call, pendings } = setup();
    expect((await call("POST", path, MARCOS, { allow: "yes" })).status).toBe(400);
    expect((await call("POST", "/api/automations/r1/pendings/p2", MARCOS, { allow: true })).status).toBe(404);
    expect((await call("POST", "/api/automations/r2/pendings/p2", ANA, { allow: true })).status).toBe(404);
    expect(pendings.map((one) => one.state)).toEqual(["waiting", "waiting", "refused"]);
  });
});

describe("a resource taken from the automation's bot", () => {
  const revoked = () => event("r1", 4, { type: "resource-revoked", source: "mcp:erp", reason: "release-withdrawn", threadId: undefined, cls: undefined, tool: undefined, responsible: MARCOS });

  it("names the resource to its responsible and to who manages connections, not to whoever only sees the automation", async () => {
    const who = async (person: string, permissions: string[] = []) => {
      const handler = createAutomationActivityRoutes({
        item: (id) => ({ id, name: "Digest", botId: "bot", createdBy: MARCOS, enabled: true }), sees: () => true, answers: () => true, summary: () => false, results: () => [],
        personOf: () => person, events: () => [revoked()], mandates: { pendings: () => [], answer: () => false },
      });
      let body: any;
      await handler({ method: "GET", path: "/api/automations/r1/activity", req: {}, res: {}, url: new URL("http://x/api/automations/r1/activity"),
        auth: { kind: "session", session: { userId: person }, principal: { permissions: new Set(permissions) } },
        json: (_res: unknown, _status: number, out: unknown) => { body = out; }, readBody: async () => undefined } as unknown as RouteContext);
      return body.events[0];
    };
    expect(await who(MARCOS)).toMatchObject({ type: "resource-revoked", source: "mcp:erp" });
    expect(await who(ANA, ["connectors.manage"])).toMatchObject({ source: "mcp:erp" });
    const other = await who(ANA);
    expect(other).toMatchObject({ type: "resource-revoked", reason: "release-withdrawn" });
    expect(other).not.toHaveProperty("source");
  });
});

describe("a page that waits", () => {
  it("names the page and the request to the responsible alone, so the screen can show its files", async () => {
    const made = setup();
    made.pendings[0]!.page = { pageId: "page1", requestId: "req1" };
    const seen = async (person: string) => (await made.call("GET", "/api/automations/r1/activity", person)).body.pendings[0];
    expect((await seen(MARCOS)).page).toEqual({ pageId: "page1", requestId: "req1" });
    expect((await seen(ANA)).page).toBeUndefined();
  });
});

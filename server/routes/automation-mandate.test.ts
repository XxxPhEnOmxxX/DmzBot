// The person's side of an automation's mandate (2026-12-14-28): who sees the automation reads it, who is responsible for
// it writes it, and nobody else learns it exists.
import { describe, expect, it, vi } from "vitest";

import type { Mandate } from "../../shared/mandate.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createAutomationMandateRoutes, type AutomationMandateRouteDeps } from "./automation-mandate.ts";
import { PASS, type RouteContext } from "./table.ts";

const ANA = "p_ana", MARCOS = "p_marcos";
const SEND: Mandate = { classes: ["send-pay"], native: "refused", outside: "refuse" };
const as = (person: string | null): RequestAuth => (person ? { kind: "session", person } : { kind: "turn" }) as never;

function setup(over: Partial<AutomationMandateRouteDeps> = {}) {
  const given: unknown[] = [];
  const handler = createAutomationMandateRoutes({
    item: (id) => (id === "r1" ? { id: "r1", name: "Digest", botId: "bot", createdBy: MARCOS, enabled: true } : undefined),
    sees: (auth) => (auth as { person?: string }).person !== "p_stranger",
    personOf: (auth) => (auth as { person?: string }).person,
    summary: () => false,
    sourceTools: async () => ({ apps: [], complete: true }),
    nameOf: (key) => (key === MARCOS ? "Marcos" : null),
    mandates: {
      get: () => undefined,
      able: () => ({ classes: true, native: false, botAsksFirst: true, wait: true, pages: false, writeOutside: [], writeOutsideDeclares: false }),
      give: (id, mandate, by) => {
        if (by.person !== MARCOS) throw Object.assign(new Error("Only the person responsible for this automation gives its mandate."), { status: 403 });
        given.push({ id, mandate, by });
      },
    },
    ...over,
  });
  const call = async (method: string, path: string, person: string | null, body?: unknown) => {
    let sent: { status: number; body: unknown } | undefined;
    const answer = await handler({
      method, path, auth: as(person), req: {}, res: {}, url: new URL(`http://x${path}`),
      json: (_res: unknown, status: number, out: unknown) => { sent = { status, body: out }; },
      readBody: async () => body,
    } as unknown as RouteContext);
    return answer === PASS ? PASS : sent;
  };
  return { call, given };
}
const PATH = "/api/automations/r1/mandate";

describe("reading a mandate", () => {
  it("says what it is, who is responsible and what they may give", async () => {
    expect(await setup().call("GET", PATH, MARCOS)).toEqual({
      status: 200,
      body: { mandate: null, bot: "bot", responsible: { name: "Marcos", you: true }, able: { classes: true, native: false, botAsksFirst: true, wait: true, pages: false, writeOutside: [], writeOutsideDeclares: false } },
    });
    expect((await setup().call("GET", PATH, ANA) as { body: { responsible: unknown } }).body.responsible).toEqual({ name: "Marcos", you: false });
  });

  it("answers who can't see the automation as it answers for one that does not exist", async () => {
    const { call } = setup();
    expect(await call("GET", PATH, "p_stranger")).toEqual(await call("GET", "/api/automations/nope/mandate", MARCOS));
    expect(await call("GET", PATH, "p_stranger")).toMatchObject({ status: 404 });
  });
});

describe("writing a mandate", () => {
  it("is the responsible person's", async () => {
    const { call, given } = setup();
    expect(await call("PUT", PATH, MARCOS, SEND)).toMatchObject({ status: 200 });
    expect(given).toEqual([{ id: "r1", mandate: SEND, by: { person: MARCOS, unattended: false, screen: true, sourceTools: [] } }]);
  });

  it("is refused to everyone else, and to what is not a signed-in person", async () => {
    const { call, given } = setup();
    expect(await call("PUT", PATH, ANA, SEND)).toMatchObject({ status: 403 });
    expect(await call("PUT", PATH, null, SEND)).toMatchObject({ status: 403 });
    expect(await call("PUT", PATH, "p_stranger", SEND)).toMatchObject({ status: 404 });
    expect(given).toEqual([]);
  });

  it("says what is wrong with a body that is not a mandate", async () => {
    const { call } = setup({ mandates: { get: () => undefined, able: () => ({ classes: true, native: true, botAsksFirst: false, wait: true, pages: false, writeOutside: [], writeOutsideDeclares: false }), give: () => { throw Object.assign(new Error("bad"), { name: "ZodError" }); } } });
    expect(await call("PUT", PATH, MARCOS, { classes: [] })).toMatchObject({ status: 400 });
  });

  it("leaves other paths alone", async () => {
    expect(await setup().call("GET", "/api/automations", MARCOS)).toBe(PASS);
  });
});

const APPS = [{ app: "Google Sheets", tools: [{ slug: "GOOGLESHEETS_BATCH_GET", name: "Read rows" }] }];
const tool = { writeOutside: { source: { kind: "tool", server: "composio", tool: "GOOGLESHEETS_BATCH_GET" } } };

async function offered(method: "GET" | "PUT", person: string, { classes = true, sources = ["tool"], summary = false, body = tool as unknown, found = { apps: APPS, complete: true } } = {}) {
  const sourceTools = vi.fn(async (_bots: string[]) => found), give = vi.fn();
  const answer: { status?: number; body?: { able?: { sourceTools?: unknown; sourceToolsFailed?: boolean } } } = {};
  const handler = createAutomationMandateRoutes({
    item: () => ({ id: "r1", botId: "bot", createdBy: "ana" }) as never, sees: () => true, summary: () => summary, personOf: () => person, nameOf: () => "Ana",
    mandates: { get: () => undefined, able: () => ({ classes, writeOutside: sources }) as never, give }, sourceTools,
  } as AutomationMandateRouteDeps);
  await handler({ req: {}, res: {}, path: "/api/automations/r1/mandate", method, auth: {}, readBody: async () => body, json: (_res: unknown, status: number, sent: unknown) => { answer.status = status; answer.body = sent as never; } } as never);
  return { answer, sourceTools, give };
}

describe("the tools offered as the source of a number", () => {
  it("go to the responsible who may authorise", async () => {
    const { answer, sourceTools } = await offered("GET", "ana");
    expect(answer.body!.able!.sourceTools).toEqual(APPS);
    expect(sourceTools).toHaveBeenCalledWith(["bot"]);
  });

  it("say when they could not be loaded, only with none to show", async () => {
    for (const [found, failed] of [[{ apps: [], complete: false }, true], [{ apps: APPS, complete: false }, undefined], [{ apps: [], complete: true }, undefined]] as const) {
      const { answer } = await offered("GET", "ana", { found: found as never });
      expect([answer.body!.able!.sourceTools, answer.body!.able!.sourceToolsFailed], JSON.stringify(found)).toEqual([found.apps, failed]);
    }
  });

  it("go to nobody else: who only sees it, who may not authorise, who has no app source", async () => {
    for (const [person, more] of [["marcos", {}], ["marcos", { summary: true }], ["ana", { classes: false }], ["ana", { sources: ["event"] }], ["ana", { sources: [] }]] as const) {
      const { answer, sourceTools } = await offered("GET", person, more as never);
      expect(answer.body!.able?.sourceTools, `${person} ${JSON.stringify(more)}`).toBeUndefined();
      expect(sourceTools).not.toHaveBeenCalled();
    }
  });

  it("are what a save is held to, read for the responsible alone", async () => {
    const mine = await offered("PUT", "ana");
    expect(mine.give).toHaveBeenCalledWith("r1", tool, { person: "ana", unattended: false, screen: true, sourceTools: ["GOOGLESHEETS_BATCH_GET"] });
    const theirs = await offered("PUT", "marcos");
    expect(theirs.sourceTools).not.toHaveBeenCalled();
    expect(theirs.give).toHaveBeenCalledWith("r1", tool, { person: "marcos", unattended: false, screen: true, sourceTools: [] });
    const event = await offered("PUT", "ana", { sources: ["event"], body: { classes: [] } });
    expect(event.give.mock.calls[0]![2]).toMatchObject({ sourceTools: [] });
  });
});

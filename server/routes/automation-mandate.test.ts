import { describe, expect, it, vi } from "vitest";

import { createAutomationMandateRoutes, type AutomationMandateRouteDeps } from "./automation-mandate.ts";

const APPS = [{ app: "Google Sheets", tools: [{ slug: "GOOGLESHEETS_BATCH_GET", name: "Read rows" }] }];
const tool = { writeOutside: { source: { kind: "tool", server: "composio", tool: "GOOGLESHEETS_BATCH_GET" } } };

async function call(method: "GET" | "PUT", person: string, { classes = true, sources = ["tool"], summary = false, body = tool as unknown, found = { apps: APPS, complete: true } } = {}) {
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
    const { answer, sourceTools } = await call("GET", "ana");
    expect(answer.body!.able!.sourceTools).toEqual(APPS);
    expect(sourceTools).toHaveBeenCalledWith(["bot"]);
  });

  it("say when they could not be loaded, only with none to show", async () => {
    for (const [found, failed] of [[{ apps: [], complete: false }, true], [{ apps: APPS, complete: false }, undefined], [{ apps: [], complete: true }, undefined]] as const) {
      const { answer } = await call("GET", "ana", { found: found as never });
      expect([answer.body!.able!.sourceTools, answer.body!.able!.sourceToolsFailed], JSON.stringify(found)).toEqual([found.apps, failed]);
    }
  });

  it("go to nobody else: who only sees it, who may not authorise, who has no app source", async () => {
    for (const [person, more] of [["marcos", {}], ["marcos", { summary: true }], ["ana", { classes: false }], ["ana", { sources: ["event"] }], ["ana", { sources: [] }]] as const) {
      const { answer, sourceTools } = await call("GET", person, more as never);
      expect(answer.body!.able?.sourceTools, `${person} ${JSON.stringify(more)}`).toBeUndefined();
      expect(sourceTools).not.toHaveBeenCalled();
    }
  });

  it("are what a save is held to, read for the responsible alone", async () => {
    const mine = await call("PUT", "ana");
    expect(mine.give).toHaveBeenCalledWith("r1", tool, { person: "ana", unattended: false, screen: true, sourceTools: ["GOOGLESHEETS_BATCH_GET"] });
    const theirs = await call("PUT", "marcos");
    expect(theirs.sourceTools).not.toHaveBeenCalled();
    expect(theirs.give).toHaveBeenCalledWith("r1", tool, { person: "marcos", unattended: false, screen: true, sourceTools: [] });
    const event = await call("PUT", "ana", { sources: ["event"], body: { classes: [] } });
    expect(event.give.mock.calls[0]![2]).toMatchObject({ sourceTools: [] });
  });
});

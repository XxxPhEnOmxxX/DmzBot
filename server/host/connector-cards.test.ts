// The Connect card a bot asks for, with a fake connected-apps service: nothing leaves this process.
import { describe, expect, it, vi } from "vitest";

import { createConnectorCards, type ConnectorCardsDeps } from "./connector-cards.ts";

function fixture(options: { connected?: string[]; released?: string[] } = {}) {
  const appended: unknown[] = [];
  const deps: ConnectorCardsDeps = {
    cfg: () => ({}),
    store: { messagesFor: () => [], appendMessage: ((_thread: string, message: object) => { appended.push(message); return { ...message, id: `m${appended.length}` }; }) as never },
    composio: {
      configured: () => true,
      prepareConnectionAuthConfigs: vi.fn(async () => undefined) as never,
      connectionStatus: (async () => Object.fromEntries((options.connected ?? []).map((slug) => [slug, { connected: true }]))) as never,
      toolkitCard: (async (_cfg: unknown, slug: string) => ({ slug, label: slug, blurb: "" })) as never,
    },
    connectorThread: () => ({ bot: { id: "b1", name: "Scout", color: "blue" } }),
    refusal: () => null,
    released: (_botId, app) => options.released?.includes(app) === true,
    decide: () => {},
    language: () => undefined,
    maybeResume: () => {},
  };
  const ask = (slug: string) => createConnectorCards(deps).request({ threadId: "t1", generation: "g1" }, { botId: "b1", threadId: "t1", resumeKey: "resume-key-1", slugs: [slug] }, () => {});
  return { ask, appended };
}

describe("the Connect card for an app of the company", () => {
  it("is not made for one already connected and not released to the bot", async () => {
    const { ask, appended } = fixture({ connected: ["slack"] });
    const answer = await ask("slack");
    expect(answer.status).toBe(409);
    expect(JSON.stringify(answer.body)).toContain("administrator");
    expect(appended).toEqual([]);
  });

  it("is made for one released, and for one not connected yet, which anyone allowed may still connect", async () => {
    expect((await fixture({ connected: ["slack"], released: ["slack"] }).ask("slack")).status).toBe(200);
    expect((await fixture().ask("slack")).status).toBe(200);
  });
});

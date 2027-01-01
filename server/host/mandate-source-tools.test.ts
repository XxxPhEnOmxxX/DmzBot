import { describe, expect, it } from "vitest";

import { createSourceTools, type SourceToolsDeps } from "./mandate-source-tools.ts";

const LISTED = {
  googlesheets: [{ slug: "GOOGLESHEETS_BATCH_GET" }, { slug: "GOOGLESHEETS_LOOKUP", name: "Find a row" }],
  googlecalendar: [{ slug: "GOOGLECALENDAR_EVENTS_LIST" }],
};
type Bot = NonNullable<ReturnType<SourceToolsDeps["bot"]>>;

function tools(bots: Record<string, Bot>, over: Partial<SourceToolsDeps> = {}) {
  return createSourceTools({
    bot: (id) => bots[id], configured: () => true, list: async () => ({ tools: LISTED, complete: true }),
    connected: async () => ["googlesheets", "googlecalendar"], refusal: async () => null, ...over,
  });
}
const slugs = async (found: ReturnType<ReturnType<typeof tools>>) => (await found).apps.flatMap((app) => app.tools.map((tool) => tool.slug));
const SHEETS = ["GOOGLESHEETS_BATCH_GET", "GOOGLESHEETS_LOOKUP"], ALL = [...SHEETS, "GOOGLECALENDAR_EVENTS_LIST"];

describe("the tools an automation's bot can call", () => {
  it("lists them by app, with a name a person can read", async () => {
    const { apps: found, complete } = await tools({ a: {} })(["a"]);
    expect([complete, found[0]!.tools[1]!.name]).toEqual([true, "Find a row"]);
    expect(found.map((app) => app.app)).toEqual(["Googlesheets", "Googlecalendar"]);
    expect(found[0]!.tools[0]!.slug).toBe("GOOGLESHEETS_BATCH_GET");
    expect(found[0]!.tools[0]!.name).not.toContain("_");
  });

  it("offers no app left with none, and says when the catalogue could not be read", async () => {
    const list = async () => ({ tools: { gmail: [] }, complete: false });
    expect(await tools({ a: {} }, { list })(["a"])).toEqual({ apps: [], complete: false });
  });

  it("leaves out what is off for the bot: connected apps, its tool choice, its scopes and its tool scope", async () => {
    expect(await slugs(tools({ a: { composio: false } })(["a"]))).toEqual([]);
    expect(await slugs(tools({ a: { connectorTools: { googlesheets: { tools: ["GOOGLESHEETS_LOOKUP"] } } } })(["a"]))).toEqual(["GOOGLESHEETS_LOOKUP"]);
    expect(await slugs(tools({ a: { connectorScopes: { apps: { googlecalendar: "read" } } } })(["a"]))).toEqual(["GOOGLECALENDAR_EVENTS_LIST"]);
    expect(await slugs(tools({ a: { toolScope: { allow: [] } } })(["a"]))).toEqual([]);
  });

  it("leaves out what the call itself would be refused: an app not released to the bot, or each person's own", async () => {
    const asked: [string, string][] = [];
    const refusal = async (bot: string, slug: string) => { asked.push([bot, slug]); return slug.startsWith("GOOGLECALENDAR") ? "not the team's" : null; };
    expect(await slugs(tools({ a: {} }, { refusal })(["a"]))).toEqual(SHEETS);
    expect(asked[0]![0]).toBe("a");
  });

  it("takes what any of the automation's bots can call, and nothing for a bot that is gone", async () => {
    const bots = { a: { connectorTools: { googlesheets: { tools: "*" as const } } }, b: { connectorTools: { googlecalendar: { tools: "*" as const } } } };
    expect(await slugs(tools(bots)(["a", "b"]))).toEqual(ALL);
    expect(await slugs(tools(bots)(["gone"]))).toEqual([]);
  });

  it("offers nothing where apps are not set up or cannot be read", async () => {
    expect(await tools({ a: {} }, { configured: () => false })(["a"])).toEqual({ apps: [], complete: true });
    for (const failing of ["list", "connected", "refusal"] as const) {
      expect(await tools({ a: {} }, { [failing]: async () => { throw new Error("down"); } })(["a"]), failing).toEqual({ apps: [], complete: false });
    }
  });
});

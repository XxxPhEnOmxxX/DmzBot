import { describe, expect, it } from "vitest";

import { availableTools, catalogProfileFromEnv, fullInputSchema } from "./agents-catalog.ts";
import { DMZBOT_TOOL_DEFINITIONS } from "./agents-dmzbot-tools.ts";

const listed = (env: Record<string, string>) => availableTools(catalogProfileFromEnv({ DMZ_BOT_ID: "maus", DMZ_TEAM_TOOLS: "1", ...env }));

describe("DmzBot's two notification tools on the wire", () => {
  const maus = listed({ DMZ_DMZBOT_TOOLS: "1" }).slice(-2) as Array<{ name: string; inputSchema: Record<string, any> }>;

  it("are listed last, in this order, only with DMZ_DMZBOT_TOOLS", () => {
    expect(maus.map((tool) => tool.name)).toEqual(["list_unread_notifications", "mark_notifications_read"]);
    for (const env of [{}, { DMZ_DMZBOT_TOOLS: "0" }, { DMZ_DMZBOT_TOOLS: "true" }] as Array<Record<string, string>>) {
      expect(listed(env).map((tool) => tool.name)).not.toEqual(expect.arrayContaining(["mark_notifications_read"]));
    }
  });

  it("keep flat, closed schemas with the required fields", () => {
    expect(maus.map((tool) => [tool.inputSchema.type, tool.inputSchema.additionalProperties, Object.keys(tool.inputSchema.properties), tool.inputSchema.required ?? []])).toEqual([
      ["object", false, [], []],
      ["object", false, ["ids"], ["ids"]],
    ]);
    expect(maus[1]!.inputSchema.properties.ids).toEqual({ type: "array", items: { type: "string" } });
    expect(fullInputSchema("mark_notifications_read")).toMatchObject({ properties: { ids: { type: "array", maxItems: 40 } } });
    expect(JSON.stringify(DMZBOT_TOOL_DEFINITIONS)).not.toMatch(/"(oneOf|anyOf|allOf|const|format)"/);
  });
});

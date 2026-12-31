import { expect, it } from "vitest";

import { BORN_CONNECTION_IDS, CONNECTION_IDS } from "../../shared/connections.ts";
import { availableTools } from "./agents-catalog.ts";
import type { CatalogProfile } from "./agents-catalog-profile.ts";

const PROFILE: CatalogProfile = { skillAuthoring: false, sharedComputers: false, voiceNotes: false, chief: true, botId: "bot" };

// A bot with everything connected is shown no list of what it lacks, so this schema is where it learns the ids.
it("gives whoever creates a bot every id it can be born connected to, and no other, and what the ambiguous ones are for", () => {
  const tool = availableTools(PROFILE).find(({ name }) => name === "create_bot")!;
  const connections = (tool.inputSchema as any).properties.connections;
  expect(connections.items).toEqual({ type: "string", enum: [...BORN_CONNECTION_IDS] });
  // A computer takes a person's trust, so no bot gives one.
  expect(BORN_CONNECTION_IDS).toEqual(CONNECTION_IDS.filter((id) => id !== "computer"));
  expect(connections.description).toContain("web: search and read pages");
  expect(connections.description).toContain("browser: operate a site");
});

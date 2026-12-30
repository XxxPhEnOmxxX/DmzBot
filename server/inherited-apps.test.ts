import { describe, expect, it } from "vitest";

import { connectionsOf } from "../shared/connections.ts";
import { readBy } from "./connections.ts";
import { appsComeByGrant, appsFromCreator, type AppGrants } from "./inherited-apps.ts";

const ADA = "ada@acme.test";
const OFF = { composio: false, connectorTools: {}, mcpServers: [] };
const chief = {
  createdBy: ADA, visibility: { people: [ADA] },
  composio: true, connectorTools: { gmail: { tools: ["GMAIL_FETCH_EMAILS"] } }, connectorScopes: { apps: { gmail: "read" as const } }, mcpServers: ["notes"],
};
/** The copy the server makes with connections out of effect, asked for by name. */
const copied = (creator: Parameters<typeof appsFromCreator>[0], created: Parameters<typeof appsFromCreator>[1]) => appsFromCreator(creator, created, false);
const grants = ({ composio, connectorTools, connectorScopes, mcpServers }: AppGrants) => ({ composio, connectorTools, connectorScopes, mcpServers });

describe("the connected apps a bot a Chief creates starts with", () => {
  it("are the Chief's own, level for level", () => {
    expect(copied(chief, { createdBy: ADA, visibility: { people: [ADA] } })).toEqual(grants(chief));
    expect(copied({ connectorScopes: { apps: { slack: "read" } } }, {})).toEqual({ connectorScopes: { apps: { slack: "read" } } });
    expect(copied({}, {}), "a Chief on every app makes a bot on every app").toEqual({});
  });

  it("go only to a bot with the Chief's owner", () => {
    expect(copied(chief, { createdBy: "cleo@acme.test", visibility: { people: [ADA] } })).toEqual(OFF);
    expect(copied(chief, { reportsTo: "cleo@acme.test", createdBy: ADA, visibility: { people: [ADA] } })).toEqual(OFF);
    expect(copied(chief, { visibility: { people: [ADA] } }), "nobody's bot from Ada's Chief").toEqual(OFF);
    expect(copied({ ...chief, createdBy: undefined, visibility: undefined }, { createdBy: ADA }), "Ada's bot from nobody's Chief").toEqual(OFF);
    expect(copied({ ...chief, createdBy: undefined, defaultBot: { person: ADA } }, { createdBy: ADA, visibility: { people: [ADA] } })).toEqual(grants(chief));
  });

  it("go only to a bot exactly the Chief's people see", () => {
    expect(copied(chief, { createdBy: ADA }), "everyone").toEqual(OFF);
    expect(copied(chief, { createdBy: ADA, visibility: "admins" })).toEqual(OFF);
    expect(copied(chief, { createdBy: ADA, visibility: { people: [ADA, "cleo@acme.test"] } })).toEqual(OFF);
    expect(copied({ ...chief, createdBy: undefined, visibility: "everyone" }, {})).toEqual(grants(chief));
  });
});

describe("once connections take effect", () => {
  const taken = readBy((bot, id) => connectionsOf(bot).includes(id));

  it("is told by the one switch", () => {
    expect(appsComeByGrant(readBy(() => true))).toBe(false);
    expect(appsComeByGrant(taken)).toBe(true);
  });

  it("copies none of the creator's apps and closes none: what is granted reaches the new bot by itself", () => {
    for (const created of [{ createdBy: ADA, visibility: { people: [ADA] } }, { createdBy: "cleo@acme.test" }]) {
      expect(appsFromCreator(chief, created, true)).toEqual({});
    }
  });
});

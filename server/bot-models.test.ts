import { describe, expect, it } from "vitest";

import { CONNECTION_IDS } from "../shared/connections.ts";
import { botModel, botModels, modelResources, personalStart } from "./bot-models.ts";
import type { BotRecord } from "./store.ts";

const bot = (more: Partial<BotRecord>) => ({ id: "b", ...more }) as BotRecord;

describe("bot models", () => {
  it("with nothing saved, New bot connects nothing and Personal bot connects everything there is", () => {
    expect(botModel({}, "new")).toMatchObject({ kind: "new", connections: [], apps: [], servers: [] });
    expect(botModel({}, "personal")).toMatchObject({ kind: "personal", connections: CONNECTION_IDS });
  });

  it("gives what was saved for each of the two", () => {
    const cfg = { newBotDefaults: { profile: {}, memory: {}, skills: [], routines: [], connections: ["web" as const] }, personalBotModel: { connections: ["files" as const] } };
    expect([botModel(cfg, "new")?.connections, botModel(cfg, "personal")?.connections]).toEqual([["web"], ["files"]]);
  });

  it("knows the product's ready bots, and nothing by an unknown name or one every object has", () => {
    expect(botModel({}, "inbox")).toMatchObject({ kind: "ready", apps: ["gmail"] });
    expect(["nope", "toString", "__proto__"].map((id) => botModel({}, id))).toEqual([undefined, undefined, undefined]);
  });

  it("lists the personal one only to who may edit it", () => {
    const kinds = (edits: boolean) => new Set(botModels({}, edits).map(({ kind }) => kind));
    expect([kinds(false), kinds(true)]).toEqual([new Set(["new", "ready"]), new Set(["new", "personal", "ready"])]);
  });

  it("names the apps and servers it expects as the company's resources", () => {
    expect(modelResources(botModel({}, "social")!)).toEqual(["mcp:postiz"]);
    expect(modelResources(botModel({}, "inbox")!)).toEqual(["app:gmail"]);
  });
});

describe("what a personal bot starts with", () => {
  const none = () => [];
  it("is the model's list, less what the administrator's default closed", () => {
    const closed = bot({ computer: "off", browser: false, managerLimits: { browser: false, toolsOff: ["images"] } as BotRecord["managerLimits"] });
    expect(personalStart({}, closed, none)).toEqual(CONNECTION_IDS.filter((id) => !["computer", "browser", "images"].includes(id)));
    expect(personalStart({}, bot({}), none)).toEqual(CONNECTION_IDS);
  });
  it("counts what the default's profile closes", () => {
    expect(personalStart({}, bot({ managerLimits: { capabilityProfile: "support" } as BotRecord["managerLimits"] }), () => ["web"])).not.toContain("web");
  });
});

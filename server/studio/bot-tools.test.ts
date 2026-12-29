import { describe, expect, it } from "vitest";

import { fullInputSchema } from "../drivers/agents-catalog.ts";
import { messengerGroupFamily } from "../messengers/group-operations.ts";
import { messengerFamily } from "../messengers/operations.ts";
import { triggerFamily } from "../messengers/trigger-operations.ts";
import { eventChannelFamily } from "../event-channels/studio-operations.ts";
import { createStudioOperations, type FamilyName, type OperationFamily } from "./apply.ts";
import { arrangeFamily } from "./arrange-operations.ts";
import { BOT_TOOLS, botToolOf, uncovered, type BotTool } from "./bot-tools.ts";
import { choiceFamily } from "./choice-operations.ts";
import { connectionFamily } from "./connection-operations.ts";
import { groupFamily } from "./group-operations.ts";
import { linkFamily } from "./link-operations.ts";
import { resourceFamily } from "./resource-operations.ts";

const none = {} as never;
/** Every family there is: the type refuses this file while one is missing. */
const FAMILIES: Record<FamilyName, OperationFamily> = {
  groups: groupFamily({ operations: none, impact: none, changed: none, heldBots: none, stop: none }), arrange: arrangeFamily(none), resources: resourceFamily(none), choices: choiceFamily(none), connections: connectionFamily(none), "agent-links": linkFamily(none),
  channels: messengerFamily(none), "messenger-groups": messengerGroupFamily(none),
  "event-channels": eventChannelFamily(none), triggers: triggerFamily(none),
};
const every = Object.values(FAMILIES);
/** Operations a bot does not reach yet, though the table says by which tool. It only gets shorter. */
const PENDING = ["agent-links/change_agent_link", "agent-links/create_agent_link", "agent-links/end_agent_link", "agent-links/pause_agent_link", "agent-links/resume_agent_link",
  "connections/connect_bot", "connections/disconnect_bot", "resources/release_resource", "resources/withdraw_resource"];

describe("each operation of the Studio", () => {
  it("has a tool that does it, or a written reason to have none", () => {
    const { missing, unknown } = uncovered(every), at = "BOT_TOOLS in server/studio/bot-tools.ts";
    expect(missing, `new operation: add a line for ${missing.join(", ")} to ${at}`).toEqual([]);
    expect(unknown, `no such operation any more: rename or remove ${unknown.join(", ")} in ${at}`).toEqual([]);
    for (const [name, family] of Object.entries(FAMILIES)) expect(family.name).toBe(name);
  });

  it("is noticed when it is new, and when it is gone", () => {
    const more: OperationFamily = { ...FAMILIES.arrange, operations: { ...FAMILIES.arrange.operations, paint: FAMILIES.arrange.operations.arrange! } };
    expect(uncovered([...every.filter((one) => one !== FAMILIES.arrange), more]).missing).toEqual(["arrange/paint"]);
    expect(uncovered(every.filter((one) => one !== FAMILIES.arrange)).unknown).toEqual(["arrange/arrange"]);
  });

  it("comes by a bot exactly when a tool that exists does it", () => {
    const reached = (family: OperationFamily, op: string, { tool }: Extract<BotTool, { tool: string }>) => family.operations[op]!.paths.includes("bot") && fullInputSchema(tool) !== undefined;
    const waiting = every.flatMap((family) => Object.keys(family.operations).flatMap((op) => {
      const by = botToolOf(family.name, op)!;
      return "tool" in by && !reached(family, op, by) ? [`${family.name}/${op}`] : [];
    }));
    expect(waiting.sort()).toEqual(PENDING);
  });

  it("on a channel or a group of a messenger is for the screen alone (N3)", () => {
    for (const family of [FAMILIES.channels, FAMILIES["messenger-groups"], FAMILIES["event-channels"], FAMILIES.triggers]) for (const [op, { paths }] of Object.entries(family.operations)) {
      expect(paths, op).toEqual(["screen"]);
      expect(botToolOf(family.name, op), op).toMatchObject({ none: "web-only", where: expect.any(String) });
    }
    const webOnly = Object.keys(BOT_TOOLS).filter((key) => "none" in BOT_TOOLS[key as keyof typeof BOT_TOOLS]!);
    expect(new Set(webOnly.map((key) => key.split("/")[0]))).toEqual(new Set(["channels", "messenger-groups", "event-channels", "triggers"]));
  });
});

it("two families with one name for an operation do not start together", () => {
  const two = [FAMILIES.groups, { ...FAMILIES["messenger-groups"], operations: { change_group: FAMILIES.groups.operations.change_group! } }];
  expect(() => createStudioOperations({ families: two } as never)).toThrow("two families of operations declare change_group");
  expect(() => createStudioOperations({ families: every.filter(({ name }) => name !== "messenger-groups") } as never)).not.toThrow();
});

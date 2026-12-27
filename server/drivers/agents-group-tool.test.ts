// The schema a call without operations hands over: the work of a group is in it only where the server has it (2026-12-27-81).
import { expect, it } from "vitest";

import { callGroupSetup, GROUP_OPERATIONS_SCHEMA } from "./agents-group-tool.ts";

const answer = async (groups: object[]) => {
  const { text } = await callGroupSetup({}, { botId: "b", threadId: "t", client: { api: async () => ({ groups }) } } as never, async () => ({ text: "" }));
  return JSON.parse(text) as { how: string; operations: typeof GROUP_OPERATIONS_SCHEMA; groups: object[] };
};

it("is byte for byte what it was while no group carries its work", async () => {
  const plain = await answer([{ id: "u", name: "South" }]);
  expect(JSON.stringify(plain.operations)).toBe(JSON.stringify(GROUP_OPERATIONS_SCHEMA));
  expect(JSON.stringify(plain)).not.toMatch(/set_group_work|resource bot/);
});

it("has set_group_work, its fields and what it is for where a group carries it", async () => {
  const work = { bot: null, person: null, pick: "load", types: [], resource: false };
  const { how, operations, groups } = await answer([{ id: "u", name: "South", work }]);
  expect(operations.items.properties.op.enum).toContain("set_group_work");
  expect(operations.items.properties).toMatchObject({ pick: { enum: ["load", "order", "type"] }, types: { type: "array" } });
  expect(how).toMatch(/resource bot/);
  expect(groups).toEqual([{ id: "u", name: "South", work }]);
  expect(JSON.stringify(GROUP_OPERATIONS_SCHEMA)).not.toContain("set_group_work");
});

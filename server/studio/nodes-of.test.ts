import { expect, it } from "vitest";

import { STUDIO_ROOT } from "../../shared/studio.ts";
import { BOT_TOOLS } from "./bot-tools.ts";
import { NODE_OPERATIONS, nodesOf } from "./nodes-of.ts";

it("says of every operation the Studio has which nodes it touches", () => {
  const every = [...new Set(Object.keys(BOT_TOOLS).map((key) => key.slice(key.indexOf("/") + 1)))];
  expect(every.filter((op) => !NODE_OPERATIONS.includes(op))).toEqual([]);
  expect(NODE_OPERATIONS.filter((op) => !every.includes(op))).toEqual([]);
});

it("names them by the ids of the reading", () => {
  const of = (kept: object) => nodesOf(kept as never);
  expect(of({ op: "create_group", name: "Caixa", id: "g1" })).toEqual(["unit:g1"]);
  expect(of({ op: "add_person", group: "g1", person: "u1", role: "member" })).toEqual(["unit:g1"]);
  expect(of({ op: "move_bot", bot: "a", group: "g1" })).toEqual(["bot:a", "unit:g1"]);
  expect(of({ op: "move_bot", bot: "a", group: "none" })).toEqual(["bot:a"]);
  expect(of({ op: "set_coordinator", group: "g1", bot: "none" })).toEqual(["unit:g1"]);
  expect(of({ op: "set_group_work", group: "g1", bot: "a" })).toEqual(["unit:g1", "bot:a"]);
  expect(of({ op: "set_reach", reach: "company" })).toEqual([STUDIO_ROOT]);
  expect(of({ op: "pause", node: "unit:g1", paused: true })).toEqual(["unit:g1"]);
  expect(of({ op: "arrange", node: "bot:a", parent: "unit:g1" })).toEqual(["bot:a"]);
  expect(of({ op: "release_resource", family: "mcp", name: "notas", node: STUDIO_ROOT })).toEqual([STUDIO_ROOT]);
  for (const op of ["set_bot_servers", "set_bot_app", "set_bot_skill", "connect_bot", "disconnect_bot"]) expect(of({ op, bot: "a" })).toEqual(["bot:a"]);
  expect(of({ op: "add_channel", name: "x" })).toEqual([]);
  expect(of({ op: "toString" })).toEqual([]);
});

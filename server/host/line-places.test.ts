import { expect, it } from "vitest";

import type { Audience } from "../audience.ts";
import { testLines } from "../work-lines/testing/test-lines.ts";
import { createLinePlaces } from "./line-places.ts";

function world() {
  const lines = testLines(), audiences = new Map<string, Audience>([["ana-1", "member:p_ana"], ["ana-2", "member:p_ana"], ["bo-1", "member:p_bo"], ["lost", "member:p_managers"], ["hall-1", "room:hall"], ["hall-2", "room:hall"], ["job", "room:hall"], ["event", "subject:x"]]);
  const tasks = (ids: string[]) => ids.map((threadId, at) => ({ threadId, createdAt: at + 1 }));
  const bots = [{ id: "orders", threadId: "ana-1", tasks: tasks(["ana-1", "ana-2", "bo-1", "lost", "job", "event"]) }, { id: "helper", threadId: "h", tasks: tasks(["h"]) }];
  const groups = [{ id: "hall", threadId: "hall-1", createdAt: 3, memberIds: ["orders", "helper"], tasks: tasks(["hall-1", "hall-2"]) }];
  const places = createLinePlaces({
    lines, audienceOf: (thread) => audiences.get(thread) ?? "team", isPerson: (key) => key === "p_ana" || key === "p_bo",
    store: { groups: groups as never, bot: (id: string) => bots.find((one) => one.id === id), botByThread: (id: string) => bots.find((one) => one.tasks.some((task) => task.threadId === id)), group: (id: string) => groups.find((one) => one.id === id), groupByThread: (id: string) => groups.find((one) => one.tasks.some((task) => task.threadId === id)) } as never,
  });
  const named = (bot: string) => places.linesOf(bot).map((line) => [line.origin, line.ref, places.sessionsOf(line).map(({ thread }) => thread)]);
  return { lines, audiences, bots, groups, places, named };
}

it("gives each person and each room one line of the bot, and nobody's conversation none", () => {
  const { named, lines } = world();
  expect(named("orders")).toEqual([["person", "p_ana", ["ana-1", "ana-2"]], ["person", "p_bo", ["bo-1"]], ["room", "hall", ["job", "hall-1", "hall-2"]]]);
  expect(named("orders"), "asked again, the same ones").toHaveLength(3);
  expect(named("helper"), "a room is a line of each of its bots").toEqual([["room", "hall", ["hall-1", "hall-2"]]]);
  expect([lines.registry()!.lineOfThread("lost"), lines.registry()!.lineOfThread("event")]).toEqual([null, null]);
});

it("knows the line of a conversation as its first turn starts", () => {
  const { places, lines } = world();
  places.started("bo-1");
  places.started("event");
  places.started("nowhere");
  expect(lines.registry()!.lineOfThread("bo-1")).toMatchObject({ origin: "person", ref: "p_bo", bot: "orders" });
  expect(lines.registry()!.lineOfThread("event")).toBeNull();
  expect(places.ofThread("bo-1", "orders")).toBe(lines.registry()!.lineOfThread("bo-1")!.id);
  expect(places.ofThread("hall-1", "orders")).not.toBe(places.ofThread("hall-1", "helper"));
  expect(places.ofThread("bo-1", "helper"), "another bot's conversation").toBeNull();
});

it("leaves out a conversation that stopped being that person's, and the line of a room that is gone", () => {
  const { places, audiences, groups, named } = world();
  named("orders");
  audiences.set("ana-2", "member:p_managers");
  expect(named("orders")[0]).toEqual(["person", "p_ana", ["ana-1"]]);
  expect(places.ofThread("ana-2", "orders")).toBeNull();
  audiences.set("job", "member:p_managers");
  groups.length = 0;
  expect(named("orders").map(([origin]) => origin)).toEqual(["person", "person"]);
});

it("keeps the line of a person or a room when its last conversation goes, and drops them with the bot", () => {
  const { lines, places, named } = world(), registry = lines.registry()!;
  named("orders");
  const bo = registry.lineOfThread("bo-1")!;
  expect(lines.forget("bo-1")).toBeNull();
  expect(registry.line(bo.id), "what was said of it may name it").toMatchObject({ ref: "p_bo" });
  const item = registry.startSession({ bot: "orders", origin: "item", source: "ch", ref: null }, "event");
  expect(lines.forget("event")).toBe(item.id);
  for (const thread of ["ana-1", "ana-2", "job"]) lines.forget(thread);
  lines.botGone("orders");
  expect([registry.linesOf("orders"), places.linesOf("helper").length]).toEqual([[], 1]);
});

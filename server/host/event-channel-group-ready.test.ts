import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import type { SlotFilling } from "../../shared/event-channel-edits.ts";
import { createAutomationAuthority } from "./automation-authority.ts";
import { type ChannelBot, createChannelReadiness, type NeedState, type ReadinessDeps } from "./event-channel-readiness.ts";

const AUTHOR = `p_${"a".repeat(22)}`;
const flow = JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument;

function world(team: readonly string[], needs: Record<string, NeedState>) {
  const { lacks, leftOut } = createChannelReadiness({ units: () => new Map(), respondsFor: () => false,
    channels: { secret: () => "x", callSecret: () => null }, people: { permissionsOf: () => new Set(["webhooks.create"]) }, level: (_person, id) => (id === "far" ? "none" : "chat"),
    bot: (): ChannelBot => ({ ready: true, owner: null }), need: (id) => needs[id] ?? "allowed", tool: () => "allowed", members: (one) => ("bots" in one ? one.bots : team),
  } satisfies ReadinessDeps);
  const channel = { id: "ch", flow, slots: { "north-team": { team: "sales" }, "south-team": { bots: ["s"] } } as Record<string, SlotFilling> };
  return { lacks: () => lacks(channel, AUTHOR), leftOut: () => leftOut(channel, AUTHOR) };
}
const lacks = (...of: Parameters<typeof world>) => world(...of).lacks();

it("turns on a group when one of its bots has what the flow needs", () => {
  expect(lacks(["a", "b", "far"], { b: "missing" })).toEqual([]);
});

it("does not turn on a group none of whose bots can take a subject, and says why of each", () => {
  expect(lacks(["a", "far"], { a: "missing" })).toEqual([
    { code: "need-missing", slot: "north-team", bot: "a", need: "mcp:orders" },
    { code: "author-lacks-access", slot: "north-team", bot: "far" },
  ]);
  expect(lacks([], {})).toEqual([{ code: "slot-empty", slot: "north-team" }]);
});

it("says who of a group is left out, and why, though the channel turns on", () => {
  expect(world(["a", "b", "far"], { b: "missing" }).leftOut()).toEqual([
    { code: "need-missing", slot: "north-team", bot: "b", need: "mcp:orders" }, { code: "author-lacks-access", slot: "north-team", bot: "far" },
  ]);
  expect(world(["a"], {}).leftOut()).toEqual([]);
});

it("does not pause a channel while its author reaches one bot of each group", () => {
  const authority = createAutomationAuthority({ people: { permissionsOf: () => new Set(["webhooks.create"]) }, level: (_person, id) => (id === "far" ? "none" : "chat") });
  const blocked = (...groups: string[][]) => authority.blocked("channel", { createdBy: AUTHOR, botId: "a", botIds: groups.flat(), botGroups: groups });
  expect(blocked(["a", "far"])).toBeUndefined();
  expect([blocked(["far"]), blocked(["a"], ["far"])]).toEqual(["author-lacks-access", "author-lacks-access"]);
  // A team nobody is in now: its notices wait, and the author hears of that.
  expect(blocked(["a"], [])).toBeUndefined();
});

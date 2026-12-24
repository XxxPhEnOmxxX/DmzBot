import { describe, expect, it } from "vitest";

import type { ChannelGroups } from "./store.ts";
import { type Edit, HOUR, MINUTE, order, south, values, world } from "./testing/inside-world.ts";

type World = ReturnType<typeof world>;
/** An order that north gave to south, whose turn on it ended too. */
function given(one: World) {
  const first = one.begun();
  one.emit(first.subject, "hand_over", south);
  one.box.store.finished(first.id);
  for (const { id } of one.run()) one.box.store.finished(id);
  return first.subject!;
}
/** Where an order that the rules send to north goes. */
const goes = (one: World, more: object = {}) => { one.send(order(more)); const turns = one.run(); for (const { id } of turns) one.box.store.finished(id); return turns.map(({ slot }) => slot); };
const reopens: Edit = (node, flow) => {
  node("rules").cases.unshift({ port: "back", when: [{ field: "assignee", is: "equals", value: "back" }] });
  flow.nodes.push({ id: "again", type: "state", set: "open" });
  flow.links.push(["rules.back", "again"]);
};

describe("a subject a bot gave away", () => {
  it("stays there, whatever the rules say of the next events from outside", () => {
    const one = world();
    given(one);
    expect([goes(one), goes(one)]).toEqual([["south-team"], ["south-team"]]);
    one.restart();
    expect(goes(one)).toEqual(["south-team"]);
    expect(one.box.store.trail(one.box.id).find(({ effect }) => effect === "wake")).toMatchObject({ node: "call", slot: "south-team", signal: null });
    expect(goes(one, { id: 8 })).toEqual(["north-team"]);
  });

  it("is told of them by its own step, with the fields of the step the rules chose", () => {
    const one = world((node, flow) => {
      flow.nodes.push({ id: "desk", type: "wake", to: [{ slot: "south-team" }], fields: ["order"], instructions: "Balcão." });
      flow.links = flow.links.filter(([from]) => from !== "rules.over").concat([["rules.over", "desk"]]);
      node("call").fields = ["order", "status", "region"];
    });
    given(one);
    one.send(order());
    const [turn] = one.run();
    expect(turn).toMatchObject({ node: "desk", slot: "south-team" });
    expect(values(turn!.events[0]!.fields)).toEqual({ order: "7", status: "new", region: "north" });
  });

  it("does what the rules say when that wakes nobody", () => {
    const one = world();
    given(one);
    expect(one.send(order({ region: "west" })).results).toEqual([{ effect: "ignored", why: "no-destination" }]);
    expect(one.send(order({ assigneeId: "9" })).results).toEqual([{ effect: "state", why: null }]);
    expect(one.send(order({ status: "closed" })).results).toEqual([{ effect: "state", why: null }]);
  });

  it("is not turned aside by an event from outside that comes before the turn begins", () => {
    for (const queued of [false, true]) {
      const one = world(), first = one.begun();
      one.emit(first.subject, "hand_over", south);
      if (queued) for (const { id } of one.due(0).ready) one.box.store.queued(id, "next");
      expect(one.send(order())).toEqual({ results: [{ effect: "wake", why: null }], cancelled: [] });
      if (!queued) for (const { id } of one.due().ready) one.box.store.queued(id, "next");
      expect(one.box.store.start("next")).toMatchObject({ batch: { slot: "south-team" }, events: [{ type: "hand_over" }, { type: "OrderChanged" }] });
    }
  });

  it("is not given away by an event for the bot that sent it, nor by a channel that only watches", () => {
    const one = world(), first = one.begun();
    expect(one.emit(first.subject, "hand_over", { team: "north" })).toMatchObject({ is: "woke", slot: "north-team" });
    one.box.store.finished(first.id);
    one.box.store.finished(one.run(0)[0]!.id);
    expect(goes(one, { region: "south" })).toEqual(["south-team"]);
    const other = world(), turn = other.begun();
    other.box.store.setState(other.box.id, "watching");
    other.emit(turn.subject, "hand_over", south);
    other.box.store.setState(other.box.id, "on");
    other.box.store.finished(turn.id);
    expect(goes(other)).toEqual(["north-team"]);
  });

  it("goes to whom it was given last", () => {
    const one = world(), first = one.begun();
    one.emit(first.subject, "hand_over", south);
    one.box.store.finished(first.id);
    const [turn] = one.run(0);
    one.emit(turn!, "hand_over", { team: "north" });
    one.box.store.finished(turn!.id);
    for (const { id } of one.run(0)) one.box.store.finished(id);
    expect(goes(one)).toEqual(["north-team"]);
  });
});

describe("a subject given away, once the rules point to a third destination", () => {
  /** Orders with this assignee go to the reserve, by the rules. */
  const third: Edit = (node, flow) => {
    node("rules").cases.unshift({ port: "third", when: [{ field: "assignee", is: "equals", value: "third" }] });
    flow.links.push(["rules.third", "reserve"]);
  };
  const away = { assigneeId: "third" };

  it("goes there, and from then on where they say", () => {
    const one = world(third);
    given(one);
    expect(goes(one, away)).toEqual(["backup"]);
    one.restart();
    expect([goes(one), goes(one, { region: "south" }), goes(one, away)]).toEqual([["north-team"], ["south-team"], ["backup"]]);
  });

  it("stays when they come to agree with it and then go back to what they said when it was given", () => {
    const one = world(third);
    given(one);
    expect([goes(one, { region: "south" }), goes(one), goes(one, away)]).toEqual([["south-team"], ["south-team"], ["backup"]]);
  });

  it("is measured anew when it is given again after that", () => {
    const one = world(third);
    given(one);
    one.send(order(away));
    const [turn] = one.run();
    one.emit(turn!, "hand_over", south);
    one.box.store.finished(turn!.id);
    for (const { id } of one.run(0)) one.box.store.finished(id);
    expect([goes(one, away), goes(one)]).toEqual([["south-team"], ["north-team"]]);
  });

  it("stays when that is where they already pointed as it was given on", () => {
    const one = world(third);
    given(one);
    one.send(order({ region: "south" }));
    const [turn] = one.run();
    one.emit(turn!, "hand_over", { team: "north" });
    one.box.store.finished(turn!.id);
    for (const { id } of one.run(0)) one.box.store.finished(id);
    expect([goes(one, { region: "south" }), goes(one, away)]).toEqual([["north-team"], ["backup"]]);
  });

  it("goes there also when it is a destination that had it, which the rules had not chosen", () => {
    const one = world(third);
    given(one);
    one.send(order());
    const [turn] = one.run();
    one.emit(turn!, "hand_over", { team: "north" });
    one.box.store.finished(turn!.id);
    for (const { id } of one.run(0)) one.box.store.finished(id);
    expect(goes(one, { region: "south" })).toEqual(["south-team"]);
  });

  it("takes along the notice that was still waiting for its new owner, whose turn is then not the subject's", () => {
    const one = world(third), first = one.begun();
    one.emit(first, "hand_over", south);
    one.box.store.finished(first.id);
    const [turn] = one.run(0);
    one.send(order(away));
    expect(one.emit(turn!, "hush")).toEqual({ is: "refused", why: "not-yours" });
    one.box.store.finished(turn!.id);
    expect(one.run()).toMatchObject([{ slot: "backup" }]);
  });

  it("stays while the channel only watches", () => {
    const one = world(third);
    given(one);
    one.box.store.setState(one.box.id, "watching");
    one.send(order(away));
    expect(one.box.store.trail(one.box.id)[0]).toMatchObject({ effect: "would-wake", slot: "backup" });
    one.box.store.setState(one.box.id, "on");
    expect(goes(one)).toEqual(["south-team"]);
  });
});

describe("a subject the server's own event took to another destination", () => {
  /** An order whose turn failed, or whose question nobody answered, and which the reserve took. */
  const taken = (one: World, how: "failed" | "unanswered") => {
    const first = one.begun();
    if (how === "failed") one.box.store.finished(first.id, "failed");
    else {
      one.box.store.questions.open({ thread: first.thread, id: "q", channel: one.box.id, subject: first.subject!, slot: "north-team", bot: "a", run: first.id, dueAt: one.clock.now + HOUR });
      one.clock.now += HOUR;
      one.box.store.finished(first.id);
      one.box.store.questions.take(one.clock.now);
      expect(one.box.store.expire({ thread: first.thread, id: "q" })).toMatchObject({ effect: { is: "woke", slot: "backup" } });
    }
    const [reserve] = one.run(0);
    expect(reserve!.slot).toBe("backup");
    one.box.store.finished(reserve!.id);
    return first;
  };
  const asks: Edit = (_node, flow) => { flow.links = flow.links.filter(([from]) => from !== "rules.silence").concat([["rules.silence", "reserve"]]); };

  it("stays there, as if a bot had given it", () => {
    for (const how of ["failed", "unanswered"] as const) {
      const one = world(asks);
      taken(one, how);
      expect([goes(one), goes(one)], how).toEqual([["backup"], ["backup"]]);
      expect(goes(one, { region: "south" }), how).toEqual(["south-team"]);
    }
  });

  it("is nobody's when it woke the same one again", () => {
    const one = world((node) => { node("reserve").to = [{ slot: "north-team" }]; }), first = one.begun();
    expect(one.box.store.finished(first.id, "failed")).toMatchObject({ emitted: { effect: { slot: "north-team" } } });
    for (const { id } of one.run(0)) one.box.store.finished(id);
    expect([goes(one, { region: "south" }), goes(one)]).toEqual([["south-team"], ["north-team"]]);
  });
});

describe("a group a subject was given to", () => {
  const groups = (busy: () => boolean): ChannelGroups => ({ members: (_channel, slot) => (slot === "south-team" ? ["b", "d"] : null), now: () => (busy() ? "busy" : "free") });

  it("keeps it as one bot does", () => {
    const one = world(undefined, { groups: groups(() => false) });
    given(one);
    expect(goes(one)).toEqual(["south-team"]);
  });

  it("never loses it for having too many waiting, as it may an event from outside", () => {
    let busy = true;
    const one = world((node) => { node("call").maxWaiting = 1; }, { groups: groups(() => busy) }), first = one.begun();
    one.send(order({ id: 8, region: "south" }));
    one.due();
    one.send(order({ id: 9, region: "south" }));
    expect(one.due().crowded).toMatchObject([{ count: 1 }]);
    one.emit(first.subject, "hand_over", south);
    expect(one.due().crowded).toEqual([]);
    busy = false;
    expect(one.run(MINUTE).map(({ subject }) => subject)).toContain(first.subject);
  });
});

describe("a subject given away goes back to the rules", () => {
  it("once it closes, by a rule or for being idle", () => {
    const one = world();
    given(one);
    one.send(order({ status: "closed" }));
    expect(goes(one)).toEqual(["north-team"]);
    for (const sweep of [false, true]) {
      const idle = world();
      given(idle);
      idle.clock.now += 200 * HOUR;
      if (sweep) idle.box.store.sweep();
      expect(goes(idle), String(sweep)).toEqual(["north-team"]);
      expect(goes(idle), String(sweep)).toEqual(["north-team"]);
    }
  });

  it("once its destination leaves the flow or loses its bots, even if it is back before the next event", () => {
    const one = world();
    given(one);
    one.revise((node) => { node("call").to = node("call").to.filter(({ slot }: { slot: string }) => slot !== "south-team"); });
    one.revise(() => {});
    expect(goes(one)).toEqual(["north-team"]);
    const other = world();
    given(other);
    other.revise(() => {}, { ...other.slots, "south-team": { bots: [] } });
    other.revise(() => {});
    expect(goes(other)).toEqual(["north-team"]);
  });

  it("when nobody there can answer the event that comes, and stays with them", () => {
    let away = false;
    const one = world(undefined, { answers: (_channel, slot) => !(away && slot === "south-team") }), first = one.begun();
    one.emit(first.subject, "hand_over", south);
    away = true;
    one.send(order());
    one.box.store.finished(first.id);
    expect(one.run()).toMatchObject([{ slot: "north-team" }]);
    away = false;
    expect(one.box.store.trail(one.box.id).filter(({ slot }) => slot === "south-team")).toHaveLength(1);
    one.send(order());
    expect(one.box.store.trail(one.box.id)[0]).toMatchObject({ effect: "wake", slot: "north-team" });
  });
});

describe("a subject given away stays so", () => {
  it("through a silence", () => {
    const one = world(reopens);
    given(one);
    one.send(order({ assigneeId: "9" }));
    one.send(order({ assigneeId: "back" }));
    expect(goes(one)).toEqual(["south-team"]);
  });

  it("through a pause, after which who has it is woken for what came meanwhile", () => {
    const one = world();
    given(one);
    one.box.store.setState(one.box.id, "paused");
    one.send(order());
    one.box.store.setState(one.box.id, "on");
    expect(one.box.store.wakeMissed(one.box.id, (slot) => (slot === "south-team" ? "b" : "a"))).toEqual({ woken: 1, left: 0 });
    expect(one.run(0)).toMatchObject([{ slot: "south-team", events: [], missed: { count: 1 } }]);
  });

  it("when the pause dropped the very notice that gave it, and then it is told what it is about", () => {
    const one = world(), first = one.begun();
    one.emit(first.subject, "hand_over", south);
    one.box.store.finished(first.id);
    one.box.store.setState(one.box.id, "paused");
    one.box.store.setState(one.box.id, "on");
    expect(one.box.store.wakeMissed(one.box.id, (slot) => (slot === "south-team" ? "b" : "a"))).toEqual({ woken: 1, left: 0 });
    expect(one.run(0)).toMatchObject([{ slot: "south-team", missed: { count: 1 }, events: [{ type: null, fields: [{ name: "order", value: "7", kept: true }, { name: "status", value: "new", kept: true }] }] }]);
  });
});

// With whose authority a woken bot acts, what would have opened a card, and who may say yes (2026-12-27-81, P6).
import { describe, expect, it } from "vitest";

import type { ActionAsk } from "../../shared/mandate.ts";
import type { DemandPatch, NewDemand } from "../../shared/demands.ts";
import { openRuntimeStore } from "../runtime/store.ts";
import { createDemandAuthority, opensCard } from "./authority.ts";
import { openDemandLifecycle } from "./lifecycle.ts";

const ANA = `p_${"a".repeat(22)}`, BOB = `p_${"b".repeat(22)}`;
const at = { outside: false, fullAccess: true };
const call = (cls: ActionAsk["cls"], tool: string, server?: string) => ({ cls, tool, ...(server ? { server } : {}) });

describe("what would open a card with the person there", () => {
  it.each([
    ["a click or a command that reached the server", call("native", "vm_exec"), { outside: true }, false],
    ["a change of its own", call("write", "memory_update", "agents"), {}, false],
    ["the same after outside content", call("write", "memory_update", "agents"), { outside: true }, true],
    ["a message by an app at Full access", call("send-pay", "GMAIL_SEND_EMAIL", "composio"), {}, false],
    ["the same below it", call("send-pay", "GMAIL_SEND_EMAIL", "composio"), { fullAccess: false }, true],
    ["the same where the bot sends without asking", call("send-pay", "GMAIL_SEND_EMAIL", "composio"), { fullAccess: false, outbound: { policy: "allow" } }, false],
    ["the same where the bot always asks", call("send-pay", "send_email", "email"), { outbound: { policy: "ask" } }, true],
    ["a payment after outside content, whatever the rule", call("send-pay", "STRIPE_CREATE_PAYMENT", "composio"), { outside: true, outbound: { policy: "allow" } }, true],
    ["a message after outside content where the bot sends without asking", call("send-pay", "message_person", "agents"), { outside: true, outbound: { policy: "allow" } }, false],
    ["a message to a person where the bot always asks", call("send-pay", "message_person", "agents"), { outbound: { policy: "ask" } }, false],
    ["publishing where the bot always asks", call("send-pay", "publish_app", "agents"), { outbound: { policy: "ask" } }, true],
    ["a person's own server where the bot always asks", call("write", "add_note", "crm"), { outbound: { policy: "ask" } }, true],
  ] as const)("%s", (_what, action, where, card) => {
    expect(opensCard(action, { ...at, ...where } as Parameters<typeof opensCard>[1])).toBe(card);
  });
});

function world() {
  const runtime = openRuntimeStore(":memory:"), lost = new Set<string>();
  const life = openDemandLifecycle(runtime, { now: () => 1_000, who: () => null, lineOf: () => null, rootLine: () => null, words: { writing: () => false, pending: () => false }, conversationLost: (thread) => lost.has(thread), sessionDone: () => {}, log: () => {} });
  const shown: unknown[] = [], told: string[] = [], where: { outside: boolean; fullAccess: boolean } = { ...at };
  const pendings: any[] = [], answers: unknown[] = [], roots = new Map<string, string>(), woken = new Set<string>(["g"]), gone = new Set<string>();
  let running: string[] = [], heard: (one: any) => void = () => {};
  const authority = createDemandAuthority({
    life: () => ({ ...life, demandsOfTurn: () => running }), rootOf: (run) => roots.get(run), sourceOf: (line) => (line === "l-item" ? "c1" : null),
    automation: (id) => (id === "c1" || id === "r1"), woken: (_thread, generation) => woken.has(generation), may: ({ person }) => !gone.has(person ?? ""),
    where: () => where, show: (_turn, what, unknown) => { shown.push([what, unknown]); }, alone: ({ id }) => { told.push(id); },
    mandates: {
      pendings: () => pendings, told: (id) => { pendings.find((one) => one.id === id).told = true; }, onSettled: (listener) => { heard = listener; },
      answer: (id, allow, person) => { answers.push([id, allow, person]); const one = pendings.find((p) => p.id === id); one.state = allow ? "allowed" : "refused"; heard(one); return true; },
    },
  });
  const open = (more: Partial<NewDemand> = {}, run?: string, woke = false) => {
    const demand = life.demands.insert({ line: "l", owner: "kiwi", unit: null, requester: { kind: "person", ref: ANA }, origin: { kind: "person", source: "chat" }, owes: "bot", person: ANA, title: "Shirts", need: "", label: "",
      status: "active", reason: null, urgent: false, dueAt: null, nextCheckAt: 5_000, asked: 0, askedAt: null, idleWakes: 0, quote: "", evidence: "", ...more }, { kind: "opened", at: 1, by: { kind: "server" } });
    if (run) life.demands.addRun(demand.id, run, "t", woke);
    return demand;
  };
  const waits = (id: string, person = ANA) => { pendings.push({ id: `p-${id}`, subject: { kind: "demand", id }, demands: [id], responsible: person, state: "waiting", tool: "send_mail", target: "to: x" }); life.askedYes([id], person); };
  return { told, lost, shown, where, authority, life, open, waits, pendings, answers, roots, gone, turn: { botId: "kiwi", threadId: "t", generation: "g" }, run: (...ids: string[]) => { running = ids; } };
}

describe("whose authority it has", () => {
  it("is the automation's for what one began, whatever the demand says of a person, and the one place that answers it", () => {
    const { authority, open, roots } = world();
    expect(authority.automationOf(open())).toBeUndefined();
    expect(authority.automationOf(open({ origin: { kind: "routine", source: "routine", ref: "r1" }, requester: { kind: "routine", ref: "r1" } }))).toBe("r1");
    expect(authority.automationOf(open({ line: "l-item", origin: { kind: "outside", source: "webhook" }, requester: { kind: "channel", ref: "l-item" } }, "root"))).toBe("c1");
    expect(authority.automationOf(open({ origin: { kind: "outside", source: "webhook" }, requester: { kind: "routine", ref: "gone" } })), "one that was deleted").toBeUndefined();
    roots.set("part", "root");
    expect(authority.automationOf(open({ origin: { kind: "outside", source: "webhook" }, requester: { kind: "bot", ref: "mango" } }, "part")), "work handed on keeps its origin").toBe("c1");
  });

  it("is the one of the turn a bot opened it in, as that automation is now, and what was handed on from it has it too", () => {
    const { authority, open, roots, life } = world(), by = { requester: { kind: "bot", ref: "kiwi" }, person: null } as const, outside = { kind: "outside", source: "webhook" } as const;
    expect(authority.automationOf(open({ ...by, origin: outside, automation: "c1" }, "made"))).toBe("c1");
    roots.set("next", "made");
    expect(authority.automationOf(open({ ...by, origin: outside }, "next"))).toBe("c1");
    const kept = open({ ...by, origin: outside, automation: "c1" });
    expect(life.demands.update(kept.id, kept.version, { title: "Socks", automation: "r1" } as DemandPatch, { kind: "updated", at: 2, by: { kind: "server" } })?.automation, "no later change gives it another").toBe("c1");
    expect(authority.automationOf(open({ ...by, origin: outside, automation: "gone" })), "one that was deleted").toBeUndefined();
    expect(authority.automationOf(open({ ...by, origin: outside })), "none is made up").toBeUndefined();
  });

  it("tells of the demand that had nobody behind it, and of none in a turn that has none", () => {
    const { authority, open, run, turn, told } = world(), one = open({ person: null, requester: { kind: "bot", ref: "kiwi" }, origin: { kind: "outside", source: "peer" } });
    run(one.id);
    authority.source(turn)!.alone();
    run();
    authority.source(turn)!.alone();
    expect(told).toEqual([one.id]);
  });

  it("is read from the turn's own demands, and from none in a turn nobody woke", () => {
    const { authority, open, run, turn, gone } = world(), one = open();
    run(one.id);
    expect(authority.source({ ...turn, generation: "chat" })).toBeUndefined();
    expect(authority.source(turn)).toMatchObject({ ids: [one.id], person: ANA });
    expect(authority.source(turn)!.stands()).toBe(true);
    gone.add(ANA);
    expect(authority.source(turn)!.stands()).toBe(false);
    run();
    expect(authority.source(turn), "a woken turn whose demand went still has nobody in it").toMatchObject({ ids: [], person: null });
  });

  it("is known of handed-on work by the root that is saved", () => {
    const { authority, open, roots } = world();
    open({}, "wake", true); open({}, "chat");
    roots.set("a", "wake"); roots.set("b", "chat"); roots.set("wake", "wake");
    expect([authority.wokenWork("a"), authority.wokenWork("wake"), authority.wokenWork("b"), authority.wokenWork("none")]).toEqual([{}, {}, undefined, undefined]);
  });
});

describe("the yes", () => {
  it("is the person's it waits for, and nobody else's: the human of a resource bot included", () => {
    const { authority, open, waits, life, answers } = world(), { id } = open();
    expect(authority.authorize(id, ANA, "yes")).toEqual({ ok: false, refused: "not-waiting" });
    waits(id);
    expect(authority.authorize(id, BOB, "yes")).toEqual({ ok: false, refused: "not-yours" });
    expect(answers).toEqual([]);
    expect(authority.authorize(id, ANA, "yes")).toEqual({ ok: true });
    expect(life.demands.get(id)).toMatchObject({ status: "active", owes: "bot", nextCheckAt: 1_000 });
    expect(authority.authorize(id, ANA, "yes"), "once").toEqual({ ok: false, refused: "not-waiting" });
    expect(authority.authorize("dnone", ANA, "yes")).toEqual({ ok: false, refused: "not-waiting" });
  });

  it("is for the one action that was shown, which only who may answer it is told", () => {
    const { authority, open, waits } = world(), { id } = open();
    expect(authority.asks(id, ANA)).toEqual([]);
    waits(id);
    const [ask] = authority.asks(id, ANA);
    expect(ask).toEqual({ id: ask!.id, tool: "send_mail", target: "to: x" });
    expect(authority.asks(id, BOB)).toEqual([]);
    expect(authority.authorize(id, ANA, "yes", "another")).toEqual({ ok: false, refused: "not-waiting" });
    expect(authority.authorize(id, ANA, "yes", ask!.id)).toEqual({ ok: true });
    expect(authority.asks(id, ANA)).toEqual([]);
  });

  it("takes who may still act: not one who lost the bot meanwhile", () => {
    const { authority, open, waits, gone } = world(), { id } = open();
    waits(id); gone.add(ANA);
    expect(authority.authorize(id, ANA, "yes")).toEqual({ ok: false, refused: "not-yours" });
  });

  it("and the no are told to the bot in the turn that follows, once", () => {
    const { authority, open, waits } = world(), { id } = open();
    waits(id); authority.authorize(id, ANA, "no");
    expect(authority.answers(id)).toEqual([{ tool: "send_mail", target: "to: x", state: "refused" }]);
    authority.heard([id]);
    expect(authority.answers(id)).toEqual([]);
  });
});

it("says that it asks because what was read before a restart cannot be told, and only then", () => {
  const { authority, open, turn, run, lost, shown, where } = world(), note = { ...turn, ...call("write", "memory_log", "agents"), args: {} } as ActionAsk;
  const demand = open({}, "r-1");
  run(demand.id);
  const asks = (action: ActionAsk) => { const work = authority.source(turn)!; if (work.opensCard(action)) work.held(work.ids, ANA, action.tool); return shown.splice(0); };
  expect(asks(note)).toEqual([]);
  where.outside = true;
  expect(asks(note), "it read something, and is known to have").toEqual([["memory_log", false]]);
  lost.add("t");
  expect(asks(note)).toEqual([["memory_log", true]]);
  where.fullAccess = false;
  expect(asks({ ...note, ...call("send-pay", "GMAIL_SEND_EMAIL", "composio") }), "the level asks for it anyway").toEqual([["GMAIL_SEND_EMAIL", false]]);
});

import { describe, expect, it, vi } from "vitest";

import type { StudioNode, StudioView } from "../../shared/studio.ts";
import { candidates, lookFor, sharedView, summary } from "./bot-look.ts";
import { createThreadReaders, type ThreadReadersDeps } from "./thread-readers.ts";

const make = (more: Partial<ThreadReadersDeps> = {}) => createThreadReaders({
  people: () => ["ana", "rui", "lia"], reads: (person) => person === "ana", botsOf: () => ["desk"], operators: () => [], seesBot: () => false, ...more,
});

describe("who reads a conversation", () => {
  it("is the person alone with their own bot", () => {
    expect(make()("t")).toEqual(["ana"]);
  });

  it("is everyone who sees the room", () => {
    expect(make({ reads: (person) => person !== "lia", botsOf: () => ["desk", "till"] })("t")).toEqual(["ana", "rui"]);
  });

  it("counts who operates one of its bots, now", () => {
    const operators = (bot: string) => (bot === "till" ? [{ key: "person:lia" as const, active: true }, { key: "person:rui" as const, active: false }] : []);
    expect(make({ botsOf: () => ["desk", "till"], operators })("t")).toEqual(["ana", "lia"]);
  });

  it("counts whoever sees a bot that operates it, since it may repeat there what it read", () => {
    const operators = () => [{ key: "bot:watch" as const, active: true }];
    expect(make({ operators, seesBot: (person, bot) => person === "rui" && bot === "watch" })("t")).toEqual(["ana", "rui"]);
  });

  it("is not known when any of it can not be read, when no bot has it, or when it is nobody", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = () => { throw new Error("disk"); };
    for (const part of ["people", "reads", "botsOf", "operators"] as const) expect(make({ [part]: broken })("t"), part).toBeNull();
    expect(make({ operators: () => [{ key: "person:gone", active: true }] })("t")).toBeNull();
    expect(make({ botsOf: () => [] })("t")).toBeNull();
    expect(make({ reads: () => false })("t")).toBeNull();
  });
});

it("a group that a reader of the operating bot does not see is not named in what the tool answers", () => {
  const seen = (...groups: [string, string][]): StudioView => {
    const node = (id: string, kind: string, name: string): StudioNode => ({ id, kind, name, can: [] });
    return {
      version: "v", root: "company", items: [], links: [], unavailable: [], nodes: [node("company", "company", "Office"), node("bot:desk", "bot", "Desk"), ...groups.map(([id, name]) => node(id, "unit", name))],
      places: [...groups.map(([id]) => ({ node: id, parent: "company" })), { node: "bot:desk", parent: groups.at(-1)![0] }],
    };
  };
  const sales: [string, string] = ["unit:sales", "Sales"], payroll: [string, string] = ["unit:pay", "Payroll"];
  const views: Record<string, StudioView> = { ana: seen(sales, payroll), rui: seen(sales) };
  const answer = (readersOf: ReturnType<typeof make>) => {
    const shared = sharedView(["ana", ...readersOf("t")!.filter((person) => person !== "ana")].map((person) => views[person]!));
    return JSON.stringify([summary(shared), lookFor(shared, "desk, payroll"), candidates(shared, "payroll")]);
  };
  expect(answer(make())).toContain("Payroll");
  const watched = make({ operators: () => [{ key: "bot:watch", active: true }], seesBot: (person, bot) => person === "rui" && bot === "watch" });
  expect(answer(watched)).not.toMatch(/Payroll|unit:pay/);
  expect(answer(watched)).toContain("Desk");
});

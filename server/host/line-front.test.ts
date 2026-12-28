import { expect, it } from "vitest";

import type { OperatorKey } from "../../shared/bot-operators.ts";
import { memberAudience, roomAudience, type Audience } from "../audience.ts";
import type { LineOrigin } from "../work-lines/lines.ts";
import { testLines } from "../work-lines/testing/test-lines.ts";
import { createLineFront } from "./line-front.ts";
import { messengerSendId } from "../messenger-lines.ts";
import { createLinePlaces } from "./line-places.ts";

type Task = { threadId: string; createdAt: number; openedBy?: { botId: string; name: string; at: number; kind: "link" | "work" } };

function world() {
  const noFiles = new Set<string>(), busy = new Set<string>(), acts: string[] = [], lines = testLines(), registry = lines.registry()!, operators = new Set<string>(), waiting = new Set<string>(), marks: string[] = [], asked: string[] = [];
  const tasks: Task[] = ["t-main", "t-side", "t-link", "t-work", "t-api", "t-item"].map((threadId) => ({ threadId, createdAt: 1 }));
  tasks[2]!.openedBy = { botId: "helper", name: "Helper", at: 1, kind: "link" };
  tasks[3]!.openedBy = { botId: "peer", name: "Peer", at: 1, kind: "work" };
  const bot = { id: "b", name: "Bee", threadId: "t-main", tasks }, room = { id: "hall", name: "Hall", threadId: "t-hall", memberIds: ["b"] };
  const audiences: Record<string, Audience> = { "t-hall": roomAudience("hall") };
  const audienceOf = (threadId: string) => audiences[threadId] ?? memberAudience("p_ana");
  const store = {
    groups: [room], bot: (id: string) => (id === "b" ? bot : null), botByThread: (threadId: string) => (tasks.some((task) => task.threadId === threadId) ? bot : null),
    group: (id: string) => (id === "hall" ? room : null), groupByThread: (threadId: string) => (threadId === "t-hall" ? room : null), setTaskAskedAt: (_bot: string, threadId: string, at: number) => { asked.push(`${threadId} ${at}`); },
  };
  let on = true, askers: string[] = ["p_ana"];
  const places = createLinePlaces({ lines, store: store as never, audienceOf, isPerson: () => true });
  registry.startSession({ bot: "b", origin: "item" as LineOrigin, source: "", ref: null }, "t-item");
  registry.stateFacts("t-item", { status: "working", blocked: null });
  const front = createLineFront({ usage: () => [],
    on: () => on, lines, places, store: store as never,
    operators: { isOperator: (_bot: string, who: OperatorKey) => operators.has(who), recordUse: () => {} },
    people: { byKey: () => ({ state: "active" }) } as never, audienceOf, visibleFor: () => ({ seesAudience: () => true, level: () => "chat" }) as never, sees: () => true,
    pages: { messagePage: () => null, messagePageBefore: () => null } as never, personName: () => "Ana",
    actions: { held: { holds: { held: () => null, paused: () => false, takenBy: () => null } }, store, answers: () => false, threadBusy: (_bot: string, threadId: string) => busy.has(threadId), stopThread: async (_bot: string, threadId: string, by?: { id?: string }) => { acts.push(`stop ${threadId} ${by?.id}`); }, endSession: (threadId: string, person: string | null) => { acts.push(`end ${threadId} ${person}`); }, drain: () => {} } as never,
    messengers: { routes: [PLAIN], cameBy: (sendId) => (sendId === messengerSendId("known") ? "pager" : null), files: (_bot, threadId) => !noFiles.has(threadId), outOf: () => null, isOut: () => false, barred: () => null },
    askersOf: () => askers, outside: (threadId) => threadId === "t-api", waits: (_bot, threadId) => waiting.has(threadId), mainOf: () => "t-main",
    readAcross: (threadId) => { marks.push(threadId); }, inherit: (from, to) => { marks.push(`${from} > ${to}`); },
  });
  const said = (threadId: string) => front.parts("b", threadId, "g").find(({ id }) => id === "lines-now")?.text ?? "";
  const tool = async (threadId: string, body: object) => {
    let status = 0;
    await front.internal({ botId: "b", threadId, generation: "g", active: () => true, readBody: async () => body })({ method: "POST", path: "/api/internal/line-act", url: new URL("http://x/api/internal/line-act"), res: {}, json: (_res: unknown, code: number) => { status = code; } } as never);
    return status;
  };
  return { noFiles, busy, acts, tool, marks, front, said, operators, waiting, tasks, asked, registry, askedBy: (...people: string[]) => { askers = people; }, turn: (yes: boolean) => { on = yes; } };
}
const PLAIN = { channel: "pager", supports: { table: false, card: false, attachment: true } };

it("shows whoever talks with the bot the work of the line, and an operator the other lines, only in a conversation of theirs", () => {
  const { said, operators, waiting, askedBy } = world();
  expect(said("t-main")).toBe("");
  waiting.add("t-side");
  expect(said("t-main")).toMatch(/ person: waits its turn, since/);
  waiting.clear();
  operators.add("person:p_ana");
  expect(said("t-main")).toMatch(/ item: working/);
  for (const thread of ["t-item", "t-work", "t-api", "t-hall"]) expect([thread, said(thread)]).toEqual([thread, ""]);
  askedBy("p_ana", "p_bo");
  expect(said("t-main"), "two people asked for it").toBe("");
  askedBy();
  expect(said("t-main"), "a routine, for nobody").toBe("");
});

it("lets a connected bot that operates it see and use the lines from its link, and no other", () => {
  const { front, said, operators } = world();
  expect([front.connected("t-link"), said("t-link")]).toEqual([false, ""]);
  operators.add("person:p_ana");
  expect([front.connected("t-link"), said("t-link")], "whoever granted the link is not who asks").toEqual([false, ""]);
  operators.add("bot:helper").add("bot:peer");
  expect(front.connected("t-link")).toBe(true);
  expect(said("t-link")).toMatch(/ item: working/);
  expect([front.connected("t-work"), front.connected("t-main")]).toEqual([false, false]);
});

it("knows by which messenger a message came, once it is in the conversation", () => {
  const { front, said, registry } = world(), line = front.lineOf("b", "t-main")!;
  front.personAsked("b", "t-main", { at: 1, sendId: messengerSendId("known"), relayed: true });
  expect(said("t-main"), "words said for them move nothing").toBe("");
  front.personAsked("b", "t-main", { at: 2, sendId: messengerSendId("known") });
  expect([registry.arrivedBy(line), said("t-main")]).toEqual(["pager", expect.stringMatching(/pager, which cannot show tables or cards/)]);
  front.personAsked("b", "t-main", { at: 3, sendId: messengerSendId("forged") });
  expect(registry.arrivedBy(line), "one that names no message of ours").toBe("pager");
  front.personAsked("b", "t-main", { at: 4 });
  expect(said("t-main")).toBe("");
});

it("ends a session once the turn that runs in it stopped", async () => {
  const { front, busy, acts } = world();
  await front.endSession("b", "t-item", null);
  busy.add("t-item");
  await front.endSession("b", "t-item", "p_ana");
  expect(acts).toEqual(["end t-item null", "stop t-item p_ana", "end t-item p_ana"]);
});

it("tells the turn what does not fit where its answer goes, until the person writes on the web again", () => {
  const { front, said, registry, asked } = world(), line = front.lineOf("b", "t-main")!;
  front.routes.arrivedBy(line, "pager");
  expect(said("t-main")).toMatch(/pager, which cannot show tables or cards/);
  expect([said("t-item"), said("t-api")]).toEqual(["", ""]);
  front.personAsked("b", "t-main", { at: 5, sendId: messengerSendId("1") });
  front.personAsked("b", "t-main", { at: 6, relayed: true });
  expect(said("t-main")).not.toBe("");
  front.personAsked("b", "t-main", { at: 7 });
  expect([said("t-main"), registry.arrivedBy(line), asked]).toEqual(["", "web", ["t-main 5", "t-main 6", "t-main 7"]]);
});

it("does nothing with the single line off but note when the person wrote", () => {
  const { front, said, operators, asked, turn } = world();
  operators.add("person:p_ana").add("bot:helper");
  turn(false);
  expect([said("t-main"), said("t-link"), front.connected("t-link"), front.lineOf("b", "t-main")]).toEqual(["", "", false, null]);
  front.personAsked("b", "t-main", { at: 9 });
  expect(asked).toEqual(["t-main 9"]);
});

it("takes what the turn read of outside along with what it tells another line", async () => {
  const { tool, marks, operators, registry } = world(), line = registry.lineOfThread("t-item")!.id;
  expect(await tool("t-main", { action: "guide", line, text: "Go" })).toBe(404);
  expect(marks).toEqual([]);
  operators.add("person:p_ana");
  expect(await tool("t-main", { action: "guide", line, text: "Go" })).toBe(200);
  expect(marks).toEqual(["t-main > t-item"]);
});

it("puts what is open first, tells no session twice, and hands demands to whoever each turn is for", async () => {
  const { front, said, operators, tasks, turn, registry } = world(), asked: unknown[] = [];
  tasks.push({ threadId: "t-event", createdAt: 1, openedBy: { botId: "b", name: "Bee", at: 1, kind: "work" } });
  registry.startSession({ bot: "b", origin: "item", source: "", ref: null }, "t-event");
  operators.add("person:p_ana").add("bot:helper");
  expect(said("t-main")).toMatch(/ item: working/);
  let rows = 1;
  front.withDemands({
    demandBoard: (who) => { asked.push(who); return { text: "\n\nOPEN", rows, threads: new Set(["t-item"]) }; },
    internal: ({ who }) => async ({ json, res }) => { asked.push(who); return json(res, 200, {}); }, crosses: (_who, id) => id === "far", runDemand: () => { throw new Error("not called here"); },
  });
  expect(said("t-main")).toMatch(/^\n\nOPEN/);
  expect(said("t-main"), "its demand stands for it").not.toContain(" item: working");
  expect(asked[0]).toEqual({ person: "p_ana", thread: "t-main", self: "b" });
  asked.length = 0;
  for (const [thread, open] of [["t-event", true], ["t-hall", true], ["t-link", true], ["t-work", false], ["t-api", false]] as const) expect([thread, said(thread).includes("OPEN")]).toEqual([thread, open]);
  expect(asked).toEqual([{ person: "p_ana", thread: "t-event", self: "b" }, { person: "p_ana", thread: "t-hall", self: "b" }, { bot: "helper", thread: "t-link", self: "b" }]);

  const call = (threadId: string) => front.internal({ botId: "b", threadId, generation: "g", active: () => true, readBody: async () => ({}) })({ method: "POST", path: "/api/internal/demands", url: new URL("http://x/api/internal/demands"), res: {}, json: () => {} } as never);
  asked.length = 0;
  await call("t-api");
  await call("t-main");
  expect(asked, "a stranger's call into a person's conversation is not of their line").toEqual([null, { person: "p_ana", thread: "t-main", self: "b" }]);

  const elsewhere = (body: Record<string, unknown>) => front.demandElsewhere({ botId: "b", threadId: "t-main", generation: "g" }, body);
  expect([{ action: "update", id: " far " }, { action: "link", to: "far" }].map(elsewhere)).toEqual([true, true]);
  expect([{ action: "read", id: "far" }, { action: "update" }, { action: "assign", id: "near", to: "far" }].map(elsewhere)).toEqual([false, false, false]);

  rows = 30;
  expect(said("t-main").match(/^- /gm)).toBeNull();
  const ids = front.parts("b", "t-main", "g").map(({ id }) => id);
  expect(ids).toEqual(["keeps-open", "lines-now"]);
  turn(false);
  expect(front.parts("b", "t-main", "g")).toEqual([]);
  expect(front.demandElsewhere({ botId: "b", threadId: "t-main", generation: "g" }, { action: "update", id: "far" })).toBe(false);
});

it("says beforehand that files do not go where its answer does, when the link does not let them", () => {
  const { front, said, noFiles } = world();
  noFiles.add("t-main");
  expect(said("t-main"), "the web takes them").not.toContain("attachments");
  front.personAsked("b", "t-main", { at: 1, sendId: messengerSendId("known") });
  expect(said("t-main")).toContain("which cannot show tables or cards or attachments");
  noFiles.clear();
  expect(said("t-main")).toContain("which cannot show tables or cards.");
});

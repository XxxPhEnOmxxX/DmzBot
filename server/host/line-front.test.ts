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
    messengers: { routes: [PLAIN], cameBy: (sendId) => (sendId === messengerSendId("known") ? "pager" : null), files: (_bot, threadId) => !noFiles.has(threadId) },
    askersOf: () => askers, outside: (threadId) => threadId === "t-api", waits: (_bot, threadId) => waiting.has(threadId), mainOf: () => "t-main",
    readAcross: (threadId) => { marks.push(threadId); }, inherit: (from, to) => { marks.push(`${from} > ${to}`); },
  });
  const said = (threadId: string) => front.part("b", threadId, "g").text;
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

it("says beforehand that files do not go where its answer does, when the link does not let them", () => {
  const { front, said, noFiles } = world();
  noFiles.add("t-main");
  expect(said("t-main"), "the web takes them").not.toContain("attachments");
  front.personAsked("b", "t-main", { at: 1, sendId: messengerSendId("known") });
  expect(said("t-main")).toContain("which cannot show tables or cards or attachments");
  noFiles.clear();
  expect(said("t-main")).toContain("which cannot show tables or cards.");
});

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";

import type { WorkSubject } from "../../shared/mandate.ts";
import { OUTSIDE, type WorkOrigin } from "../peer-provenance.ts";
import { personKeyOf } from "../person-key.ts";
import { createActingPeople, HandedPeople } from "./acting-person.ts";
import { createStartOrigin } from "./messenger-start-origin.ts";
import { createTurnActors } from "./turn-actor.ts";

const ANA = personKeyOf("ana");
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

type Request = NonNullable<ReturnType<Parameters<typeof createActingPeople>[0]["direct"]>>;
const KINDS: Record<string, WorkSubject["kind"]> = { r1: "routine", w1: "webhook", a1: "app", c1: "channel" };
/** What the server keeps of a hand-off and reads again, put together as in index.ts. The coordinator's node outlives a
 * restart; the turns and the requests do not. */
function server(dir: string, nodes: Record<string, WorkOrigin>) {
  const requests = new Map<string, Request>(), lines = [{ id: "m", role: "user", at: 1, sender: { id: ANA } }];
  const turns = createTurnActors({
    lines: () => lines, root: (work) => (work in nodes ? { id: "first", threadId: "first" } : undefined), runAuthor: () => ANA, runItem: (run) => run.replace("run-", ""), routineAuthor: () => ANA,
    handedFor: (work) => people.askerOfWork(work), handedByMessenger: (work) => people.handedByMessenger(work),
    routineOfWork: (work) => { const origin = nodes[work]; return origin?.kind === "outside" ? origin.routine : undefined; },
  });
  const people = createActingPeople({
    store: { groupByThread: () => undefined, messagesFor: () => lines as never }, direct: (thread) => requests.get(thread), roomRun: () => undefined, handed: new HandedPeople(join(dir, "handed-people.json")),
    asker: (thread, generation) => (turns.byAutomation(thread, generation) ? null : turns.turnActorOf(thread, generation)), throughMessenger: turns.throughMessenger,
  });
  const origin = createStartOrigin({ turns, kindOf: (id) => KINDS[id], demandOf: () => undefined, linked: () => false, inGroup: () => false });
  return {
    turns,
    began(more: object) {
      const request = { generation: "first", generations: new Set(["first"]), ...more } as unknown as Request;
      requests.set("first", request);
      turns.directTurn("first", "first", request as never, {});
    },
    handsOn: (thread: string, generation: string, work: string) => people.handOn({ threadId: thread, generation }, { id: work, rootId: "first" }),
    works: (work: string) => { turns.directTurn(work, work, undefined, { workId: work }); return origin({ botId: "b", threadId: work, generation: work }); },
  };
}

it.each([
  // CURRENT BEHAVIOUR: these three come back as nobody's, and lose what their author authorised (handed-work-restart.e2e.test.ts).
  ["a webhook", { automation: "webhook", automationRunId: "run-w1" }, OUTSIDE, { way: "automation", person: ANA, automation: "w1" }, null],
  ["an app event", { automation: "app", automationRunId: "run-a1" }, OUTSIDE, { way: "automation", person: ANA, automation: "a1" }, null],
  ["an event channel", { automation: "channel", automationRunId: "run-c1" }, OUTSIDE, { way: "automation", person: ANA, automation: "c1" }, null],
  ["a routine", { automation: "schedule", automationRunId: "run-r1" }, { kind: "outside", routine: "r1" } as WorkOrigin, { way: "automation", person: ANA, automation: "r1" }, { way: "automation", person: ANA, automation: "r1" }],
  ["a person", { messageId: "m" }, { kind: "user", request: "x" } as WorkOrigin, { way: "order", person: ANA }, { way: "order", person: ANA }],
])("work handed on by %s never comes back from a restart as its author's own request", (_name, request, kept, before, after) => {
  const dir = mkdtempSync(join(tmpdir(), "dmz-handed-"));
  dirs.push(dir);
  const nodes = { child: kept, grandchild: kept }, first = server(dir, nodes);
  first.began(request);
  first.handsOn("first", "first", "child");
  expect(first.works("child")).toEqual(before);
  first.handsOn("child", "child", "grandchild");
  const again = server(dir, nodes);
  expect([again.works("child"), again.works("grandchild")]).toEqual([after, after]);
  // Nor once it is handed on again by a turn that began after it.
  const later = { ...nodes, later: kept };
  const third = server(dir, later);
  third.works("child");
  third.handsOn("child", "child", "later");
  expect(server(dir, later).works("later")).toEqual(after);
});

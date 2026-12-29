import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createCoordinator, type Coordinator, type CoordinatorHost, type HandoffView, type HostTurnResult } from "../coordinator.ts";
import { OUTSIDE_EVENT } from "../peer-provenance.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { HandedPeople } from "./acting-person.ts";
import { createRefusedWork } from "./refused-work.ts";

const ends: (() => void)[] = [];
afterEach(() => { for (const end of ends.splice(0)) end(); });

/** A webhook's turn hands work to `peer`, whose turns play `play`, on the real coordinator. */
function handing(play: (turn: number, refuse: (what: string, at?: { threadId: string; botId: string }) => void, coordinator: Coordinator, node: HandoffView) => HostTurnResult, { attended = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "refused-work-")), turns = new Map<string, number>();
  let coordinator: Coordinator;
  const refused = createRefusedWork({ runningIn: (threadId) => coordinator.runningIn(threadId), attended: () => attended, kept: new HandedPeople(join(dir, "handed-people.json")) });
  const refuse = (what: string, at = { threadId: "peer-work", botId: "peer" }) => refused.note({ ...at, generation: "g" }, what);
  const host: CoordinatorHost = {
    validate: () => undefined, busy: () => false, changed: () => undefined, park: () => undefined, names: (node) => ({ requester: "Chief", assignee: node.botId }),
    levelOf: () => ({ level: "ask" as const }), leadOf: () => false,
    report: vi.fn((child: HandoffView) => refused.ended(child.id)),
    run: refused.around(async (node: HandoffView) => {
      const turn = (turns.get(node.id) ?? 0) + 1;
      turns.set(node.id, turn);
      return node.botId === "peer" ? play(turn, refuse, coordinator, node) : { ok: true, text: `${node.botId} done` };
    }),
  };
  coordinator = createCoordinator({ dataDir: dir, host, log: () => {} });
  ends.push(() => { coordinator.close(); removeTempDir(dir); });
  const chief = { botId: "chief", threadId: "chief-chat" };
  coordinator.beginTurn({ id: "gen-1", address: chief, brief: "Do it", level: "ask", origin: OUTSIDE_EVENT });
  let parts = 0;
  const hand = () => {
    const { node, duplicate } = coordinator.enqueue(chief, "gen-1", undefined, { botId: "peer", threadId: "peer-work" }, `Do part ${++parts}`);
    expect(duplicate).toBe(false);
    return node.id;
  };
  const id = hand();
  return { coordinator, hand, ended: async (one = id) => { await vi.waitFor(() => { coordinator.tick(); expect(["completed", "failed", "cancelled"]).toContain(coordinator.node(one)?.status); }); return coordinator.node(one)!; } };
}

describe("handed-on work that was refused something for lack of authorisation", () => {
  it("comes back as failed, with what was refused and what it answered", async () => {
    const { ended } = handing((_turn, refuse) => { refuse("connectors.manage"); refuse("connectors.manage"); refuse("send_mail"); return { ok: true, text: "All set." }; });
    const { status, result } = await ended();
    expect(status).toBe("failed");
    expect(result).toBe("Not all of it was done: connectors.manage and send_mail were refused, because this work is not authorised for them. What it answered: All set.");
  });

  it("comes back as done when nothing was refused, or only in another conversation", async () => {
    const { ended } = handing((_turn, refuse) => { refuse("send_mail", { threadId: "elsewhere", botId: "peer" }); refuse("send_mail", { threadId: "peer-work", botId: "another" }); return { ok: true, text: "All set." }; });
    expect(await ended()).toMatchObject({ status: "completed", result: "All set." });
  });

  it("keeps what an earlier of its turns was refused, and first waits for what it handed on itself", async () => {
    const { coordinator, ended } = handing((turn, refuse, all, node) => {
      if (turn > 1) return { ok: true, text: "Now it is." };
      refuse("send_mail");
      all.enqueue({ botId: "peer", threadId: "peer-work" }, node.id, node.id, { botId: "third", threadId: "third-work" }, "Your part");
      return { ok: true, text: "Waiting." };
    });
    expect(await ended()).toMatchObject({ status: "failed", result: expect.stringContaining("What it answered: Now it is.") });
    expect(coordinator.children(coordinator.children("gen-1")[0]!.id)).toMatchObject([{ botId: "third", status: "completed" }]);
  });

  it("says nothing of it in the next work of the same bot", async () => {
    let first = true;
    const { hand, ended } = handing((_turn, refuse) => { if (first) refuse("send_mail"); first = false; return { ok: true, text: "All set." }; });
    expect((await ended()).status).toBe("failed");
    expect((await ended(hand())).status).toBe("completed");
  });

  it("is told apart by whoever is there: with a person in it, they see the refusal and may act on it", async () => {
    const { ended } = handing((_turn, refuse) => { refuse("send_mail"); return { ok: true, text: "All set." }; }, { attended: true });
    expect((await ended()).status).toBe("completed");
  });

  it("still parks on a question it ends with", async () => {
    const { coordinator } = handing((_turn, refuse) => { refuse("send_mail"); return { ok: true, text: "", question: "Which one?" }; });
    await vi.waitFor(() => { coordinator.tick(); expect(coordinator.children("gen-1")[0]).toMatchObject({ question: "Which one?" }); });
    expect(coordinator.children("gen-1")[0]!.status).not.toBe("failed");
  });

  it("does not stop the request, however many of its hand-offs come back so", async () => {
    const { coordinator, hand, ended } = handing((_turn, refuse) => { refuse("send_mail"); return { ok: true, text: "All set." }; });
    await ended();
    for (let more = 0; more < 6; more += 1) expect((await ended(hand())).status).toBe("failed");
    expect(["failed", "cancelled"]).not.toContain(coordinator.node("gen-1")!.status);
  });
});

describe("what is kept of a refusal", () => {
  const node = (id: string, parentId?: string) => ({ id, botId: "peer", threadId: "t", ...(parentId ? { parentId } : {}) }) as HandoffView;
  const turn = { botId: "peer", threadId: "t", generation: "g" };
  const file = () => { const dir = mkdtempSync(join(tmpdir(), "refused-work-")); ends.push(() => { removeTempDir(dir); }); return join(dir, "handed-people.json"); };
  const ran = (refused: ReturnType<typeof createRefusedWork>, one: HandoffView) =>
    refused.around(async () => ({ ok: true, text: "" }))(one, false, new AbortController().signal, {} as never);

  it("is of work handed on, and never of the request it came from", async () => {
    const root = node("root"), refused = createRefusedWork({ runningIn: () => [root], attended: () => false, kept: new HandedPeople(file()) });
    refused.note(turn, "send_mail");
    expect([refused.of(turn), await ran(refused, root)]).toEqual([undefined, { ok: true, text: "" }]);
  });

  it("is still there after a restart, for work that does not ask again", async () => {
    const at = file(), work = node("w1", "root"), before = createRefusedWork({ runningIn: () => [work], attended: () => false, kept: new HandedPeople(at) });
    for (const what of ["send_mail", "connectors.manage", "send_mail"]) before.note(turn, what);
    const after = createRefusedWork({ runningIn: () => [work], attended: () => false, kept: new HandedPeople(at) });
    expect(await ran(after, work)).toMatchObject({ denied: ["send_mail", "connectors.manage"] });
  });

  it("is only so much, however often it asks", () => {
    const kept = new HandedPeople(file());
    for (let n = 0; n < 50; n += 1) kept.refuse("w1", `${"x".repeat(500)}${n}`);
    for (let n = 0; n < 50; n += 1) kept.refuse("w2", `tool-${n}`);
    expect([kept.refusals("w1"), kept.refusals("w2").length]).toEqual([["x".repeat(200)], 20]);
  });

  it("goes with the work's end", async () => {
    const at = file(), work = node("w1", "root"), refused = createRefusedWork({ runningIn: () => [work], attended: () => false, kept: new HandedPeople(at) });
    refused.note(turn, "send_mail");
    expect(await ran(refused, work)).toMatchObject({ denied: ["send_mail"] });
    refused.ended("w1");
    expect(await ran(refused, work)).toEqual({ ok: true, text: "" });
    expect(new HandedPeople(at).refusals("w1")).toEqual([]);
  });
});

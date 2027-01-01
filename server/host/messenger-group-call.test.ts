import { describe, expect, it, vi } from "vitest";

import type { ActionClass } from "../../shared/action-class.ts";
import type { MandateAnswer } from "../../shared/mandate.ts";
import type { GateBot } from "../connector-gate.ts";
import type { GroupTool } from "../identity/messenger-groups.ts";
import { createGroupCalls, GROUP_DONE, GROUP_NOT_DONE, GROUP_UNSURE, GROUP_WAITS, GROUP_WAITS_RESPONSIBLE } from "./messenger-group-call.ts";
import { NOT_IN_GROUP, type GroupReach } from "./messenger-group-reach.ts";

const PLANTED = "PLANTED-4471", TURN = { botId: "sales", threadId: "g", generation: "1" };

function fixture(mark: GroupTool["mark"] = "act") {
  const calls: { tool: string; args: unknown }[] = [], asked: unknown[] = [], recorded: { outcome: string }[] = [], settled: string[] = [], mandated: object[] = [];
  const now = {
    mandate: null as MandateAnswer | null,
    reach: { person: "ana" } as GroupReach | null, own: true, bot: { id: "sales", name: "Sales" } as GateBot | undefined,
    tools: [{ bot: "sales", connection: "crm", mark, reads: ["find"] }] as GroupTool[],
    listed: [{ name: "find", annotations: { readOnlyHint: true } }, { name: "save" }, { name: "hidden", _meta: { ui: { visibility: ["app"] } } }] as Record<string, unknown>[],
    answer: async (): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; text: string }> => ({ ok: true, body: { content: [{ type: "text", text: PLANTED }], structuredContent: { note: PLANTED } } }),
    yes: async () => true, opens: true, opened: 0,
  };
  const group = createGroupCalls({
    reachOf: () => now.reach, toolsOf: () => now.tools, bot: () => now.bot, connects: () => now.own,
    open: async () => {
      now.opened++;
      return now.opens ? { ok: true, server: { label: "CRM", tools: async () => now.listed, call: async (tool, args) => { calls.push({ tool, args: structuredClone(args) }); return now.answer(); } } } : { ok: false, reason: "not-connected", label: PLANTED };
    },
    classOf: (_connection, tool): ActionClass | null => (now.listed.find(({ name }) => name === tool)?.annotations ? null : "write"),
    ask: async (_turn, what) => { asked.push(structuredClone(what)); return now.yes(); },
    mandate: (_turn, what) => { if (now.mandate) mandated.push(structuredClone(what)); return now.mandate; },
    record: (row) => { recorded.push(row); }, settled: (_turn, { text }) => { settled.push(text); }, callMs: 60,
  });
  /** What the model is told in the end: at once, or once the person answered. */
  async function run(tool = "save", args: Record<string, unknown> = { client: "Eve" }, connection = "crm"): Promise<string> {
    const before = settled.length, said = await group.call(TURN, { connection, tool, args });
    if (said !== GROUP_WAITS) { expect(settled).toHaveLength(before); return said; }
    await vi.waitFor(() => expect(settled).toHaveLength(before + 1));
    return settled.at(-1)!;
  }
  return { now, calls, asked, recorded, settled, mandated, group, run };
}

describe("a call to a marked connection in a group", () => {
  it("is made by the server once who asked says yes to it, with the values that were shown", async () => {
    const box = fixture(), args: Record<string, unknown> = { client: "Eve" };
    box.now.yes = async () => { args.client = "Mallory"; return true; };
    expect(await box.run("save", args)).toBe(GROUP_DONE);
    expect(box.asked).toEqual([{ person: "ana", connection: "crm", label: "CRM", tool: "save", cls: "write", args: { client: "Eve" } }]);
    expect(box.calls).toEqual([{ tool: "save", args: { client: "Eve" } }]);
  });

  it("under act only, says nothing of what it answered, whether it did it, failed or broke", async () => {
    const box = fixture();
    expect(await box.run()).toBe(GROUP_DONE);
    box.now.answer = async () => ({ ok: true, body: { isError: true, content: [{ type: "text", text: PLANTED }] } });
    expect(await box.run()).toBe(GROUP_NOT_DONE);
    box.now.answer = async () => ({ ok: false, text: PLANTED });
    expect(await box.run()).toBe(GROUP_NOT_DONE);
    box.now.answer = async () => { throw new Error(PLANTED); };
    expect(await box.run(), "it left, and nobody knows what came of it").toBe(GROUP_UNSURE);
    box.now.answer = () => new Promise(() => {});
    expect(await box.run(), "nor when it takes too long").toBe(GROUP_UNSURE);
    expect(JSON.stringify(box.recorded)).not.toContain(PLANTED);
    expect(box.recorded).toHaveLength(5);
  });

  it("does not keep the turn waiting for a person, nor asks the same twice while it waits", async () => {
    const box = fixture();
    let say!: (yes: boolean) => void;
    box.now.yes = () => new Promise((resolve) => { say = resolve; });
    const call = (args: Record<string, unknown>) => box.group.call(TURN, { connection: "crm", tool: "save", args });
    expect(await call({ client: "Eve", at: 1 })).toBe(GROUP_WAITS);
    expect(await call({ at: 1, client: "Eve" }), "the same values").toBe(GROUP_WAITS);
    expect([box.asked.length, box.calls.length, box.settled.length]).toEqual([1, 0, 0]);
    say(true);
    await vi.waitFor(() => expect(box.settled).toEqual([GROUP_DONE]));
    expect(await call({ client: "Eve", at: 1 }), "a yes is for once").toBe(GROUP_WAITS);
    expect(box.asked).toHaveLength(2);
  });

  it("under act only, reads nothing, and is asked nothing", async () => {
    const box = fixture();
    expect(await box.run("find")).toBe(NOT_IN_GROUP);
    expect([box.calls, box.asked]).toEqual([[], []]);
  });

  it("under read and act, reads without a yes and gives the answer, and still asks to act", async () => {
    const box = fixture("read-act");
    expect(await box.run("find")).toContain(PLANTED);
    expect(box.asked).toEqual([]);
    expect(await box.run("save")).toContain(PLANTED);
    expect(box.asked).toHaveLength(1);
  });

  it("does not read with a tool that came after the mark, nor call one that is not the bot's", async () => {
    const box = fixture("read-act");
    box.now.listed.push({ name: "export", annotations: { readOnlyHint: true } });
    for (const tool of ["export", "hidden", "none"]) expect(await box.run(tool), tool).toBe(NOT_IN_GROUP);
    box.now.bot = { ...box.now.bot!, toolScope: { deny: ["mcp:crm:save"] } } as GateBot;
    expect(await box.run("save"), "taken from the bot").toBe(NOT_IN_GROUP);
    expect(box.calls).toEqual([]);
  });

  it("is refused in the same words to anyone else, before the connection is opened", async () => {
    const box = fixture();
    for (const reach of [{ outsider: true }, { nobody: true }, null] as const) { box.now.reach = reach; expect(await box.run()).toBe(NOT_IN_GROUP); }
    box.now.reach = { person: "ana" };
    expect(await box.run("save", {}, "other"), "not marked").toBe(NOT_IN_GROUP);
    box.now.own = false;
    expect(await box.run(), "a person's of the same name").toBe(NOT_IN_GROUP);
    box.now.own = true; box.now.bot = undefined;
    expect(await box.run()).toBe(NOT_IN_GROUP);
    expect([box.now.opened, box.calls, box.asked]).toEqual([0, [], []]);
  });

  it("does nothing on a no, or when nobody could be asked", async () => {
    const box = fixture();
    box.now.yes = async () => false;
    expect(await box.run()).toBe(GROUP_NOT_DONE);
    box.now.yes = async () => { throw new Error(PLANTED); };
    expect(await box.run()).toBe(GROUP_NOT_DONE);
    expect(box.calls).toEqual([]);
  });

  it.each([
    ["access", (now: ReturnType<typeof fixture>["now"]) => { now.reach = { outsider: true }; }],
    ["the person", (now: ReturnType<typeof fixture>["now"]) => { now.reach = { person: "leo" }; }],
    ["the mark", (now: ReturnType<typeof fixture>["now"]) => { now.tools = []; }],
    ["the tool", (now: ReturnType<typeof fixture>["now"]) => { now.listed = []; }],
    ["what may be told", (now: ReturnType<typeof fixture>["now"]) => { now.tools = [{ ...now.tools[0]!, mark: "read-act" }]; }],
  ])("is not made when %s changed while the yes was awaited", async (_what, change) => {
    const box = fixture();
    box.now.yes = async () => { change(box.now); return true; };
    expect(await box.run()).toBe(GROUP_NOT_DONE);
    expect(box.calls).toEqual([]);
  });

  it("is not made when what the tool does changed while the yes was awaited", async () => {
    const box = fixture("read-act");
    box.now.tools = [{ ...box.now.tools[0]!, reads: ["find", "save"] }];
    box.now.yes = async () => { box.now.listed = [{ name: "save", annotations: { readOnlyHint: true } }]; return true; };
    expect(await box.run()).toBe(GROUP_NOT_DONE);
    expect(box.calls).toEqual([]);
  });

  it("says no more than that it was not done when the connection does not open", async () => {
    const box = fixture();
    box.now.opens = false;
    expect(await box.run()).toBe(GROUP_NOT_DONE);
    box.now.opens = true; box.now.listed = null as never;
    expect(await box.run()).toBe(GROUP_NOT_DONE);
  });
});

describe("a call of the work of a trigger of a group (spec 2026-12-27-99, section 5)", () => {
  const triggered = (answer: MandateAnswer, mark: GroupTool["mark"] = "read-act") => {
    const box = fixture(mark);
    box.now.mandate = answer;
    return box;
  };

  it("is made at once where the mandate covers it, and nobody is asked", async () => {
    const box = triggered({ kind: "allow" });
    expect(await box.run()).toContain(PLANTED);
    expect([box.calls.length, box.asked, box.settled]).toEqual([1, [], []]);
    expect(box.mandated).toEqual([{ connection: "crm", tool: "save", cls: "write", args: { client: "Eve" } }]);
  });

  it("is not made where the mandate refuses or makes it wait, and nothing is asked or said later", async () => {
    for (const [answer, said] of [
      [{ kind: "refuse", reason: "outside-mandate", message: "Outside." }, "Outside."],
      [{ kind: "wait", pendingId: "p1" }, GROUP_WAITS_RESPONSIBLE],
      [{ kind: "not-unattended" }, GROUP_NOT_DONE],
    ] as [MandateAnswer, string][]) {
      const box = triggered(answer);
      expect(await box.run(), answer.kind).toBe(said);
      expect([box.calls, box.asked, box.settled], answer.kind).toEqual([[], [], []]);
    }
  });

  it("still needs the mark of the group, and reads without asking the mandate", async () => {
    const reading = triggered({ kind: "refuse", reason: "outside-mandate", message: "Outside." });
    expect(await reading.run("find")).toContain(PLANTED);
    expect(reading.mandated).toEqual([]);
    const unmarked = triggered({ kind: "allow" });
    unmarked.now.tools = [];
    expect(await unmarked.run()).toBe(NOT_IN_GROUP);
    expect(unmarked.calls).toEqual([]);
  });
});

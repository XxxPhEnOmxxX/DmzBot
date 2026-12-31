import { describe, expect, it } from "vitest";

import { parseTriggerRequest } from "../trigger-tools.ts";
import { createMandateChoice } from "./mandate-choice.ts";

const MARTA = "p_marta";
const turn = { botId: "bot", threadId: "thread", generation: "g1", actor: MARTA };
const operate = { classes: ["send-pay", "write"], native: "refused", outside: "refuse" };

function fixture(answer: "applied" | "asks" | Error = "asks") {
  const asked: unknown[][] = [];
  const given = new Map<string, object>();
  const choice = createMandateChoice({
    tool: { request: (...args: unknown[]) => { asked.push(args); if (answer instanceof Error) throw answer; return { is: answer }; } },
    item: (id) => (id === "mine" || id === "theirs" ? { createdBy: id === "mine" ? MARTA : "p_ana", botId: "bot" } : undefined),
    get: (id) => given.get(id) as never,
    unattended: () => false,
  });
  const sent: Array<[number, Record<string, unknown>]> = [];
  const json = (_res: unknown, status: number, body: unknown) => void sent.push([status, body as Record<string, unknown>]);
  const say = (request: { mandate?: unknown; action?: string; id?: string }, status: number, body: object) => {
    const parsed = { kind: "webhook" as const, operation: { action: request.action ?? "create", webhookId: request.id }, mandate: request.mandate };
    choice.wrap(json, parsed, turn)({}, status, body);
    return sent.at(-1)![1];
  };
  return { choice, asked, given, say };
}

describe("the mandate a bot's automation call asks for", () => {
  it("is read on create and update, and on no other action", () => {
    const create = { fromBotId: "bot", fromThreadId: "thread", action: "create", kind: "webhook", webhook: {}, mandate: operate };
    expect(parseTriggerRequest(create, () => "webhook")).toMatchObject({ ok: true, mandate: operate });
    expect(parseTriggerRequest({ fromBotId: "bot", fromThreadId: "thread", action: "update", triggerId: "mine", changes: {}, mandate: operate }, () => "schedule")).toMatchObject({ ok: true, mandate: operate });
    expect(parseTriggerRequest({ fromBotId: "bot", fromThreadId: "thread", action: "pause", triggerId: "mine", mandate: operate }, () => "schedule")).toMatchObject({ ok: false });
  });

  it("goes to the confirmation of the saved automation, and says it is not given yet", () => {
    const made = fixture("asks");
    const body = made.say({ mandate: operate }, 201, { state: "applied", resultId: "mine" });
    expect(made.asked).toEqual([[{ ...turn, unattended: false }, "mine", operate]]);
    expect(body.mandateNote).toMatch(/card.*not.*yet/i);
    expect(fixture("applied").say({ mandate: operate }, 201, { result: { state: "applied", resultId: "mine" } }).mandateNote).toMatch(/now/i);
  });

  it("keeps what only the screen sets, which a conversation cannot write", () => {
    const made = fixture();
    const hidden = { publicPages: [{ bot: "bot", source: "site", days: 7 }], mayAsk: [{ kind: "bot", id: "other" }], overrides: [{ tool: "send", cls: "read" }], writeOutside: { to: "patients", reason: "they asked", source: { kind: "event", field: "phone" }, perDay: 15 } };
    made.given.set("mine", { classes: [], native: "refused", outside: "refuse", ...hidden });
    made.say({ mandate: operate }, 201, { state: "applied", resultId: "mine" });
    expect(made.asked[0]![2]).toEqual({ ...operate, ...hidden });
  });

  it("takes whom it may ask, keeping the names it has when the call says none", () => {
    const made = fixture();
    const mayAsk = [{ kind: "bot", id: "stock" }];
    made.say({ mandate: { ...operate, mayAsk } }, 201, { state: "applied", resultId: "mine" });
    expect(made.asked[0]![2]).toEqual({ ...operate, mayAsk });
    made.given.set("mine", { classes: [], native: "refused", outside: "refuse", mayAsk: [{ kind: "bot", id: "other" }] });
    made.say({ mandate: { ...operate, mayAsk: [] } }, 201, { state: "applied", resultId: "mine" });
    expect(made.asked[1]![2]).toEqual(operate);
  });

  it("reads the public pages asked for, of the automation's bot unless another is named", () => {
    const made = fixture();
    made.say({ mandate: { ...operate, public_pages: [{ source: "status/" }, { source: "site", days: 7 }] } }, 201, { state: "applied", resultId: "mine" });
    expect(made.asked[0]![2]).toEqual({ ...operate, publicPages: [{ bot: "bot", source: "status/", days: null }, { bot: "bot", source: "site", days: 7 }] });
  });

  it("removes every public page only when told an empty list", () => {
    const made = fixture();
    made.given.set("mine", { classes: [], native: "refused", outside: "refuse", publicPages: [{ bot: "bot", source: "site", days: 7 }] });
    made.say({ mandate: { ...operate, public_pages: [] } }, 201, { state: "applied", resultId: "mine" });
    expect(made.asked[0]![2]).toEqual(operate);
  });

  it("reads them back as they are written", () => {
    const made = fixture();
    made.given.set("mine", { classes: [], native: "refused", outside: "refuse", publicPages: [{ bot: "bot", source: "site", days: 7 }] });
    expect(made.choice.listed([{ id: "mine" }], MARTA)[0]).toMatchObject({ mandate: { public_pages: [{ source: "site", days: 7 }] } });
    expect(made.choice.channel(turn).of("mine")).not.toHaveProperty("publicPages");
  });

  it("says how a public page is written when it has no mandate yet", () => {
    expect(fixture().say({}, 201, { state: "applied", resultId: "mine" }).mandateNote).toContain("public_pages");
  });

  it("keeps the change and says why the mandate was refused", () => {
    const made = fixture(Object.assign(new Error("Ask for this in your own private conversation."), { status: 403 }));
    expect(made.say({ mandate: operate }, 201, { state: "applied", resultId: "mine" }).mandateNote).toContain("own private conversation");
  });

  it("waits for a change that is still a card", () => {
    const made = fixture();
    expect(made.say({ mandate: operate }, 201, { requestId: "r" }).mandateNote).toMatch(/after.*confirm/i);
    expect(made.asked).toEqual([]);
  });

  it("says an automation made without one may only read, where automations have mandates", () => {
    const made = fixture();
    expect(made.say({}, 201, { state: "applied", resultId: "mine" }).mandateNote).toMatch(/only read.*ask.*send-pay.*write.*delete.*grant-access/i);
    expect(made.say({}, 201, { state: "applied", resultId: "no-author" }).mandateNote).toBeUndefined();
    expect(made.say({ action: "pause", id: "mine" }, 201, { state: "applied", resultId: "mine" }).mandateNote).toBeUndefined();
    expect(made.say({}, 409, { error: "no" })).toEqual({ error: "no" });
  });

  it("refuses a mandate the tool can't give: unknown classes and what only the screen sets", () => {
    for (const bad of [{ classes: ["root"] }, { classes: [], mayAsk: [{ kind: "group", id: "ops" }] }, { classes: [], overrides: [] }, "everything"]) {
      const made = fixture();
      expect(made.say({ mandate: bad }, 201, { state: "applied", resultId: "mine" }).mandateNote).toMatch(/not a mandate/i);
      expect(made.asked).toEqual([]);
    }
  });

  it("changes only the mandate when an update names nothing else", () => {
    const made = fixture("asks");
    const only = { kind: "schedule" as const, proposal: { action: "update", routineId: "mine", changes: {} }, mandate: { classes: [] } };
    expect(made.choice.alone(only, turn)).toEqual({ status: 201, body: { state: "asks", mandate: "asks" } });
    expect(made.asked[0]![2]).toEqual({ classes: [], native: "refused", outside: "refuse" });
    expect(made.choice.alone({ ...only, proposal: { ...only.proposal, changes: { name: "x" } } }, turn)).toBeNull();
    expect(made.choice.alone({ ...only, mandate: undefined }, turn)).toBeNull();
    const refused = fixture(Object.assign(new Error("Only the person responsible for this automation gives its mandate."), { status: 403 }));
    expect(refused.choice.alone(only, turn)).toMatchObject({ status: 403 });
  });

  it("takes the mandate an entry channel is turned on with, and says when there is none", () => {
    const made = fixture("asks");
    const channel = made.choice.channel(turn);
    expect(channel.said("mine", operate)).toMatch(/card.*not.*yet/i);
    expect(made.asked[0]![1]).toBe("mine");
    expect(channel.said("mine", undefined)).toMatch(/event_flow.*turn_on.*mandate/i);
    expect(channel.said("theirs", undefined)).toBe("");
    made.given.set("mine", operate);
    expect(channel.said("mine", undefined)).toBe("");
    expect(channel.of("mine")).toEqual(operate);
    expect(channel.of("theirs")).toBeUndefined();
  });

  it("tells the responsible what theirs may do, and nobody else", () => {
    const made = fixture();
    made.given.set("mine", operate);
    made.given.set("theirs", operate);
    expect(made.choice.listed([{ id: "mine" }, { id: "theirs" }, { id: "gone" }], MARTA)).toEqual([{ id: "mine", mandate: operate }, { id: "theirs" }, { id: "gone" }]);
  });
});

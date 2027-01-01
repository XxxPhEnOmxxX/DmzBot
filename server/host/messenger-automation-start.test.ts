// Spec 2026-12-27-97, sections 2 and 3 and U2: an automation writes first with no one's yes, so only to a number its
// authorised source brought, where the channel lets automations write, and to no more people a day than its mandate says.
import { describe, expect, it } from "vitest";

import type { MessageTemplate } from "../messengers/driver.ts";
import type { SourceAnswer } from "./messenger-source.ts";
import { createAutomationStart, type AutomationStartDeps } from "./messenger-automation-start.ts";

const PHONE = "+5511987654321";
const turn = { botId: "bot", threadId: "t", generation: "g" };
const origin = { way: "automation" as const, person: "p_marta", automation: "ch" };
const ask = { to: PHONE, text: "Your report is ready.", matter: "report" };

function setup(over: Partial<AutomationStartDeps> = {}) {
  const calls = { reached: [] as unknown[], started: [] as unknown[], users: [] as unknown[], refused: [] as string[] };
  const state = { proof: "proven" as SourceAnswer, agreed: false, people: 0, among: false, ways: [{ channel: "tg", name: "Telegram", finds: true }] as { channel: string; name: string; finds: boolean; templates?: boolean }[] };
  const start = createAutomationStart({
    proves: () => state.proof,
    perDay: () => 2,
    agreed: () => state.agreed,
    writtenToday: () => ({ people: state.people, among: state.among }),
    ways: () => state.ways,
    templatesOn: async () => [] as MessageTemplate[],
    async reach(asked) { calls.reached.push(asked); return { is: "contact", conversation: "c1", contact: "k1", fresh: true }; },
    start(asked) { calls.started.push(asked); state.people += 1; state.among = true; return { ok: true, id: "o1" }; },
    toUser(asked) { calls.users.push(asked); return true; },
    outsideRule(_turn, why) { calls.refused.push(why); },
    ...over,
  });
  return { calls, state, say: (asked: Parameters<typeof start.ask>[2] = ask) => start.ask(turn, origin, asked) };
}

describe("an automation writing first", () => {
  it("writes to the number its source brought, in the name of who answers for it", async () => {
    const made = setup();
    expect(await made.say()).toMatchObject({ ok: true });
    // The automation too: whether it may is another question than whether its author may by an order.
    expect(made.calls.reached).toEqual([{ channel: "tg", bot: "bot", by: "p_marta", phone: PHONE, automation: "ch" }]);
    expect(made.calls.started).toEqual([{ conversation: "c1", bot: "bot", origin, text: ask.text, matter: "report", thread: "t" }]);
  });

  it.each(["not-authorised", "tool-source", "no-run", "not-in-source"] as const)("asks the service nothing and tells who answers for it when the proof says %s", async (proof) => {
    const made = setup();
    made.state.proof = proof;
    expect(await made.say()).toMatchObject({ ok: false });
    expect(made.calls.reached).toEqual([]);
    expect(made.calls.started).toEqual([]);
    expect(made.calls.refused).toEqual([proof]);
  });

  it("takes a phone alone: a name is not proved by any source", async () => {
    const made = setup();
    expect(await made.say({ ...ask, to: "Ana" })).toMatchObject({ ok: false });
    expect(made.calls.reached).toEqual([]);
  });

  it("writes nothing where the channel does not let automations write", async () => {
    const made = setup();
    made.state.ways = [];
    expect(await made.say()).toMatchObject({ ok: false });
    expect(made.calls.reached).toEqual([]);
    expect(made.calls.refused).toEqual(["no-channel"]);
  });

  it("does not write by a channel that cannot find anyone by a number", async () => {
    const made = setup();
    made.state.ways = [{ channel: "tg", name: "Telegram", finds: false }];
    expect(await made.say()).toMatchObject({ ok: false });
    expect(made.calls.reached).toEqual([]);
    expect(made.calls.refused).toEqual(["no-channel"]);
  });

  it("counts people, not messages: a second one to the same person in the day takes nothing of the limit", async () => {
    const made = setup();
    Object.assign(made.state, { people: 2, among: true });
    expect(await made.say()).toMatchObject({ ok: true });
  });

  it("refuses one person more than its mandate says a day", async () => {
    const made = setup();
    made.state.people = 2;
    expect(await made.say()).toMatchObject({ ok: false });
    expect(made.calls.reached).toEqual([]);
    expect(made.calls.refused).toEqual(["day-limit"]);
  });

  it("counts the day again after the service was asked, for two calls at once", async () => {
    const made = setup({ async reach() { made.state.people = 2; return { is: "contact", conversation: "c1", contact: "k1", fresh: true }; } });
    expect(await made.say()).toMatchObject({ ok: false });
    expect(made.calls.started).toEqual([]);
  });

  it("proves the number again after the service was asked: the run may have ended", async () => {
    const made = setup({ async reach() { made.state.proof = "no-run"; return { is: "contact", conversation: "c1", contact: "k1", fresh: true }; } });
    expect(await made.say()).toMatchObject({ ok: false });
    expect(made.calls.started).toEqual([]);
  });

  it("asks again where it may write after the service was asked", async () => {
    const made = setup({ async reach() { made.state.ways = []; return { is: "contact", conversation: "c1", contact: "k1", fresh: true }; } });
    expect(await made.say()).toMatchObject({ ok: false });
    expect(made.calls.started).toEqual([]);
  });

  it("tells a user of the bot in their own conversation, not as a contact", async () => {
    const made = setup({ async reach() { return { is: "user", person: "p_ana" }; } });
    expect(await made.say()).toMatchObject({ ok: true });
    expect(made.calls.users).toEqual([{ person: "p_ana", bot: "bot", text: ask.text, origin }]);
    expect(made.calls.started).toEqual([]);
  });

  it("says why when the service or the gate refuses", async () => {
    const unfound = setup({ async reach() { return { is: "no", why: "not-found" }; } });
    expect(await unfound.say()).toMatchObject({ ok: false });
    expect(unfound.calls.started).toEqual([]);
    const held = setup({ start: () => ({ ok: false, why: "asked" }) });
    expect(await held.say()).toMatchObject({ ok: false });
  });

  it("refuses a close, a later hour and a list", async () => {
    const made = setup();
    expect(await made.say({ close: true, matter: "report" })).toMatchObject({ ok: false });
    expect(await made.say({ ...ask, at: "2027-01-01T10:00:00Z" })).toMatchObject({ ok: false });
    expect(await made.say({ ...ask, to: `${PHONE}, +5511911112222` })).toMatchObject({ ok: false });
    expect(made.calls.reached).toEqual([]);
  });

  it("takes only an approved template where the channel asks for one, filled and saying how to stop", async () => {
    const approved: MessageTemplate = { name: "ready", language: "pt_BR", text: "Seu laudo {{1}} está pronto. Responda PARAR para não receber mais.", fields: ["1"], category: "utility", usable: true, state: "APPROVED" };
    const made = setup({ templatesOn: async () => [approved] });
    Object.assign(made.state, { agreed: true, ways: [{ channel: "wa", name: "WhatsApp", finds: true, templates: true }] });
    expect(await made.say()).toMatchObject({ ok: false });
    expect(made.calls.started).toEqual([]);
    expect(await made.say({ to: PHONE, template: { name: "ready", fields: { "1": "42" } }, matter: "report" })).toMatchObject({ ok: true });
    expect(made.calls.started).toMatchObject([{ text: "Seu laudo 42 está pronto. Responda PARAR para não receber mais.", template: { name: "ready", values: { "1": "42" } } }]);
  });

  it("sends no template that does not say how to stop", async () => {
    const approved: MessageTemplate = { name: "ready", language: "pt_BR", text: "Seu laudo está pronto.", fields: [], category: "utility", usable: true, state: "APPROVED" };
    const made = setup({ templatesOn: async () => [approved] });
    Object.assign(made.state, { agreed: true, ways: [{ channel: "wa", name: "WhatsApp", finds: true, templates: true }] });
    expect(await made.say({ to: PHONE, template: { name: "ready" }, matter: "report" })).toMatchObject({ ok: false });
    expect(made.calls.started).toEqual([]);
  });

  // Spec 2026-12-27-98, section 6: where only an approved template starts a conversation, whoever authorised the automation
  // declared that the people agreed to receive messages; without it nothing starts there.
  const WA = { channel: "wa", name: "WhatsApp", finds: true, templates: true };
  const READY: MessageTemplate = { name: "ready", language: "pt_BR", text: "Ready. Reply STOP to get no more.", fields: [], category: "utility", usable: true, state: "APPROVED" };
  const byTemplate = { to: PHONE, template: { name: "ready" }, matter: "report" };

  it("starts nothing by templates while the authorisation does not declare that the people agreed, and asks the service nothing", async () => {
    const made = setup({ templatesOn: async () => [READY] });
    made.state.ways = [WA];
    expect(await made.say(byTemplate)).toMatchObject({ ok: false, text: expect.stringContaining("do not try again") });
    expect([made.calls.reached, made.calls.started, made.calls.users]).toEqual([[], [], []]);
    expect(made.calls.refused).toEqual(["no-consent"]);
  });

  it("records the declaration with the start it makes by a template", async () => {
    const made = setup({ templatesOn: async () => [READY] });
    Object.assign(made.state, { agreed: true, ways: [WA] });
    expect(await made.say(byTemplate)).toMatchObject({ ok: true });
    expect(made.calls.started).toMatchObject([{ relation: "agreed", template: { name: "ready" } }]);
  });

  it("asks for the declaration again after the service was asked: it may have been taken away meanwhile", async () => {
    const made = setup({ templatesOn: async () => [READY], async reach() { made.state.agreed = false; return { is: "contact", conversation: "c1", contact: "k1", fresh: true }; } });
    Object.assign(made.state, { agreed: true, ways: [WA] });
    expect(await made.say(byTemplate)).toMatchObject({ ok: false });
    expect(made.calls.started).toEqual([]);
    expect(made.calls.refused).toEqual(["no-consent"]);
  });

  it("asks which channel before it asks for the declaration", async () => {
    const made = setup();
    made.state.ways = [WA, { channel: "tg", name: "Telegram", finds: true }];
    expect(await made.say()).toMatchObject({ ok: false, text: expect.stringContaining("WhatsApp, Telegram") });
    expect(made.calls.refused).toEqual([]);
    expect(await made.say({ ...ask, channel: "Telegram" })).toMatchObject({ ok: true });
  });
});

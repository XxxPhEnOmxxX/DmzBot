// The mandate of an automation (ADR 0021): with nobody watching, an action runs only when the automation's responsible
// authorised its class beforehand and may still do it; otherwise it is refused, or waits for them.
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { mandateSchema, type ActionAsk, type Mandate, type TurnRef } from "../../shared/mandate.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import type { AuditEntry } from "../identity/audit.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import type { AutomationItem } from "./automation-authority.ts";
import { createAutomationLog } from "./automation-log.ts";
import { createMandateGate } from "../mandate-gate.ts";
import { createMandate, narrows, type MandateDeps } from "./mandate.ts";

const ANA = `p_${"a".repeat(22)}`, MARCOS = `p_${"m".repeat(22)}`;
const folder = mkdtempSync(join(tmpdir(), "dmz-mandate-"));
afterAll(async () => { await removeTempDir(folder); });
afterEach(() => { vi.useRealTimers(); });
let files = 0;

const CLASSES = ["send-pay", "write", "delete", "grant-access"] as const;
const NONE: Mandate = { classes: [], native: "refused", outside: "refuse" };
const mandate = (more: Partial<Mandate> = {}): Mandate => ({ ...NONE, ...more });

const LINKED = ["stock", "other"].map((id) => ({ id, name: id }));

function setup(over: Partial<MandateDeps> = {}, at = ++files) {
  const items = new Map<string, AutomationItem>([["r1", { id: "r1", name: "Digest", botId: "bot", createdBy: MARCOS, enabled: true }]]);
  const permissions = new Map<string, Set<Permission>>([[MARCOS, new Set(["routines.create", "bots.trust", "mandate.own"])], [ANA, new Set(["routines.create", "mandate.own"])]]);
  /** generation to what the server recorded about the turn. */
  const turns = new Map<string, { automation?: string; askers?: string[]; runId?: string }>([["auto", { automation: "r1", runId: "run1" }], ["chat", { askers: [ANA] }]]);
  const blocked = new Set<string>(), ownAgents = new Set<string>(), channels = new Set<string>(), kinds = new Map<string, "webhook" | "app">();
  const audits: AuditEntry[] = [], refused: unknown[] = [], waiting: unknown[] = [];
  const log = createAutomationLog({ file: join(folder, `log-${at}.json`) });
  const mandates = createMandate({
    file: join(folder, `mandates-${at}.json`), pendingFile: join(folder, `pending-${at}.json`), log,
    authority: {
      item: (id) => items.get(id),
      subjectOf: (id) => (items.has(id) ? { kind: kinds.get(id) ?? (channels.has(id) ? "channel" : "routine"), id } : undefined),
      blocked: (_kind, item) => (blocked.has((item as AutomationItem).id) ? "author-lacks-access" : undefined),
    },
    turns: {
      automationOf: (_thread, generation) => turns.get(generation)?.automation,
      byAutomation: (_thread, generation) => turns.get(generation)?.automation !== undefined,
      askersOf: (_thread, generation) => turns.get(generation)?.askers ?? [],
    },
    runOf: (_thread, generation) => turns.get(generation)?.runId,
    waitSetByPerson: (runId) => runId === "wait-run",
    botApiThread: (threadId) => threadId === "api",
    permissionsOf: (key) => permissions.get(key) ?? null,
    ownerOf: () => null,
    ownAgent: (person, botId) => ownAgents.has(`${person}/${botId}`),
    botAsksBeforeSending: () => false,
    confined: () => false,
    resumable: () => true,
    refused: (turn, run, cls, tool) => { refused.push({ generation: turn.generation, ...run, cls, tool }); },
    waiting: (person, news) => { waiting.push({ person, ...news }); },
    personId: (key) => `id-${key.slice(2, 3)}`,
    peersOf: () => LINKED,
    audit: (entry) => { audits.push(entry); },
    ...over,
  });
  return { mandates, items, permissions, turns, blocked, ownAgents, channels, kinds, audits, refused, waiting, log, at };
}
const turn = (generation = "auto", threadId = "t1"): TurnRef => ({ botId: "bot", threadId, generation });
const action = (cls: ActionAsk["cls"] = "send-pay", more: Partial<ActionAsk> = {}): ActionAsk => ({ ...turn(), cls, tool: "send_mail", ...more });
const marcos = { person: MARCOS, unattended: false };

describe("an automation with no mandate", () => {
  it("is refused every class and native work, and nobody is shown a card", () => {
    const { mandates, waiting } = setup();
    for (const cls of [...CLASSES, "native"] as const) {
      expect(mandates.ask(action(cls)), cls).toMatchObject({ kind: "refuse", reason: "outside-mandate" });
    }
    expect(waiting).toEqual([]);
  });

  it("records each refusal with its class and tells the run's refusals apart, without content", () => {
    const { mandates, log, refused } = setup();
    mandates.ask(action("send-pay", { target: "boss@example.com" }));
    mandates.ask(action("send-pay"));
    mandates.ask(action("delete"));
    expect(log.events()).toMatchObject([
      { type: "mandate-refused", cls: "send-pay", count: 2, subject: { kind: "routine", id: "r1" }, responsible: MARCOS, runId: "run1", needsAttention: true },
      { type: "mandate-refused", cls: "delete", count: 1 },
    ]);
    expect(JSON.stringify(log.events())).not.toContain("example.com");
    expect(refused).toHaveLength(3);
  });
});

// An invitation reaches a third party: putting a guest on an event is sending, whatever the tool is called.
describe("an app call that invites someone, with a mandate to write only", () => {
  const call = (args: Record<string, unknown>) => ({ tool: "GOOGLECALENDAR_CREATE_EVENT", server: "composio", args });

  it("is refused as a send, while the same event with nobody invited goes", () => {
    const { mandates } = setup();
    mandates.give("r1", mandate({ classes: ["write"] }), marcos);
    const door = createMandateGate({ mandates, generationOf: () => "auto", roomOf: () => undefined, triggerKind: () => "webhook" });
    expect(door.calls(turn(), [call({ summary: "s" })])).toEqual({ ok: true });
    expect(door.calls(turn(), [call({ summary: "s", attendees: ["carla@example.com"] })])).toMatchObject({ ok: false });
  });
});

describe("whose turn it is", () => {
  it("leaves a person's own turn, their wait and the Bot API to today's rules", () => {
    const { mandates, turns } = setup();
    expect(mandates.unattended(turn("chat"))).toBeNull();
    expect(mandates.ask({ ...action(), generation: "chat" })).toEqual({ kind: "not-unattended" });
    turns.set("later", { runId: "wait-run" });
    expect(mandates.ask({ ...action(), generation: "later" })).toEqual({ kind: "not-unattended" });
    turns.set("api-turn", {});
    expect(mandates.ask({ ...action(), threadId: "api", generation: "api-turn" })).toEqual({ kind: "not-unattended" });
  });

  it("refuses a turn with nobody behind it and no automation the server knows", () => {
    const { mandates, log } = setup();
    expect(mandates.unattended(turn("outside"))).toMatchObject({ override: expect.any(Function) });
    expect(mandates.unattended(turn("outside"))?.subject).toBeUndefined();
    expect(mandates.ask({ ...action(), generation: "outside" })).toMatchObject({ kind: "refuse", reason: "unknown-mandate" });
    expect(log.events()).toEqual([]);
  });

  it("is a refusal when deciding fails", () => {
    const { mandates } = setup({ confined: () => { throw new Error("routines could not be read"); } });
    expect(mandates.ask(action())).toMatchObject({ kind: "refuse", reason: "unknown-mandate" });
  });
});

describe("what the mandate allows", () => {
  it("allows the classes it names and native work only when it frees it", () => {
    const { mandates } = setup();
    mandates.give("r1", mandate({ classes: ["send-pay"] }), marcos);
    expect(mandates.ask(action("send-pay"))).toEqual({ kind: "allow" });
    expect(mandates.ask(action("write"))).toMatchObject({ kind: "refuse", reason: "outside-mandate" });
    expect(mandates.ask(action("native"))).toMatchObject({ kind: "refuse" });
    mandates.give("r1", mandate({ native: "free" }), marcos);
    expect(mandates.ask(action("native"))).toEqual({ kind: "allow" });
    expect(mandates.ask(action("send-pay")), "a narrower mandate counts from the next action").toMatchObject({ kind: "refuse" });
  });

  it("refuses without pausing once the responsible loses bots.trust, and works again when it is back", () => {
    const { mandates, permissions, items } = setup();
    mandates.give("r1", mandate({ classes: ["write"], native: "free" }), marcos);
    const had = permissions.get(MARCOS)!;
    permissions.set(MARCOS, new Set(["routines.create"]));
    expect(mandates.ask(action("write"))).toMatchObject({ kind: "refuse", reason: "responsible-lacks" });
    expect(mandates.ask(action("native"))).toMatchObject({ kind: "refuse", reason: "responsible-lacks" });
    expect(items.get("r1")!.enabled).toBe(true);
    permissions.set(MARCOS, had);
    expect(mandates.ask(action("write"))).toEqual({ kind: "allow" });
  });

  it("refuses a responsible who may not run the automation now", () => {
    const { mandates, blocked } = setup();
    mandates.give("r1", mandate({ classes: ["write"] }), marcos);
    blocked.add("r1");
    expect(mandates.ask(action("write"))).toMatchObject({ kind: "refuse", reason: "responsible-lacks" });
  });

  it("asks the same of the bot's owner as of the responsible", () => {
    let owner: string | null = null;
    const { mandates } = setup({ ownerOf: () => owner });
    mandates.give("r1", mandate({ classes: ["write"] }), marcos);
    owner = ANA;
    expect(mandates.ask(action("write"))).toMatchObject({ kind: "refuse", reason: "responsible-lacks" });
  });

  it("is not inherited by whoever takes the automation over", () => {
    const { mandates, items } = setup();
    mandates.give("r1", mandate({ classes: ["write"] }), marcos);
    items.set("r1", { ...items.get("r1")!, createdBy: ANA });
    expect(mandates.ask(action("write"))).toMatchObject({ kind: "refuse", reason: "outside-mandate" });
  });

  it("is gone with its automation", () => {
    const { mandates } = setup();
    mandates.give("r1", mandate({ classes: ["write"] }), marcos);
    mandates.forget("r1");
    expect(mandates.get("r1")).toBeUndefined();
    expect(mandates.ask(action("write"))).toMatchObject({ kind: "refuse" });
  });

  it("drops the mandates of channels that are gone when the server starts", () => {
    const { mandates, items } = setup();
    items.set("ch_1", { id: "ch_1", name: "Inbox", botId: "bot", createdBy: MARCOS, enabled: true });
    mandates.give("r1", mandate({ classes: ["write"] }), marcos);
    mandates.give("ch_1", mandate({ classes: ["write"] }), marcos);
    items.delete("ch_1");
    mandates.sweep();
    expect([mandates.get("ch_1"), mandates.get("r1")?.classes]).toEqual([undefined, ["write"]]);
  });

  it("follows work handed on and a restart, both knowing the automation", () => {
    const first = setup();
    first.mandates.give("r1", mandate({ classes: ["write"] }), marcos);
    first.turns.set("handed", { automation: "r1" });
    expect(first.mandates.ask({ ...action("write"), botId: "other", generation: "handed" })).toEqual({ kind: "allow" });
    const restarted = setup({}, first.at);
    expect(restarted.mandates.ask(action("write"))).toEqual({ kind: "allow" });
  });

  it("keeps a read-and-draft run to the draft it may write, whatever its mandate says", () => {
    const { mandates } = setup({ confined: () => true });
    mandates.give("r1", mandate({ classes: ["send-pay", "write"], native: "free" }), marcos);
    expect(mandates.ask(action("write", { tool: "GMAIL_CREATE_EMAIL_DRAFT" }))).toEqual({ kind: "allow" });
    for (const cls of ["send-pay", "write", "native"] as const) expect(mandates.ask(action(cls)), cls).toMatchObject({ kind: "refuse" });
  });

  it("keeps a send behind a bot that always asks before sending", () => {
    const { mandates } = setup({ botAsksBeforeSending: () => true });
    mandates.give("r1", mandate({ classes: ["send-pay", "write"] }), marcos);
    expect(mandates.ask(action("send-pay"))).toMatchObject({ kind: "refuse", reason: "bot-rule" });
    expect(mandates.ask(action("write"))).toEqual({ kind: "allow" });
  });

  it("reads the automation's own class for a tool, and never lowers one to reading without trust", () => {
    const { mandates, permissions } = setup();
    mandates.give("r1", mandate({ overrides: [{ tool: "lookup", server: "crm", cls: "read" }] }), marcos);
    expect(mandates.unattended(turn())!.override("lookup", "crm")).toBe("read");
    expect(mandates.unattended(turn())!.override("lookup", "erp")).toBeUndefined();
    permissions.set(MARCOS, new Set(["routines.create"]));
    expect(mandates.unattended(turn())!.override("lookup", "crm")).toBeUndefined();
  });
});

describe("who gives a mandate", () => {
  it("lets a person without bots.trust mark classes in their own agent only, and never native work", () => {
    const { mandates, items, ownAgents, permissions } = setup();
    items.set("r1", { ...items.get("r1")!, createdBy: ANA });
    const ana = { person: ANA, unattended: false };
    expect(() => mandates.give("r1", mandate({ classes: ["write"] }), ana)).toThrow();
    ownAgents.add(`${ANA}/bot`);
    mandates.give("r1", mandate({ classes: ["write"] }), ana);
    expect(mandates.ask(action("write"))).toEqual({ kind: "allow" });
    expect(() => mandates.give("r1", mandate({ native: "free" }), ana)).toThrow();
    mandates.give("r1", mandate({ outside: "wait" }), ana);
    permissions.set(ANA, new Set(["routines.create"]));
    expect(() => mandates.give("r1", mandate({ classes: ["write"] }), ana), "a profile that lost mandate.own").toThrow();
  });

  it("is only its responsible", () => {
    const { mandates } = setup();
    expect(() => mandates.give("r1", mandate(), { person: ANA, unattended: false })).toThrow();
    expect(() => mandates.give("gone", mandate(), marcos)).toThrow();
  });

  it("never lets a turn with nobody watching widen one", () => {
    const { mandates } = setup();
    mandates.give("r1", mandate({ classes: ["write"] }), marcos);
    const alone = { person: MARCOS, unattended: true };
    for (const wider of [mandate({ classes: ["write", "delete"] }), mandate({ classes: ["write"], native: "free" }), mandate({ classes: ["write"], outside: "wait" }),
      mandate({ classes: ["write"], mayAsk: [{ kind: "bot", id: "x" }] }), mandate({ classes: ["write"], overrides: [{ tool: "t", cls: "read" }] })]) {
      expect(() => mandates.give("r1", wider, alone), JSON.stringify(wider)).toThrow();
    }
    mandates.give("r1", mandate(), alone);
    expect(mandates.get("r1")!.classes).toEqual([]);
  });

  it("is written to the audit, without content", () => {
    const { mandates, audits } = setup();
    mandates.give("r1", mandate({ classes: ["write"] }), marcos);
    expect(audits).toEqual([{ actor: "id-m", event: "agents.mandate-changed", details: { automation: "r1", kind: "routine", classes: "write", native: "refused", outside: "refuse" } }]);
  });
});

// Spec 2026-12-27-97, U2 (ADR 0021, amendment of 2026-12-28): writing first to someone outside is authorised on the screen only.
describe("who authorises writing first to people outside", () => {
  const writeOutside = { to: "patients with a ready report", reason: "they asked to be told", source: { kind: "event" as const, field: "phone" }, perDay: 15 };
  const given = () => mandate({ classes: ["send-pay"], writeOutside });
  const screen = { ...marcos, screen: true as const, sourceTools: ["GOOGLESHEETS_BATCH_GET"] };
  const entry = () => { const made = setup(); made.channels.add("r1"); return made; };

  it("counts only a lower limit, or taking it away, as narrowing", () => {
    const was = given(), next = (more: object) => mandate({ classes: ["send-pay"], writeOutside: { ...writeOutside, ...more } });
    for (const same of [next({}), next({ perDay: 5 }), mandate({ classes: ["send-pay"] })]) expect(narrows(same, was), JSON.stringify(same)).toBe(true);
    for (const wider of [next({ perDay: 16 }), next({ to: "everyone" }), next({ reason: "other" }), next({ source: { kind: "event", field: "other" } })]) expect(narrows(wider, was), JSON.stringify(wider)).toBe(false);
    expect(narrows(was, mandate({ classes: ["send-pay"] }))).toBe(false);
  });

  it("counts a country declared for numbers without a code as widening, and taking it away as not", () => {
    const next = (defaultCountry?: string) => mandate({ classes: ["send-pay"], writeOutside: { ...writeOutside, ...(defaultCountry ? { defaultCountry } : {}) } });
    expect(narrows(next(), next("55"))).toBe(true);
    for (const defaultCountry of ["1", "55", "351"]) expect(mandateSchema.parse(next(defaultCountry)).writeOutside!.defaultCountry).toBe(defaultCountry);
    expect(narrows(next("55"), next("55"))).toBe(true);
    expect(narrows(next("55"), next())).toBe(false);
    expect(narrows(next("27"), next("55"))).toBe(false);
    for (const defaultCountry of ["+55", "0", "00", "055", "5555", "br", "", "99", "210", "999"]) expect(() => mandateSchema.parse(mandate({ classes: ["send-pay"], writeOutside: { ...writeOutside, defaultCountry } })), defaultCountry).toThrow();
  });

  it("counts declaring that the people agreed as widening, and taking the declaration away as not", () => {
    const next = (agreed?: true) => mandate({ classes: ["send-pay"], writeOutside: { ...writeOutside, ...(agreed ? { agreed } : {}) } });
    expect([narrows(next(), next(true)), narrows(next(true), next(true)), narrows(next(true), next())]).toEqual([true, true, false]);
    expect(() => mandateSchema.parse(mandate({ classes: ["send-pay"], writeOutside: { ...writeOutside, agreed: false as unknown as true } }))).toThrow();
  });

  it("takes the declaration from the screen alone, and writes in the audit that it was given", () => {
    const { mandates, audits } = entry();
    mandates.give("r1", given(), screen);
    const declared = mandate({ classes: ["send-pay"], writeOutside: { ...writeOutside, agreed: true } });
    for (const by of [marcos, { person: MARCOS, unattended: true }]) expect(() => mandates.give("r1", declared, by)).toThrow(expect.objectContaining({ status: 403 }));
    mandates.give("r1", declared, screen);
    expect(mandates.get("r1")!.writeOutside!.agreed).toBe(true);
    expect(audits.at(-1)).toMatchObject({ event: "agents.mandate-changed", details: { writeOutsideAgreed: true } });
    expect(audits[0]!.details).not.toHaveProperty("writeOutsideAgreed");
  });

  it("tells the screen to ask for the declaration where this automation may write by a channel with templates", () => {
    const asked: unknown[] = [];
    const made = setup({ takesTemplates: (botId, person, automation) => { asked.push([botId, person, automation]); return true; } });
    made.channels.add("r1");
    expect(made.mandates.able("r1").writeOutsideDeclares).toBe(true);
    expect(asked[0]).toEqual([made.items.get("r1")!.botId, MARCOS, "r1"]);
    expect(entry().mandates.able("r1").writeOutsideDeclares).toBe(false);
    // A routine's numbers come from a lookup by a tool: the declaration is asked of that source too.
    expect(setup({ takesTemplates: () => true }).mandates.able("r1").writeOutsideDeclares).toBe(true);
  });

  it("tells the screen which automation may have it: the one of an entry channel alone", () => {
    expect(entry().mandates.able("r1").writeOutside).toEqual(["event", "tool"]);
    expect(setup().mandates.able("r1").writeOutside).toEqual(["tool"]);
    expect(entry().mandates.able("unknown").writeOutside).toEqual([]);
  });

  it("takes it from the responsible on the screen, and keeps it", () => {
    const { mandates } = entry();
    mandates.give("r1", given(), screen);
    expect(mandates.get("r1")!.writeOutside).toEqual(writeOutside);
  });

  it("refuses it from a conversation, a bot or an automation, new or changed", () => {
    const { mandates } = entry();
    for (const by of [marcos, { person: MARCOS, unattended: true }]) {
      expect(() => mandates.give("r1", given(), by)).toThrow(expect.objectContaining({ status: 403, errorKey: "serverError.mandate.writeOutsideWeb" }));
    }
    expect(mandates.get("r1")).toBeUndefined();
    mandates.give("r1", given(), screen);
    for (const wider of [{ ...writeOutside, perDay: 16 }, { ...writeOutside, to: "everyone" }, { ...writeOutside, source: { kind: "event" as const, field: "other" } }]) {
      expect(() => mandates.check("r1", mandate({ classes: ["send-pay"], writeOutside: wider }), marcos), JSON.stringify(wider)).toThrow(/web/);
    }
  });

  it("lets anyone who may change the mandate leave it as it is, lower it or take it away", () => {
    const { mandates } = entry();
    mandates.give("r1", given(), screen);
    mandates.give("r1", given(), marcos);
    mandates.give("r1", mandate({ classes: ["send-pay"], writeOutside: { ...writeOutside, perDay: 5 } }), { person: MARCOS, unattended: true });
    expect(mandates.get("r1")!.writeOutside!.perDay).toBe(5);
    mandates.give("r1", mandate({ classes: ["send-pay"] }), { person: MARCOS, unattended: true });
    expect(mandates.get("r1")!.writeOutside).toBeUndefined();
  });

  it("is acting alone: it takes bots.trust or the person's own agent", () => {
    const { mandates, items } = entry();
    items.set("r1", { ...items.get("r1")!, createdBy: ANA });
    expect(() => mandates.give("r1", mandate({ writeOutside }), { person: ANA, unattended: false, screen: true })).toThrow(/bots.trust/);
  });

  it.each(["webhook", "app"] as const)("is given to an automation a %s event starts, with the field named as a path of keys", (kind) => {
    const made = setup();
    made.kinds.set("r1", kind);
    expect(made.mandates.able("r1").writeOutside).toEqual(["event", "tool"]);
    const at = (field: string) => mandate({ classes: ["send-pay"], writeOutside: { ...writeOutside, source: { kind: "event", field } } });
    for (const field of ["data.customer.*", "data.list[0]", "data..phone", ".phone", "phone.", "a.b.c.d.e.f", "data. phone"]) {
      expect(() => made.mandates.give("r1", at(field), screen), field).toThrow(expect.objectContaining({ status: 403, errorKey: "serverError.mandate.writeOutsideFieldPath" }));
    }
    made.mandates.give("r1", at("data.customer.phone"), screen);
    expect(made.mandates.get("r1")!.writeOutside!.source).toEqual({ kind: "event", field: "data.customer.phone" });
  });

  it("is not given where no message could ever go: a tool of an MCP server of their own, or an event no automation keeps", () => {
    const channel = entry(), routine = setup();
    for (const server of ["lab", undefined]) {
      const own = mandate({ classes: ["send-pay"], writeOutside: { ...writeOutside, source: { kind: "tool", tool: "ready_reports", ...(server ? { server } : {}) } } });
      expect(() => channel.mandates.give("r1", own, screen), String(server)).toThrow(expect.objectContaining({ errorKey: "serverError.mandate.writeOutsideToolLater" }));
    }
    expect(() => routine.mandates.give("r1", given(), screen)).toThrow(expect.objectContaining({ errorKey: "serverError.mandate.writeOutsideEventOnly" }));
  });

  it("takes no app as the source for an automation whose runs no one watches", () => {
    const app = mandate({ classes: ["send-pay"], writeOutside: { ...writeOutside, source: { kind: "tool", server: "composio", tool: "GOOGLESHEETS_BATCH_GET" } } });
    const made = setup();
    made.kinds.set("r1", "external" as never);
    expect(() => made.mandates.give("r1", app, screen)).toThrow(expect.objectContaining({ errorKey: "serverError.mandate.writeOutsideEventOnly" }));
  });

  it("takes from the screen only a tool it offered for this automation, unless the saved source stays and nothing widens", () => {
    const app = mandate({ classes: ["send-pay"], writeOutside: { ...writeOutside, perDay: 5, source: { kind: "tool", server: "composio", tool: "GOOGLESHEETS_BATCH_GET" } } });
    const gone = expect.objectContaining({ errorKey: "serverError.mandate.writeOutsideToolGone" });
    const made = setup();
    for (const sourceTools of [undefined, [], ["GOOGLESHEETS_LOOKUP"]]) {
      expect(() => made.mandates.give("r1", app, { ...marcos, screen: true, sourceTools }), String(sourceTools)).toThrow(gone);
    }
    made.mandates.give("r1", app, screen);
    const blind = { ...marcos, screen: true as const, sourceTools: [] };
    const had = app.writeOutside!;
    // Security: with the source out of the list, nothing that widens it goes through.
    for (const wider of [{ perDay: 6 }, { to: "everyone" }, { reason: "another" }, { source: { kind: "tool" as const, server: "composio", tool: "GOOGLESHEETS_LOOKUP" } }, { defaultCountry: "351" }, { agreed: true as const }]) {
      expect(() => made.mandates.give("r1", { ...app, writeOutside: { ...had, ...wider } }, blind), JSON.stringify(wider)).toThrow(gone);
    }
    made.mandates.give("r1", { ...app, classes: [], writeOutside: { ...had, perDay: 1 } }, blind);
    expect([made.mandates.get("r1")!.writeOutside!.perDay, made.mandates.get("r1")!.classes]).toEqual([1, []]);
  });

  it("takes a connected app as the source, on a routine as on an entry channel", () => {
    const app = mandate({ classes: ["send-pay"], writeOutside: { ...writeOutside, source: { kind: "tool", server: "composio", tool: "GOOGLESHEETS_BATCH_GET" } } });
    for (const made of [setup(), entry()]) {
      made.mandates.give("r1", app, screen);
      expect(made.mandates.get("r1")!.writeOutside!.source.kind).toBe("tool");
    }
  });
});

describe("waiting for the responsible", () => {
  const waitingSetup = (more: Partial<MandateDeps> = {}) => {
    const world = setup(more);
    world.mandates.give("r1", mandate({ outside: "wait", waitMinutes: 10 }), marcos);
    const answer = world.mandates.ask(action("delete"));
    if (answer.kind !== "wait") throw new Error(`expected a wait, got ${answer.kind}`);
    return { ...world, pendingId: answer.pendingId };
  };

  it("opens one pending action, tells the responsible and records it", () => {
    const { mandates, log, waiting, pendingId } = waitingSetup();
    expect(waiting).toEqual([expect.objectContaining({ person: MARCOS })]);
    expect(log.events()).toMatchObject([{ type: "mandate-waiting", cls: "delete", needsAttention: true }]);
    expect(mandates.pendings()).toMatchObject([{ id: pendingId, state: "waiting", responsible: MARCOS }]);
  });

  it("runs once the responsible says yes, only they may, and an answer counts once", async () => {
    const { mandates, pendingId } = waitingSetup();
    const settled = mandates.settled(pendingId);
    expect(mandates.answer(pendingId, true, ANA)).toBe(false);
    expect(mandates.answer(pendingId, true, MARCOS)).toBe(true);
    expect(mandates.answer(pendingId, false, MARCOS)).toBe(false);
    await expect(settled).resolves.toEqual({ kind: "allow" });
    expect(mandates.ask(action("delete", { pendingId }))).toEqual({ kind: "allow" });
    expect(mandates.ask(action("write", { pendingId })), "another action").toMatchObject({ kind: "refuse" });
  });

  it("is refused when they say no", async () => {
    const { mandates, pendingId } = waitingSetup();
    const settled = mandates.settled(pendingId);
    mandates.answer(pendingId, false, MARCOS);
    await expect(settled).resolves.toMatchObject({ kind: "refuse", reason: "outside-mandate" });
  });

  it("is refused when nobody answers in time", async () => {
    vi.useFakeTimers();
    const { mandates, pendingId } = waitingSetup();
    const settled = mandates.settled(pendingId);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    await expect(settled).resolves.toMatchObject({ kind: "refuse", reason: "no-answer" });
    expect(mandates.answer(pendingId, true, MARCOS)).toBe(false);
  });

  it("survives a restart", async () => {
    const first = waitingSetup();
    const restarted = setup({}, first.at);
    const settled = restarted.mandates.settled(first.pendingId);
    expect(restarted.mandates.answer(first.pendingId, true, MARCOS)).toBe(true);
    await expect(settled).resolves.toEqual({ kind: "allow" });
  });

  it("lets a permission taken away before it runs win over the yes", async () => {
    const { mandates, blocked, pendingId } = waitingSetup();
    mandates.answer(pendingId, true, MARCOS);
    await expect(mandates.settled(pendingId)).resolves.toEqual({ kind: "allow" });
    blocked.add("r1");
    expect(mandates.ask(action("delete", { pendingId }))).toMatchObject({ kind: "refuse", reason: "responsible-lacks" });
  });

  it("never answers a pending id with another wait", () => {
    const { mandates, pendingId } = waitingSetup();
    expect(mandates.ask(action("delete", { pendingId }))).toMatchObject({ kind: "refuse", reason: "no-answer" });
    expect(mandates.ask(action("delete", { pendingId: "nope" }))).toMatchObject({ kind: "refuse" });
  });
  it("knows the same action of the same run again, whatever turn asks, and opens one wait", () => {
    const { mandates, turns, waiting, at } = waitingSetup();
    turns.set("again", { automation: "r1", runId: "run1" });
    const first = mandates.pendings()[0]!.id;
    expect(mandates.ask(action("delete", { generation: "again" }))).toEqual({ kind: "wait", pendingId: first });
    const restarted = setup({}, at);
    restarted.turns.set("again", { automation: "r1", runId: "run1" });
    expect(restarted.mandates.ask(action("delete", { generation: "again" }))).toEqual({ kind: "wait", pendingId: first });
    expect(restarted.mandates.pendings()).toHaveLength(1);
    expect(waiting).toHaveLength(1);
  });

  it("lets a yes through once, for that run and that action only", () => {
    const { mandates, turns, pendingId } = waitingSetup();
    mandates.answer(pendingId, true, MARCOS);
    turns.set("next", { automation: "r1", runId: "run1" });
    turns.set("other-run", { automation: "r1", runId: "run2" });
    expect(mandates.ask(action("delete", { generation: "other-run" })).kind).toBe("wait");
    expect(mandates.ask(action("delete", { generation: "next", args: { path: "/other" } })).kind).toBe("wait");
    expect(mandates.ask(action("write", { generation: "next" })).kind).toBe("wait");
    expect(mandates.ask(action("delete", { generation: "next" }))).toEqual({ kind: "allow" });
    expect(mandates.ask(action("delete", { generation: "next" })).kind).toBe("wait");
  });

  it("does not ask again what was refused or what nobody answered in that run", async () => {
    vi.useFakeTimers();
    const { mandates, pendingId } = waitingSetup();
    mandates.answer(pendingId, false, MARCOS);
    expect(mandates.ask(action("delete"))).toMatchObject({ kind: "refuse", reason: "outside-mandate" });
    const late = mandates.ask(action("write"));
    expect(late.kind).toBe("wait");
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(mandates.ask(action("write"))).toMatchObject({ kind: "refuse", reason: "no-answer" });
    expect(mandates.pendings()).toHaveLength(2);
  });

  it("is a refusal where no run can go on after the answer", () => {
    const none = setup({ resumable: () => false });
    none.mandates.give("r1", mandate({ outside: "wait" }), marcos);
    expect(none.mandates.ask(action("delete"))).toMatchObject({ kind: "refuse", reason: "outside-mandate" });
    expect(none.mandates.pendings()).toEqual([]);
    const { mandates, turns } = setup();
    mandates.give("r1", mandate({ outside: "wait" }), marcos);
    turns.set("no-run", { automation: "r1" });
    expect(mandates.ask(action("delete", { generation: "no-run" }))).toMatchObject({ kind: "refuse" });
  });

  it("holds its run until the bot was told the answer", () => {
    const { mandates, pendingId } = waitingSetup();
    expect(mandates.holds("run1")).toBe(true);
    expect(mandates.holds("run2")).toBe(false);
    mandates.answer(pendingId, true, MARCOS);
    expect(mandates.holds("run1")).toBe(true);
    mandates.told(pendingId);
    expect(mandates.holds("run1")).toBe(false);
  });

  it("has nothing left to tell once the same call, asked again, went through on the yes", () => {
    const { mandates, pendingId } = waitingSetup();
    mandates.answer(pendingId, true, MARCOS);
    expect(mandates.ask(action("delete"))).toEqual({ kind: "allow" });
    expect(mandates.holds("run1")).toBe(false);
  });

  it("knows the call the yes let through when it is asked right before it goes, in that turn alone, and what was taken away still wins", () => {
    const { mandates, turns, blocked, pendingId } = waitingSetup();
    turns.set("later", { automation: "r1", runId: "run1" });
    const before = action("delete", { again: true });
    expect(mandates.ask(before), "nobody answered yet").toEqual({ kind: "wait", pendingId });
    mandates.answer(pendingId, true, MARCOS);
    expect(mandates.ask(action("delete"))).toEqual({ kind: "allow" });
    expect(mandates.ask(before)).toEqual({ kind: "allow" });
    expect(mandates.ask(action("delete", { again: true, args: { path: "/other" } })).kind, "another call").toBe("wait");
    expect(mandates.ask(action("delete", { again: true, generation: "later" })).kind, "another turn").toBe("wait");
    blocked.add("r1");
    expect(mandates.ask(before).kind, "its author may not have it now").not.toBe("allow");
    blocked.delete("r1");
    mandates.give("r1", mandate({ outside: "refuse" }), marcos);
    expect(mandates.ask(before)).toMatchObject({ kind: "refuse", reason: "outside-mandate" });
  });

  it("tells a call that had a no or no answer in this run, and spends nothing by telling", () => {
    const { mandates, turns, pendingId } = waitingSetup();
    turns.set("tomorrow", { automation: "r1", runId: "run2" });
    const other = action("delete", { args: { path: "/other" } });
    mandates.ask(other);
    expect(mandates.turnedDown(action("delete")), "still waiting").toBeNull();
    mandates.answer(pendingId, true, MARCOS);
    mandates.answer(mandates.pendings().find(({ id }) => id !== pendingId)!.id, false, MARCOS);
    expect(mandates.turnedDown(action("delete")), "allowed").toBeNull();
    expect(mandates.turnedDown(other)).toContain("/other");
    expect(mandates.turnedDown({ ...other, generation: "tomorrow" }), "another run").toBeNull();
    expect(mandates.ask(action("delete"))).toEqual({ kind: "allow" });
  });

  it("asks again in the next run, whether the yes was used or not", () => {
    const { mandates, turns, pendingId } = waitingSetup();
    mandates.answer(pendingId, true, MARCOS);
    turns.set("tomorrow", { automation: "r1", runId: "run2" });
    expect(mandates.ask(action("delete", { generation: "tomorrow" })).kind).toBe("wait");
    expect(mandates.ask(action("delete"))).toEqual({ kind: "allow" });
  });

  it("keeps what tells two calls apart under the server's key, and a short readable target without secrets or content", () => {
    const { mandates, at } = setup();
    mandates.give("r1", mandate({ outside: "wait" }), marcos);
    const args = { to: "boss@example.com", url: "https://user:pw@example.test/a?token=abc", path: "/w/sk-ant-api03-" + "x".repeat(40), body: "the whole letter" };
    mandates.ask(action("send-pay", { args }));
    const [kept] = mandates.pendings();
    expect(kept!.target).toContain("boss@example.com");
    expect(kept!.target).toContain("https://example.test/a");
    for (const hidden of ["pw@", "token=abc", "sk-ant-api03-xxxx", "letter"]) expect(kept!.target).not.toContain(hidden);
    expect(kept!.digest).toMatch(/^[\w-]{43}$/);
    expect(kept!.digest).not.toBe(createHash("sha256").update(JSON.stringify(args)).digest("base64url"));
    const stored = readFileSync(join(folder, `pending-${at}.json`), "utf8");
    expect(stored).not.toContain("letter");
    // The same call with its keys in another order is the same call; a different body is not.
    expect(mandates.ask(action("send-pay", { args: Object.fromEntries(Object.entries(args).reverse()) })).kind).toBe("wait");
    expect(mandates.pendings()).toHaveLength(1);
    mandates.ask(action("send-pay", { args: { ...args, body: "another letter" } }));
    expect(mandates.pendings()).toHaveLength(2);
  });

  it("expires after a restart too, is recorded, and still holds the run until the bot is told", async () => {
    vi.useFakeTimers();
    const first = waitingSetup();
    await vi.advanceTimersByTimeAsync(4 * 60_000);
    const restarted = setup({}, first.at);
    const settled = restarted.mandates.settled(first.pendingId);
    await vi.advanceTimersByTimeAsync(6 * 60_000);
    await expect(settled).resolves.toMatchObject({ kind: "refuse", reason: "no-answer" });
    expect(restarted.log.events().at(-1)).toMatchObject({ type: "mandate-answered", reason: "expired" });
    expect(restarted.mandates.holds("run1")).toBe(true);
  });

  it("says when an answer or an expiry settles one", async () => {
    vi.useFakeTimers();
    const { mandates, pendingId } = waitingSetup();
    const heard: string[] = [];
    mandates.onSettled((one) => heard.push(`${one.id === pendingId ? "first" : "second"} ${one.state}`));
    mandates.answer(pendingId, true, MARCOS);
    mandates.ask(action("write"));
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(heard).toEqual(["first allowed", "second expired"]);
  });
});

describe("the named extension points", () => {
  it("refuse with nobody watching until their changes arrive, and leave a person's turn alone", () => {
    const { mandates } = setup();
    expect(mandates.askPeer(turn(), { id: "x" })).toMatchObject({ kind: "refuse" });
    expect(mandates.askPage(turn(), { person: MARCOS, source: "/w/page", roots: ["/w"] })).toMatchObject({ kind: "outside", reason: "responsible-lacks" });
    expect(mandates.askPeer(turn("chat"), { id: "x" })).toEqual({ kind: "not-unattended" });
    expect(mandates.askPage(turn("chat"), { person: ANA, source: "/w/page", roots: ["/w"] })).toEqual({ kind: "not-unattended" });
  });
});

describe("asking another agent through a link (2026-12-13-14 L8)", () => {
  it("says what the automation behind a turn may use, which is what its link requests are held to", () => {
    const { mandates, blocked } = setup();
    mandates.give("r1", mandate({ classes: ["write"] }), marcos);
    expect(mandates.originClasses("t1", "auto")).toEqual(["write"]);
    expect(mandates.originClasses("t1", "chat")).toBeNull();
    blocked.add("r1");
    expect(mandates.originClasses("t1", "auto")).toEqual(["write"]);
  });

  const stock = { id: "stock", name: "Stock" };
  const asks = (mayAsk: Mandate["mayAsk"]) => mandate({ mayAsk });

  it("is allowed when the bot is named", () => {
    const { mandates } = setup();
    mandates.give("r1", asks([{ kind: "bot", id: "stock" }]), marcos);
    expect(mandates.askPeer(turn(), stock)).toEqual({ kind: "allow" });
  });

  it("is refused outside what the mandate names, without the trust, and from a turn that serves a link", () => {
    const { mandates, permissions, blocked } = setup();
    mandates.give("r1", asks([{ kind: "bot", id: "other" }]), marcos);
    expect(mandates.askPeer(turn(), stock)).toMatchObject({ kind: "refuse", reason: "outside-mandate" });
    mandates.give("r1", asks([{ kind: "bot", id: "stock" }]), marcos);
    blocked.add("r1");
    expect(mandates.askPeer(turn(), stock)).toMatchObject({ reason: "responsible-lacks" });
    blocked.clear();
    permissions.set(MARCOS, new Set(["routines.create"]));
    expect(mandates.askPeer(turn(), stock)).toMatchObject({ reason: "responsible-lacks" });
    permissions.set(MARCOS, new Set(["routines.create", "bots.trust"]));
    mandates.registerLinkSource(() => ({ subject: { kind: "link", id: "l1" }, responsible: MARCOS, classes: [] }));
    expect(mandates.askPeer(turn(), stock)).toMatchObject({ reason: "outside-link" });
  });

  it("offers the agents its bot has a link to, and takes no other new name", () => {
    const { mandates } = setup({ peersOf: (bots) => (bots.includes("bot") ? [{ id: "stock", name: "Stock" }] : []) });
    expect(mandates.able("r1").peers).toEqual([{ id: "stock", name: "Stock" }]);
    expect(() => mandates.give("r1", asks([{ kind: "bot", id: "payroll" }]), marcos)).toThrow(/link to/);
    expect(() => mandates.give("r1", asks([{ kind: "group", id: "ops" }]), marcos)).toThrow(/link to/);
    mandates.give("r1", asks([{ kind: "bot", id: "stock" }]), marcos);
    // One already saved stays, though its link is gone.
    const gone = setup({ peersOf: () => [] }, files);
    gone.mandates.give("r1", { ...asks([{ kind: "bot", id: "stock" }]), classes: ["write"] }, marcos);
    expect(gone.mandates.get("r1")?.mayAsk).toEqual([{ kind: "bot", id: "stock" }]);
  });

  it("naming whom to ask takes what giving a class takes, and nothing nobody watches adds a name", () => {
    const { mandates, permissions } = setup();
    expect(() => mandates.give("r1", asks([{ kind: "bot", id: "stock" }]), { person: MARCOS, unattended: true })).toThrow(/widen/);
    permissions.set(MARCOS, new Set(["routines.create"]));
    expect(() => mandates.give("r1", asks([{ kind: "bot", id: "stock" }]), marcos)).toThrow(/bots\.trust/);
  });

  it("records each refusal and tells its responsible once per run and reason", () => {
    const told: unknown[] = [];
    const { mandates, log, turns } = setup({ peerRefused: (person, news) => { told.push([person, news.reason, news.peer]); } });
    mandates.peerRefused(turn(), stock, false);
    mandates.peerRefused(turn(), stock, false);
    mandates.peerRefused(turn(), stock, true);
    expect(told).toEqual([[MARCOS, "outside-link", "Stock"], [MARCOS, "outside-mandate", "Stock"]]);
    expect(log.events().map((line) => [line.type, line.reason, line.source, line.count])).toEqual([["mandate-refused", "outside-link", "Stock", 2], ["mandate-refused", "outside-mandate", "Stock", 1]]);
    turns.set("next", { automation: "r1", runId: "run2" });
    mandates.peerRefused(turn("next"), stock, false);
    expect(told).toHaveLength(3);
    mandates.peerRefused(turn("chat"), stock, false);
    expect(told).toHaveLength(3);
  });

  it("notes once in each run that an automation wrote outside its authorisation", () => {
    const { mandates, log, turns } = setup();
    mandates.writeRefused(turn());
    mandates.writeRefused(turn());
    expect(log.events()).toMatchObject([{ type: "mandate-refused", tool: "write_first", needsAttention: true, responsible: MARCOS, count: 1 }]);
    turns.set("next", { automation: "r1", runId: "run2" });
    mandates.writeRefused(turn("next"));
    mandates.writeRefused(turn("chat"));
    // One line a run: the second call of the first added nothing, and a turn with no automation none.
    expect(log.events().map((line) => [line.runId, line.count])).toEqual([["run1", 1], ["run2", 1]]);
  });

  it("tells who answers that the authorisation does not declare that the people agreed", () => {
    const { mandates, log } = setup();
    mandates.writeRefused(turn(), "no-consent");
    expect(log.events()).toMatchObject([{ type: "mandate-refused", tool: "write_first", reason: "no-consent", needsAttention: true }]);
  });

  it("tells who answers when the number came without its country code", () => {
    const { mandates, log } = setup();
    mandates.writeRefused(turn(), "no-country");
    expect(log.events()).toMatchObject([{ type: "mandate-refused", tool: "write_first", reason: "no-country-code", needsAttention: true }]);
  });

  it("tells who answers when the number is not a valid one", () => {
    const { mandates, log } = setup();
    mandates.writeRefused(turn(), "invalid-number");
    expect(log.events()).toMatchObject([{ type: "mandate-refused", tool: "write_first", reason: "invalid-number" }]);
  });

  it("notes on the automation whom it asked", () => {
    const { mandates, log } = setup();
    mandates.give("r1", asks([{ kind: "bot", id: "stock" }]), marcos);
    mandates.peerAsked(turn(), stock);
    mandates.peerAsked(turn("chat"), stock);
    expect(log.events()).toMatchObject([{ type: "peer-asked", source: "Stock", needsAttention: false, responsible: MARCOS }]);
  });
});

// A turn answering a link (L6b): what the link releases, under its owner; never a card, never a wait.
describe("what an automation may do alone, before anything is asked", () => {
  it("follows its mandate as it stands, and records nothing", () => {
    const { mandates, log, refused, waiting, blocked, permissions } = setup();
    const may = () => mandates.mayAlone("r1", "bot", "write", "line_act");
    expect([may(), mandates.mayAlone("gone", "bot", "write", "line_act")]).toEqual([false, false]);
    mandates.give("r1", mandate({ classes: ["write"], outside: "wait" }), marcos);
    expect([may(), mandates.mayAlone("r1", "bot", "delete", "line_act")]).toEqual([true, false]);
    const told = log.events().length;
    blocked.add("r1");
    expect(may()).toBe(false);
    blocked.clear();
    permissions.set(MARCOS, new Set(["routines.create"]));
    expect(may()).toBe(false);
    expect([log.events().length, refused, waiting]).toEqual([told, [], []]);
  });

  it("says whether the turn's automation was given access, and records nothing", () => {
    const { mandates, log, refused, waiting, permissions } = setup();
    const gives = () => mandates.givesAccess(turn(), "create_bot");
    expect(gives()).toBe(false);
    mandates.give("r1", mandate({ classes: ["write"], outside: "wait" }), marcos);
    expect(gives()).toBe(false);
    mandates.give("r1", mandate({ classes: ["write", "grant-access"], outside: "wait" }), marcos);
    const told = log.events().length;
    expect(gives()).toBe(true);
    expect(mandates.givesAccess(turn("chat"), "create_bot"), "a turn with a person behind it has no mandate to give by").toBe(false);
    permissions.set(MARCOS, new Set(["routines.create"]));
    expect(gives()).toBe(false);
    expect([log.events().length, refused, waiting]).toEqual([told, [], []]);
  });

  it("is nothing when it cannot be told", () => {
    const { mandates } = setup({ authority: { item: () => { throw new Error("unreadable"); }, subjectOf: () => undefined, blocked: () => undefined } });
    expect(mandates.mayAlone("r1", "bot", "write", "line_act")).toBe(false);
  });
});

describe("a turn answering a link", () => {
  const linked = (classes: Array<"send-pay" | "write">, over: Partial<MandateDeps> = {}, responsible: string | undefined = MARCOS) => {
    const made = setup(over);
    made.mandates.registerLinkSource((at) => (at.threadId === "t1" ? { subject: { kind: "link", id: "l1" }, ...(responsible ? { responsible } : {}), classes } : undefined));
    return made;
  };

  // A conversation of a former reader of a link of the administration serves the link no longer (ADR 0038).
  it("is refused all the same and counts nothing on the link, where the conversation serves it no longer", () => {
    const { mandates, log } = setup();
    mandates.registerLinkSource(() => ({ subject: { kind: "link", id: "l1" }, classes: [], silent: true }));
    expect(mandates.ask(action("write"))).toMatchObject({ kind: "refuse", reason: "outside-link" });
    expect(mandates.unattended(turn())).not.toBeNull();
    expect(mandates.unattended(turn())).not.toHaveProperty("subject");
    expect(log.events()).toEqual([]);
  });

  it("may do a released class and nothing else, and never native work or giving access", () => {
    const { mandates, waiting } = linked(["write"]);
    expect(mandates.ask(action("write"))).toEqual({ kind: "allow" });
    for (const cls of ["send-pay", "delete", "grant-access", "native"] as const) expect(mandates.ask(action(cls)), cls).toMatchObject({ kind: "refuse", reason: "outside-link" });
    expect(waiting).toEqual([]);
    expect(mandates.nativeFree(turn())).toBe(false);
  });

  it("records each refusal against the link, without content", () => {
    const { mandates, log } = linked([]);
    mandates.ask(action("send-pay", { target: "boss@example.com" }));
    expect(log.events()).toMatchObject([{ type: "gate-refused", subject: { kind: "link", id: "l1" }, responsible: MARCOS, cls: "send-pay", reason: "outside-link" }]);
    expect(JSON.stringify(log.events())).not.toContain("example.com");
  });

  it("sends only while the bot does not always ask before sending", () => {
    expect(linked(["send-pay"]).mandates.ask(action("send-pay"))).toEqual({ kind: "allow" });
    expect(linked(["send-pay", "write"], { botAsksBeforeSending: () => true }).mandates.ask(action("send-pay"))).toMatchObject({ kind: "refuse", reason: "bot-rule" });
    expect(linked(["write"], { botAsksBeforeSending: () => true }).mandates.ask(action("write"))).toEqual({ kind: "allow" });
  });

  it("is refused once its owner may no longer let this bot act alone", () => {
    const { mandates, permissions } = linked(["write"]);
    permissions.set(MARCOS, new Set(["routines.create"]));
    expect(mandates.ask(action("write"))).toMatchObject({ kind: "refuse", reason: "responsible-lacks" });
    expect(linked(["write"], {}, "").mandates.ask(action("write"))).toMatchObject({ kind: "refuse", reason: "responsible-lacks" });
  });
});

describe("what the responsible may give", () => {
  it("offers waiting only where a run goes on after the answer: an agent from outside has none", () => {
    expect(setup().mandates.able("r1").wait).toBe(true);
    const outside = setup({ authority: { item: () => ({ id: "xa_1", name: "Desk", botId: "bot", createdBy: MARCOS, enabled: true }), subjectOf: (id) => ({ kind: "external-agent", id }), blocked: () => undefined } });
    expect(outside.mandates.able("xa_1").wait).toBe(false);
  });

  it("is what a messenger's link says itself, and nobody gives it another here", () => {
    const link = { id: "l1", name: "Office", botId: "bot", createdBy: MARCOS, enabled: true };
    let standing: { mandate: Mandate; by: string } | undefined = { mandate: mandate({ classes: ["write"], outside: "wait" }), by: MARCOS };
    const { mandates, turns } = setup({ standing: (id) => (id === "l1" ? standing : undefined), authority: { item: (id) => (id === "l1" ? link : undefined), subjectOf: (id) => ({ kind: "messenger", id }), blocked: () => undefined } });
    turns.set("contact", { automation: "l1" });
    const asks = (cls: ActionAsk["cls"]) => mandates.ask(action(cls, turn("contact")));
    expect(asks("write")).toEqual({ kind: "allow" });
    expect(asks("delete"), "nothing goes on after an answer, so it does not wait").toMatchObject({ kind: "refuse", reason: "outside-mandate" });
    expect(asks("native")).toMatchObject({ kind: "refuse", reason: "outside-mandate" });
    mandates.registerDemandSource((one) => (one.generation === "contact" ? { ids: ["d1"], person: null, stands: () => true, opensCard: () => false, held: () => {}, needsPerson: () => {}, alone: () => {}, closed: () => false } : undefined));
    expect(asks("delete"), "nor in a turn the server woke the bot for").toMatchObject({ kind: "refuse", reason: "outside-mandate" });
    expect(mandates.pendings()).toEqual([]);
    expect(mandates.able("l1").wait).toBe(false);
    expect(() => mandates.give("l1", mandate({ classes: ["delete"] }), marcos)).toThrow(/channel/i);
    standing = { mandate: mandate({ classes: ["write"] }), by: ANA };
    expect(asks("write"), "given by someone who no longer answers for it").toMatchObject({ kind: "refuse", reason: "outside-mandate" });
  });

  it("follows their permissions and the bot's rules", () => {
    const { mandates, permissions } = setup({ botAsksBeforeSending: () => true });
    expect(mandates.able("r1")).toMatchObject({ classes: true, native: true, botAsksFirst: true, wait: true, pages: false });
    permissions.set(MARCOS, new Set(["routines.create"]));
    expect(mandates.able("r1")).toMatchObject({ classes: false, native: false });
  });
});

describe("a turn the server woke a bot for (ADR 0036)", () => {
  /** Ana's demand `d1`: what `cards` names would have opened a card with her there. */
  function woken(over: { cards?: string[]; person?: string | null; stands?: () => boolean; ids?: string[]; automation?: string } = {}, at?: number) {
    const peers: string[] = [], f = setup({ peerRefused: (person, news) => { peers.push(`${person} ${news.peer} ${news.reason}`); } }, at), held: unknown[] = [], alone: string[] = [];
    for (const generation of ["w1", "w2", "w3"]) f.turns.set(generation, over.automation ? { automation: over.automation } : { askers: [ANA] });
    f.mandates.registerDemandSource((turn) => (turn.generation.startsWith("w") ? {
      ids: over.ids ?? ["d1"], person: over.person === undefined ? ANA : over.person, stands: over.stands ?? (() => true), opensCard: ({ tool }) => (over.cards ?? ["send_mail"]).includes(tool),
      held: (ids, person, tool) => { held.push([ids, person, tool]); }, needsPerson: () => {}, alone: () => { alone.push(turn.generation); }, closed: (id) => id === "gone",
    } : undefined));
    return { ...f, held, alone, peers };
  }
  const wake = (generation: string, more: Partial<ActionAsk> = {}) => action("send-pay", { generation, args: { to: "x@example.com", body: "the secret plan" }, ...more });

  it("has nobody in it, though a person asked, and does what would open no card with them there", () => {
    const { mandates, held } = woken();
    expect(mandates.unattended(turn("w1"))).toMatchObject({ responsible: ANA });
    expect(mandates.ask(wake("w1", { cls: "write", tool: "save" }))).toEqual({ kind: "allow" });
    expect(mandates.nativeFree(turn("w1")), "its engine runs at the bot's level").toBeNull();
    expect(held).toEqual([]);
  });

  it("tells whoever answers for its automation that it could not ask another agent once per demand, and not at each wake", () => {
    const over = { automation: "r1", ids: ["d1"] }, { mandates, peers } = woken(over);
    const refuse = (generation: string, ids: string[]) => { over.ids = ids; mandates.peerRefused(turn(generation), { id: "stock", name: "Stock" }, false); return peers.splice(0).length; };
    expect([refuse("w1", ["d1"]), refuse("w2", ["d1"]), refuse("w3", ["d1", "d2"])]).toEqual([1, 0, 1]);
    expect([refuse("w1", []), refuse("w2", [])], "none left: once for the automation").toEqual([1, 0]);
  });

  it("does nothing a mandate would have to free where no person is behind it, and says so each time", () => {
    const { mandates, held, alone } = woken({ person: null });
    for (const cls of ["native", "write"] as const) expect(mandates.ask(wake("w1", { cls, tool: "save" }))).toMatchObject({ kind: "refuse", reason: "unknown-mandate" });
    expect([mandates.nativeFree(turn("w1")), held, alone]).toEqual([false, [], ["w1", "w1"]]);
    const theirs = woken({ stands: () => false });
    expect(theirs.mandates.ask(wake("w1"))).toMatchObject({ kind: "refuse", reason: "responsible-lacks" });
    expect(theirs.alone, "someone is behind this one").toEqual([]);
  });

  it("refuses what would, keeps which it was without its arguments, and waits with no end", () => {
    vi.useFakeTimers();
    const { mandates, held, at, waiting, log } = woken();
    expect(mandates.ask(wake("w1"))).toMatchObject({ kind: "refuse", reason: "asks-first" });
    expect(held).toEqual([[["d1"], ANA, "send_mail"]]);
    expect(mandates.pendings()).toMatchObject([{ subject: { kind: "demand", id: "d1" }, responsible: ANA, state: "waiting", tool: "send_mail", target: "to: x@example.com" }]);
    expect(mandates.pendings()[0]).not.toHaveProperty("expiresAt");
    expect(readFileSync(join(folder, `pending-${at}.json`), "utf8")).not.toContain("secret plan");
    vi.advanceTimersByTime(90 * 24 * 60 * 60_000);
    expect(mandates.pendings()[0]!.state).toBe("waiting");
    expect([waiting, log.events()]).toEqual([[], []]);
  });

  it("lets a yes through once, for that action alone, also after a restart and in another conversation", () => {
    const first = woken();
    first.mandates.ask(wake("w1"));
    const f = woken({}, first.at), id = f.mandates.pendings()[0]!.id;
    expect(f.mandates.answer(id, true, MARCOS), "only who it waits for").toBe(false);
    expect(f.mandates.answer(id, true, ANA)).toBe(true);
    expect(f.mandates.ask(wake("w2", { args: { to: "x@example.com", body: "other words" } })), "other arguments ask again").toMatchObject({ kind: "refuse", reason: "asks-first" });
    expect(f.mandates.ask(wake("w2", { threadId: "t9" }))).toEqual({ kind: "allow" });
    expect(f.mandates.ask(wake("w2", { threadId: "t9", again: true })), "the same call, right before it goes").toEqual({ kind: "allow" });
    expect(f.mandates.ask(wake("w2", { threadId: "t9" }))).toMatchObject({ kind: "refuse", reason: "asks-first" });
  });

  it("keeps one question at a time, so a yes can only be for the one that was shown", () => {
    const { mandates } = woken({ cards: ["send_mail", "post"] });
    mandates.ask(wake("w1"));
    expect(mandates.ask(wake("w1", { tool: "post" }))).toMatchObject({ kind: "refuse", reason: "asks-first" });
    expect(mandates.pendings().map(({ tool }) => tool)).toEqual(["send_mail"]);
  });

  it("does not ask again after a no", () => {
    const { mandates } = woken();
    mandates.ask(wake("w1"));
    mandates.answer(mandates.pendings()[0]!.id, false, ANA);
    expect(mandates.ask(wake("w2"))).toMatchObject({ kind: "refuse", reason: "said-no" });
    expect(mandates.pendings()).toHaveLength(1);
  });

  it("counts what was taken away before it woke, and after a yes", () => {
    let stands = true;
    const { mandates } = woken({ stands: () => stands });
    mandates.ask(wake("w1"));
    mandates.answer(mandates.pendings()[0]!.id, true, ANA);
    stands = false;
    expect(mandates.ask(wake("w2"))).toMatchObject({ kind: "refuse", reason: "responsible-lacks" });
    expect(mandates.ask(wake("w2", { cls: "write", tool: "save" }))).toMatchObject({ kind: "refuse", reason: "responsible-lacks" });
    expect(mandates.nativeFree(turn("w2"))).toBe(false);
  });

  it("of an automation has its mandate and no more: outside it, refused or waiting as its author chose", () => {
    const { mandates } = woken({ automation: "r1", person: MARCOS });
    mandates.give("r1", mandate({ classes: ["write"] }), marcos);
    expect(mandates.ask(wake("w1", { cls: "write", tool: "save" }))).toEqual({ kind: "allow" });
    expect(mandates.ask(wake("w1"))).toMatchObject({ kind: "refuse", reason: "outside-mandate" });
    expect(mandates.pendings()).toEqual([]);
    mandates.give("r1", mandate({ classes: ["write"], outside: "wait" }), marcos);
    expect(mandates.ask(wake("w1"))).toMatchObject({ kind: "refuse", reason: "asks-first" });
    expect(mandates.pendings()).toMatchObject([{ responsible: MARCOS, subject: { kind: "demand", id: "d1" } }]);
    mandates.answer(mandates.pendings()[0]!.id, true, MARCOS);
    expect(mandates.ask(wake("w2"))).toEqual({ kind: "allow" });
  });

  it("drops the question of a demand that closed", () => {
    const first = woken({ ids: ["gone"] });
    first.mandates.ask(wake("w1"));
    const { mandates } = woken({}, first.at);
    mandates.ask(wake("w2"));
    expect(mandates.pendings().map(({ subject, state }) => [subject.id, state])).toEqual([["gone", "expired"], ["d1", "waiting"]]);
  });

  it("leaves a person's own turn as it was", () => {
    const { mandates } = woken();
    expect(mandates.unattended(turn("chat"))).toBeNull();
    expect(mandates.ask(action("send-pay", { generation: "chat" }))).toEqual({ kind: "not-unattended" });
  });

  it("waits for the link of a public page, and the yes publishes the copy that was saved", () => {
    const f = woken(), settled: unknown[] = [];
    f.permissions.get(ANA)!.add("publish.create");
    f.mandates.onPageSettled((...args) => settled.push(args));
    expect(f.mandates.askPage(turn("w1"), { person: ANA, source: "/x", roots: ["/"] })).toMatchObject({ kind: "outside", wait: true });
    f.mandates.waitForPage(turn("w1"), { pageId: "p", requestId: "r" }, "Prices", "asks-first");
    expect(f.held).toEqual([[["d1"], ANA, "publish_page"]]);
    f.mandates.answer(f.mandates.pendings()[0]!.id, true, ANA);
    expect(settled).toEqual([[{ pageId: "p", requestId: "r" }, ANA, true]]);
  });
});

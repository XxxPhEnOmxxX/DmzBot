// A mandate given by talking to the agent (2026-12-14-28): narrowing applies at once; widening takes the responsible's
// own turn in their private conversation, with nothing from outside in it, and then their own yes on a card.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

import type { Mandate } from "../../shared/mandate.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import type { OptionCardData } from "../../shared/wire.ts";
import type { RequestAuth } from "../request-auth.ts";
import { ownerTestSession } from "../testing/session.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import type { AutomationItem } from "./automation-authority.ts";
import { createAutomationLog } from "./automation-log.ts";
import { createMandate } from "./mandate.ts";
import { createMandateTool, type MandateToolDeps, type MandateTurn } from "./mandate-tool.ts";

const ANA = `p_${"a".repeat(22)}`, MARCOS = `p_${"m".repeat(22)}`;
const folder = mkdtempSync(join(tmpdir(), "dmz-mandate-tool-"));
afterAll(async () => { await removeTempDir(folder); });
let files = 0;

const NONE: Mandate = { classes: [], native: "refused", outside: "refuse" };
const SEND: Mandate = { ...NONE, classes: ["send-pay"] };
const session = (person: string): RequestAuth => ({ kind: "session", session: { ...ownerTestSession(), identityPerson: person } } as never);

function setup(over: Partial<MandateToolDeps> = {}) {
  const at = ++files;
  const items = new Map<string, AutomationItem>([["r1", { id: "r1", name: "Digest", botId: "bot", createdBy: MARCOS, enabled: true }]]);
  const permissions = new Map<string, Set<Permission>>([[MARCOS, new Set(["routines.create", "bots.trust"])], [ANA, new Set(["routines.create", "bots.trust"])]]);
  const mandates = createMandate({
    file: join(folder, `mandates-${at}.json`), pendingFile: join(folder, `pending-${at}.json`), log: createAutomationLog({ file: join(folder, `log-${at}.json`) }),
    authority: { item: (id) => items.get(id), subjectOf: (id) => (items.has(id) ? { kind: "routine", id } : undefined), blocked: () => undefined },
    turns: { automationOf: () => undefined, byAutomation: () => false, askersOf: () => [] },
    runOf: () => undefined, waitSetByPerson: () => false, botApiThread: () => false,
    permissionsOf: (key) => permissions.get(key) ?? null, ownerOf: () => null, ownAgent: () => false,
    botAsksBeforeSending: () => false, confined: () => false, resumable: () => true, refused: () => {}, waiting: () => {}, personId: (key) => key, audit: () => {},
    peersOf: () => [{ id: "stock", name: "Stock" }],
  });
  const messages: Array<{ id: string; card?: OptionCardData }> = [];
  const tool = createMandateTool({
    mandates, item: (id) => items.get(id), ownLineOf: () => MARCOS, askersOf: () => [MARCOS], privateTo: () => MARCOS, inRoom: () => false,
    readOutside: () => false, language: () => "en", personOf: (auth) => (auth.kind === "session" ? (auth.session as { identityPerson?: string }).identityPerson : undefined),
    store: {
      messagesFor: () => messages as never,
      appendMessage: (_thread, message) => { const row = { ...message, id: `m${messages.length + 1}` }; messages.push(row as never); return row as never; },
      patchMessage: (_thread, id, patch) => { Object.assign(messages.find((row) => row.id === id)!, patch); return undefined as never; },
    },
    ...over,
  });
  const answer = (behavior: string, who = session(MARCOS), requestId = messages.at(-1)!.card!.requestId!) => tool.answer({ threadId: "t1", requestId, behavior, auth: who });
  return { tool, mandates, items, permissions, messages, answer };
}
const turn = (more: Partial<MandateTurn> = {}): MandateTurn => ({ botId: "bot", threadId: "t1", generation: "g", actor: MARCOS, unattended: false, ...more });

describe("giving a class by conversation", () => {
  it("asks on the card before the automation may ask another agent, and names it", () => {
    const { tool, mandates, messages, answer } = setup({ nameOf: (id) => (id === "stock" ? "Stock" : undefined) });
    expect(tool.request(turn(), "r1", { ...NONE, mayAsk: [{ kind: "bot", id: "stock" }] })).toEqual({ is: "asks" });
    expect(messages.at(-1)!.card!.subtitle).toContain("Stock");
    expect(mandates.get("r1")).toBeUndefined();
    void answer("allow");
    expect(mandates.get("r1")?.mayAsk).toEqual([{ kind: "bot", id: "stock" }]);
  });

  it("changes nothing until the person says yes on the card, and applies once", () => {
    const { tool, mandates, messages, answer } = setup();
    expect(tool.request(turn(), "r1", SEND)).toEqual({ is: "asks" });
    expect(mandates.get("r1")).toBeUndefined();
    expect(messages.at(-1)!.card).toMatchObject({ options: ["Confirm", "Cancel"], fixedOptions: true, subtitle: expect.stringContaining("Digest") });
    expect(answer("allow")).toMatchObject({ status: 200 });
    expect(mandates.get("r1")).toEqual(SEND);
    mandates.give("r1", NONE, { person: MARCOS, unattended: false });
    expect(answer("allow")).toMatchObject({ status: 200, body: { alreadySettled: true } });
    expect(mandates.get("r1")).toEqual(NONE);
  });

  it("names on the card what widens, when the automation already had something", () => {
    const { tool, messages, answer } = setup();
    tool.request(turn(), "r1", { ...NONE, classes: ["send-pay"] });
    expect(messages.at(-1)!.card!.subtitle).not.toContain("New:");
    answer("allow");
    tool.request(turn(), "r1", { ...NONE, classes: ["send-pay", "delete"], native: "free" });
    expect(messages.at(-1)!.card!.subtitle).toContain("New: delete, run commands, change files and use the browser");
  });

  it("says on the card that deleting takes the data tables with it, while the server deletes them", () => {
    const subtitle = (classes: Mandate["classes"]) => {
      const { tool, messages } = setup();
      tool.request(turn(), "r1", { ...SEND, classes });
      return messages.at(-1)!.card!.subtitle;
    };
    expect(subtitle(["delete"])).toContain("Data tables");
    expect(subtitle(["send-pay"])).not.toContain("Data tables");
    vi.stubEnv("DMZ_DATA_CLEANUP", "off");
    expect(subtitle(["delete"])).not.toContain("Data tables");
    vi.unstubAllEnvs();
  });

  it("keeps the mandate on a no", () => {
    const { tool, mandates, answer, messages } = setup();
    tool.request(turn(), "r1", SEND);
    answer("deny");
    expect(mandates.get("r1")).toBeUndefined();
    expect(messages.at(-1)!.card).toMatchObject({ answered: "deny" });
  });

  it("takes the answer of nobody but who asked", () => {
    const { tool, mandates, answer } = setup();
    tool.request(turn(), "r1", SEND);
    expect(answer("allow", session(ANA))).toMatchObject({ status: 403 });
    expect(answer("allow", { kind: "turn" } as never)).toMatchObject({ status: 403 });
    expect(mandates.get("r1")).toBeUndefined();
  });

  it("applies nothing when the mandate changed while the card waited", () => {
    const { tool, mandates, answer, messages } = setup();
    tool.request(turn(), "r1", SEND);
    mandates.give("r1", { ...NONE, classes: ["delete"] }, { person: MARCOS, unattended: false });
    answer("allow");
    expect(mandates.get("r1")!.classes).toEqual(["delete"]);
    expect(messages.at(-1)!.card).toMatchObject({ expired: true });
  });

  it("applies nothing when the person lost the permission while the card waited", () => {
    const { tool, mandates, answer, permissions, messages } = setup();
    tool.request(turn(), "r1", SEND);
    permissions.set(MARCOS, new Set(["routines.create"]));
    answer("allow");
    expect(mandates.get("r1")).toBeUndefined();
    expect(messages.at(-1)!.card).toMatchObject({ expired: true });
  });

  it("retires the older card for the same automation", () => {
    const { tool, messages, answer } = setup();
    tool.request(turn(), "r1", SEND);
    const first = messages[0]!.card!.requestId!;
    tool.request(turn(), "r1", { ...NONE, classes: ["write"] });
    expect(messages[0]!.card).toMatchObject({ expired: true, options: [] });
    expect(answer("allow", session(MARCOS), first)).toMatchObject({ status: 200, body: { alreadySettled: true } });
  });

  it("leaves a card of another kind to whoever owns it", () => {
    const { tool, messages } = setup();
    messages.push({ id: "x", card: { requestId: "other", options: [], title: "t", subtitle: "s" } as never });
    expect(tool.answer({ threadId: "t1", requestId: "other", behavior: "allow", auth: session(MARCOS) })).toBeNull();
  });

  const refused: Array<[string, Partial<MandateTurn>, Partial<MandateToolDeps>]> = [
    ["a turn nobody watches", { unattended: true }, {}],
    ["handed-on work", {}, { ownLineOf: () => null }],
    ["a turn that joined two people's lines", {}, { askersOf: () => [MARCOS, ANA] }],
    ["another person's turn", { actor: ANA }, { ownLineOf: () => ANA, askersOf: () => [ANA], privateTo: () => ANA }],
    ["a conversation that is not private to them", {}, { privateTo: () => null }],
    ["a room", {}, { inRoom: () => true }],
    ["a turn that read outside content", {}, { readOutside: () => true }],
    ["a server that cannot tell what the turn read", {}, { readOutside: undefined }],
  ];
  it.each(refused)("is refused from %s", (_name, more, over) => {
    const { tool, mandates, messages } = setup(over);
    expect(() => tool.request(turn(more), "r1", SEND)).toThrow(expect.objectContaining({ status: 403 }));
    expect(messages).toEqual([]);
    expect(mandates.get("r1")).toBeUndefined();
  });

  it("is refused before any card when the person may not give it", () => {
    const { tool, permissions, messages } = setup();
    permissions.set(MARCOS, new Set(["routines.create"]));
    expect(() => tool.request(turn(), "r1", SEND)).toThrow(/bots\.trust/);
    expect(messages).toEqual([]);
  });

  it("asks a card to start waiting for approval", () => {
    const { tool, mandates } = setup();
    expect(tool.request(turn(), "r1", { ...NONE, outside: "wait" })).toEqual({ is: "asks" });
    expect(mandates.get("r1")).toBeUndefined();
  });
});

describe("narrowing by conversation", () => {
  const given = (over: Partial<MandateToolDeps> = {}) => {
    const made = setup(over);
    made.mandates.give("r1", { ...SEND, outside: "wait" }, { person: MARCOS, unattended: false });
    return made;
  };

  it("applies at once, from any turn of the responsible, also with nobody watching", () => {
    const { tool, mandates, messages } = given({ readOutside: undefined, privateTo: () => null, ownLineOf: () => null, askersOf: () => [] });
    expect(tool.request(turn({ unattended: true }), "r1", NONE)).toEqual({ is: "applied" });
    expect(mandates.get("r1")).toEqual(NONE);
    expect(messages).toEqual([]);
  });

  it("is still nobody else's", () => {
    const { tool } = given();
    expect(() => tool.request(turn({ actor: ANA }), "r1", NONE)).toThrow(expect.objectContaining({ status: 403 }));
    expect(() => tool.request(turn({ actor: undefined }), "r1", NONE)).toThrow(expect.objectContaining({ status: 403 }));
  });
});

describe("public pages by conversation", () => {
  const PAGES = [{ bot: "bot", source: "status", days: null }, { bot: "bot", source: "site", days: 7 }];
  const publisher = () => {
    const made = setup();
    made.permissions.get(MARCOS)!.add("publish.create");
    return made;
  };

  it("takes a card that names each page, for how long, and what goes public with it", () => {
    const { tool, mandates, messages, answer } = publisher();
    expect(tool.request(turn(), "r1", { ...NONE, publicPages: PAGES })).toEqual({ is: "asks" });
    const subtitle = messages.at(-1)!.card!.subtitle!;
    expect(subtitle).toContain(`"status" (no date)`);
    expect(subtitle).toContain(`"site" (7 days)`);
    expect(subtitle).toContain("including text read from outside");
    expect(mandates.get("r1")).toBeUndefined();
    answer("allow");
    expect(mandates.get("r1")).toEqual({ ...NONE, publicPages: PAGES });
  });

  it("is never added by a turn nobody watches, and is removed at once", () => {
    const { tool, mandates } = publisher();
    expect(() => tool.request(turn({ unattended: true }), "r1", { ...NONE, publicPages: PAGES })).toThrow(/responsible/);
    mandates.give("r1", { ...NONE, publicPages: PAGES }, { person: MARCOS, unattended: false });
    expect(tool.request(turn({ unattended: true }), "r1", NONE)).toEqual({ is: "applied" });
    expect(mandates.get("r1")).toEqual(NONE);
  });

  it("do not come back from a card asked before the person removed them", () => {
    const { tool, mandates, answer } = publisher();
    mandates.give("r1", { ...NONE, publicPages: PAGES }, { person: MARCOS, unattended: false });
    tool.request(turn(), "r1", { ...SEND, publicPages: PAGES });
    mandates.give("r1", NONE, { person: MARCOS, unattended: false });
    answer("allow");
    expect(mandates.get("r1")?.publicPages).toBeUndefined();
  });
});

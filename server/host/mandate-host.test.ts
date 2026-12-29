// The mandate as the server wires it: the records it reads to know whose a turn is, whose a bot is and what it may send.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import type { Permission } from "../../shared/identity/permissions.ts";
import { personKeyOf } from "../person-key.ts";
import type { BotRecord } from "../store.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { createAutomationAuthority, type AutomationItem } from "./automation-authority.ts";
import { createAutomationLog } from "./automation-log.ts";
import { createMandateHost, type MandateHostDeps } from "./mandate-host.ts";
import { createTurnActors } from "./turn-actor.ts";

const ANA = personKeyOf("ana");
const folder = mkdtempSync(join(tmpdir(), "dmz-mandate-host-"));
afterAll(async () => { await removeTempDir(folder); });
let dirs = 0;

const PERMISSIONS = new Set<Permission>(["routines.create", "webhooks.create", "mandate.own"]);

function setup(over: Partial<MandateHostDeps> = {}) {
  const items: AutomationItem[] = [{ id: "r1", name: "Mail", botId: "mine", createdBy: ANA, enabled: true }, { id: "ch_1", name: "Inbox", botId: "mine", createdBy: ANA, enabled: true }];
  const authority = createAutomationAuthority({ people: { permissionsOf: () => PERMISSIONS } });
  authority.register({ kind: "routine", list: () => items, pause: () => {}, resume: () => {}, cancelQueued: () => {}, runs: () => [] });
  const bots = new Map<string, BotRecord>([["mine", { id: "mine", name: "DmzBot", defaultBot: { person: ANA }, access: { everyone: "none", people: { [ANA]: "edit" } } } as never]]);
  const turns = createTurnActors({ lines: () => [{ id: "m", role: "user", via: "api" }], root: () => undefined, handedFor: () => undefined, runAuthor: () => ANA, runItem: () => "r1" });
  const tasks = new Map<string, unknown>([["api", { botApi: true }], ["api-owner", { botApi: true, botApiAsOwner: true }]]);
  const waits = new Set<string>();
  const log = createAutomationLog({ file: join(folder, `log-${++dirs}.json`) });
  const routines = new Map<string, unknown>();
  const mandates = createMandateHost({
    dataDir: mkdtempSync(join(folder, "data-")),
    store: { bot: (id) => bots.get(id) ?? null, botByThread: () => bots.get("mine") ?? null, taskByThread: (_bot, threadId) => tasks.get(threadId) as never, bots: () => [...bots.values()], inRoom: () => false },
    people: { permissionsOf: () => PERMISSIONS, byKey: () => ({ id: "ana-id" }) },
    authority, turns,
    runOf: (_thread, generation) => (generation.startsWith("run") || generation === "waited" ? generation : undefined),
    run: (id) => (id === "waited" && waits.has("waited") ? { waitSetBy: "person", target: "bot", botId: "bot", threadId: "t1" } : undefined),
    routine: (id) => routines.get(id) as never,
    denials: { log, refused: () => {}, waiting: () => {}, peerRefused: () => {} },
    audit: () => {},
    ...over,
  });
  return { mandates, turns, authority, items, bots, waits, routines };
}
const action = (threadId: string, generation: string, cls: "write" | "send-pay" = "write") => ({ botId: "mine", threadId, generation, cls, tool: "save" });

describe("the mandate as the server wires it", () => {
  it("never refuses a Bot API turn: it keeps its own fence, whether or not its key acts as the owner", () => {
    const { mandates, turns } = setup();
    for (const threadId of ["api", "api-owner"]) {
      turns.directTurn(threadId, "g", { generations: new Set(["g"]), messageId: "m" }, {});
      expect(turns.askersOf(threadId, "g")).toEqual([]);
      expect(mandates.ask(action(threadId, "g")), threadId).toEqual({ kind: "not-unattended" });
    }
  });

  it("refuses the same turn outside the Bot API, so the fence is what spares it", () => {
    const { mandates, turns } = setup();
    turns.directTurn("plain", "g", { generations: new Set(["g"]), messageId: "m" }, {});
    expect(mandates.ask(action("plain", "g"))).toMatchObject({ kind: "refuse", reason: "unknown-mandate" });
  });

  it("knows the automation behind a run and lets its owner's own DmzBot take classes", () => {
    const { mandates, turns } = setup();
    turns.directTurn("t", "run1", { generations: new Set(["run1"]), automationRunId: "run1" }, {});
    mandates.give("r1", { classes: ["write"], native: "refused", outside: "refuse" }, { person: ANA, unattended: false });
    expect(mandates.ask(action("t", "run1"))).toEqual({ kind: "allow" });
  });

  it("says each action it refused, by its tool alone, and none that it let through", () => {
    const refused: unknown[] = [];
    const { mandates, turns } = setup({ workRefused: ({ threadId, generation }, what) => { refused.push([threadId, generation, what]); } });
    turns.directTurn("t", "run1", { generations: new Set(["run1"]), automationRunId: "run1" }, {});
    mandates.give("r1", { classes: ["write"], native: "refused", outside: "refuse" }, { person: ANA, unattended: false });
    mandates.ask(action("t", "run1"));
    expect(refused).toEqual([]);
    mandates.ask({ ...action("t", "run1", "send-pay"), args: { to: "x@example.com" } });
    expect(refused).toEqual([["t", "run1", "save"]]);
  });

  it("keeps a send behind a bot that always asks first", () => {
    const { mandates, turns, bots } = setup();
    turns.directTurn("t", "run1", { generations: new Set(["run1"]), automationRunId: "run1" }, {});
    mandates.give("r1", { classes: ["send-pay"], native: "refused", outside: "refuse" }, { person: ANA, unattended: false });
    expect(mandates.ask(action("t", "run1", "send-pay"))).toEqual({ kind: "allow" });
    bots.set("mine", { ...bots.get("mine")!, outbound: { policy: "ask" } });
    expect(mandates.ask(action("t", "run1", "send-pay"))).toMatchObject({ reason: "bot-rule" });
  });

  it("leaves a wait a person set to their own rules, and holds a read-and-draft routine to its draft", () => {
    const { mandates, turns, waits, routines } = setup();
    waits.add("waited");
    expect(mandates.ask(action("t", "waited"))).toEqual({ kind: "not-unattended" });
    turns.directTurn("t", "run1", { generations: new Set(["run1"]), automationRunId: "run1" }, {});
    routines.set("r1", { access: "read-and-draft" });
    mandates.give("r1", { classes: ["write"], native: "refused", outside: "refuse" }, { person: ANA, unattended: false });
    expect(mandates.ask(action("t", "run1"))).toMatchObject({ kind: "refuse" });
  });

  it("forgets a deleted automation's mandate, and a gone channel's when the server starts", () => {
    const { mandates, authority, items } = setup();
    const full = { classes: ["write" as const], native: "refused" as const, outside: "refuse" as const };
    mandates.give("r1", full, { person: ANA, unattended: false });
    mandates.give("ch_1", full, { person: ANA, unattended: false });
    authority.removed("r1");
    expect(mandates.get("r1")).toBeUndefined();
    items.splice(1, 1);
    mandates.sweep();
    items.push({ id: "ch_1", name: "Inbox", botId: "mine", createdBy: ANA, enabled: true });
    expect(mandates.get("ch_1")).toBeUndefined();
  });
});

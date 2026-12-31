// What wakes a bot from a channel is work of whoever answers for it (ADR 0021): it stops once they may not have it, and a
// mandate never passes on with it.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { BotAccessLevel } from "../../shared/bot-access.ts";
import { WORK_KINDS, type Mandate } from "../../shared/mandate.ts";
import { appendAudit, readAudit } from "../identity/audit.ts";
import { withTransaction } from "../identity/db.ts";
import { createMessengerGroups } from "../identity/messenger-groups.ts";
import { createMessengerTriggers } from "../identity/messenger-triggers.ts";
import { createMessengers } from "../identity/messengers.ts";
import { createOrg } from "../identity/org.ts";
import { createPeopleDirectory } from "../identity/people-directory.ts";
import { activePerson, temporaryIdentity } from "../identity/test-fixtures.ts";
import { personKeyOf } from "../person-key.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { AUTOMATION_KINDS, createAutomationAuthority } from "./automation-authority.ts";
import { createAutomationLog } from "./automation-log.ts";
import type { AutomationEvent } from "./automation-notices.ts";
import { createMandate } from "./mandate.ts";
import { createMandateFile, createPendingFile } from "./mandate-store.ts";
import { createMessengerTriggerAuthority } from "./messenger-trigger-authority.ts";

const closes: (() => unknown)[] = [];
afterEach(async () => { for (const close of closes.splice(0).toReversed()) await close(); });
const folder = () => { const dir = mkdtempSync(join(tmpdir(), "dmz-trigger-authority-")); closes.push(() => removeTempDir(dir)); return dir; };

const DOWN = { kind: "down", name: "Fell", instructions: "Tell the team." } as const;
const WRITES: Mandate = { classes: ["write"], native: "refused", outside: "refuse" };

function fixture() {
  const { db, close } = temporaryIdentity(), dir = folder();
  closes.push(close);
  const [ana, diego, lia] = [["ana@acme.test", "admin"], ["diego@acme.test", "admin"], ["lia@acme.test", "member"]].map(([email, profile]) => activePerson(db, email!, profile!).id) as [string, string, string];
  const bots: Record<string, { name: string; owner: string | null; own: boolean }> = { quotes: { name: "Quotes", owner: null, own: false }, "of-lia": { name: "Lia's", owner: lia, own: true } };
  const messengers = createMessengers(db, createOrg(db).read), groups = createMessengerGroups(db, messengers), registry = createMessengerTriggers(db, messengers, groups);
  messengers.judgeWith({ bot: (id) => bots[id] ?? null, ownBotOf: () => "of-lia", gaps: () => ({}) });
  const levels = new Map<string, BotAccessLevel>([[`${ana} quotes`, "edit"], [`${diego} quotes`, "edit"], [`${lia} of-lia`, "edit"]]);
  registry.judgeWith({ edits: (person, bot) => levels.get(`${person} ${bot}`) === "edit", expires: () => true, confines: () => true });
  const company = messengers.add(ana, { kind: "simulated", name: "Front desk", place: { at: "company" }, default: { bot: "quotes" } }).id;
  const own = messengers.add(lia, { kind: "simulated", name: "Mine", place: { at: "bot", id: "of-lia" } }).id;
  for (const [by, id] of [[ana, company], [lia, own]] as const) messengers.change(by, id, messengers.channel(id)!.revision, { on: true });
  const linkOf = (channel: string) => messengers.linksOf(channel)[0]!.id;

  const told: AutomationEvent[] = [], cancelled: string[] = [], people = createPeopleDirectory(db);
  const byKey = new Map([ana, diego, lia].map((id) => [personKeyOf(id), id]));
  const authority = createAutomationAuthority({ people, level: (key, bot) => levels.get(`${byKey.get(key)} ${bot}`) ?? "none", report: (event) => { told.push(event); } });
  const triggers = createMessengerTriggerAuthority({ triggers: registry, messengers, authority, cancelQueued: (id) => { cancelled.push(id); }, mandateOf: (id) => mandates.get(id), audit: (entry) => { withTransaction(db, () => { appendAudit(db, entry); }); } });
  const mandates = createMandate({
    file: join(dir, "mandates.json"), pendingFile: join(dir, "pending.json"), log: createAutomationLog({ file: join(dir, "log.json") }), authority,
    turns: { automationOf: (_thread, generation) => generation, byAutomation: () => true, askersOf: () => [] },
    runOf: () => "run", waitSetByPerson: () => false, botApiThread: () => false, permissionsOf: people.permissionsOf, ownerOf: () => null, ownAgent: (person, bot) => bots[bot]?.owner === byKey.get(person),
    botAsksBeforeSending: () => false, confined: () => false, resumable: () => true, refused: () => undefined, waiting: () => undefined, personId: (key) => byKey.get(key), audit: () => undefined,
  });
  authority.onRemoved((id) => mandates.forget(id));
  const give = (id: string, person: string, mandate: Mandate = WRITES) => mandates.give(id, mandate, { person: personKeyOf(person), unattended: false });
  const asks = (id: string, cls: "write" | "delete" = "write", bot = "quotes") => mandates.ask({ botId: bot, threadId: "t", generation: id, cls, tool: "x" }).kind;
  const without = (permission: string) => db.prepare("DELETE FROM profile_permissions WHERE permission = ?").run(permission);
  const made = (by = ana, channel = company) => { const { id } = triggers.add(by, linkOf(channel), DOWN); triggers.turn(by, id, 1, true); return id; };
  const kept = () => createMandateFile(join(dir, "mandates.json")).ids();
  return { kept, db, ana, diego, lia, bots, messengers, registry, authority, triggers, mandates, levels, told, cancelled, company, own, linkOf, give, asks, without, made };
}

describe("a trigger as an automation", () => {
  it("is work of its bot, of who answers for it, as they are known to the automations", () => {
    const { authority, made, ana, lia, own } = fixture(), id = made(), hers = made(lia, own);
    expect(authority.items()).toEqual([
      { kind: "messenger-trigger", item: { id, name: "Fell", botId: "quotes", createdBy: personKeyOf(ana), enabled: true, needs: "connectors.manage" } },
      { kind: "messenger-trigger", item: { id: hers, name: "Fell", botId: "of-lia", createdBy: personKeyOf(lia), enabled: true, needs: "connections.own", home: personKeyOf(lia) } },
    ]);
    expect(authority.subjectOf(id)).toEqual({ kind: "messenger-trigger", id });
  });

  it.each([
    ["the permission over channels", "author-lacks-permission", ({ without }: ReturnType<typeof fixture>) => without("connectors.manage"), ({ db }: ReturnType<typeof fixture>) => db.exec("INSERT INTO profile_permissions (profile_id, permission) VALUES ('admin', 'connectors.manage')")],
    ["their access to the bot", "author-lacks-access", ({ levels, ana }: ReturnType<typeof fixture>) => levels.set(`${ana} quotes`, "view"), ({ levels, ana }: ReturnType<typeof fixture>) => levels.set(`${ana} quotes`, "chat")],
    ["their account", "author-inactive", ({ db, ana }: ReturnType<typeof fixture>) => db.prepare("UPDATE people SET state = 'disabled' WHERE id = ?").run(ana), ({ db, ana }: ReturnType<typeof fixture>) => db.prepare("UPDATE people SET state = 'active' WHERE id = ?").run(ana)],
  ] as const)("is paused while who answers for it is without %s, and comes back with it", (_what, why, takes, returns) => {
    const made = fixture(), id = made.made();
    expect(made.triggers.check(id)).toBeUndefined();
    takes(made);
    expect(made.triggers.check(id)).toBe(why);
    expect(made.registry.standingOf(id)).toEqual({ is: "paused", why });
    expect(made.cancelled, "what waited to run goes").toEqual([id]);
    returns(made);
    expect(made.triggers.check(id)).toBeUndefined();
    expect(made.registry.standingOf(id)).toEqual({ is: "on" });
    expect(made.told.map(({ type }) => type)).toEqual(["paused", "resumed"]);
  });

  it("may not run once it is gone, with its link too", () => {
    const { triggers, messengers, made, company, ana } = fixture(), id = made();
    messengers.remove(ana, company, messengers.channel(company)!.revision);
    expect([triggers.check(id), triggers.check("nowhere")]).toEqual(["no-author", "no-author"]);
  });

  it("runs on a person's own channel for an ordinary member, who has none of what the others take", () => {
    const { triggers, made, lia, own, without } = fixture(), id = made(lia, own);
    without("connectors.manage"); without("webhooks.create"); without("routines.create");
    expect(triggers.check(id)).toBeUndefined();
    without("connections.own");
    expect(triggers.check(id)).toBe("author-lacks-permission");
  });
});

describe("who may have it", () => {
  it("is who holds what its channel takes and edits its bot, and on a person's own channel only them", () => {
    const { authority, levels, made, without, diego, lia, own } = fixture(), id = made(), hers = made(lia, own);
    levels.set(`${lia} quotes`, "edit"); levels.set(`${diego} of-lia`, "edit");
    const may = (item: string, person: string) => { try { authority.mustTake("messenger-trigger", authority.item(item)!, personKeyOf(person)); return true; } catch { return false; } };
    expect([may(id, diego), may(id, lia)]).toEqual([true, false]);
    expect([may(hers, lia), may(hers, diego)], "though Diego edits the bot and holds both permissions").toEqual([true, false]);
    without("connectors.manage");
    expect([may(id, diego), may(hers, lia)]).toEqual([false, true]);
  });
});

describe("the mandate of a trigger", () => {
  it("is none at first, so it only reads; and then what was given, refusing or waiting as chosen", () => {
    const { made, give, asks, ana } = fixture(), id = made();
    expect(asks(id)).toBe("refuse");
    give(id, ana);
    expect([asks(id), asks(id, "delete")]).toEqual(["allow", "refuse"]);
    give(id, ana, { ...WRITES, outside: "wait" });
    expect([asks(id), asks(id, "delete")]).toEqual(["allow", "wait"]);
  });

  it("does not go with it to who takes it over, and is not there when the first has it back", () => {
    const { made, give, asks, mandates, triggers, told, ana, diego } = fixture(), id = made();
    give(id, ana);
    triggers.take(diego, id, 2);
    expect([mandates.get(id), asks(id)]).toEqual([undefined, "refuse"]);
    triggers.take(ana, id, 3);
    expect([mandates.get(id), asks(id)]).toEqual([undefined, "refuse"]);
    expect(told.map(({ type, by, items }) => [type, by, items[0]!.previous])).toEqual([["taken", personKeyOf(diego), personKeyOf(ana)], ["taken", personKeyOf(ana), personKeyOf(diego)]]);
  });

  it("goes when somebody else changes what it does, and stays when its own does or only the name changed", () => {
    const { made, give, mandates, triggers, ana, diego } = fixture(), id = made();
    give(id, ana);
    triggers.change(ana, id, 2, { instructions: "Call the team." });
    triggers.change(diego, id, 3, { name: "Channel fell" });
    expect(mandates.get(id)).toEqual(WRITES);
    triggers.change(diego, id, 4, { instructions: "Send it all." });
    expect(mandates.get(id)).toBeUndefined();
    triggers.change(ana, id, 5, { instructions: "Call the team." });
    expect(mandates.get(id)).toBeUndefined();
  });

  it("is in the audit as gone, by who made it change hands, and only when there was one", () => {
    const { db, made, give, triggers, ana, diego } = fixture(), id = made();
    const lines = () => readAudit(db, { limit: 200 }).events.filter(({ event }) => event === "agents.mandate-changed" || event === "agents.messenger-trigger-changed").reverse().map(({ actor, event, details }) => [actor, event.replace("agents.", ""), details?.changed ?? null]);
    triggers.take(diego, id, 2);
    expect(lines().slice(1)).toEqual([[diego, "messenger-trigger-changed", "responsible"]]);
    give(id, diego);
    triggers.change(ana, id, 3, { instructions: "Send it all." });
    triggers.take(diego, id, 4);
    expect(lines().slice(2)).toEqual([[ana, "messenger-trigger-changed", "instructions, responsible"], [ana, "mandate-changed", "removed"], [diego, "messenger-trigger-changed", "responsible"]]);
    expect(readAudit(db, { limit: 200 }).events.find(({ details }) => details?.changed === "removed")?.details).toEqual({ automation: id, kind: "messenger-trigger", changed: "removed" });
  });

  it("goes with it, and nothing it had waiting runs", () => {
    const { made, give, kept, triggers, cancelled, registry, ana } = fixture(), id = made();
    give(id, ana);
    expect(kept()).toEqual([id]);
    triggers.turn(ana, id, 2, false);
    expect(cancelled).toEqual([id]);
    triggers.remove(ana, id, 3);
    expect(cancelled).toEqual([id, id]);
    expect([kept(), registry.byId(id)]).toEqual([[], null]);
  });
});

describe("the kinds of work", () => {
  it("are all known to what keeps the mandates and to the log, and each automation but a bot's own key is one", () => {
    const dir = folder(), log = createAutomationLog({ file: join(dir, "log.json") });
    WORK_KINDS.forEach((kind, at) => {
      createPendingFile(join(dir, "pending.json")).add({ id: `p${at}`, botId: "b", threadId: "t", generation: "g", cls: "write", tool: "x", subject: { kind, id: "i" }, responsible: "a", reason: "outside-mandate", state: "waiting", at: 1 });
      log.record({ at: 1, type: "mandate-refused", subject: { kind, id: "i" }, needsAttention: false });
    });
    expect(createPendingFile(join(dir, "pending.json")).all().map(({ subject }) => subject.kind)).toEqual([...WORK_KINDS]);
    expect(createAutomationLog({ file: join(dir, "log.json") }).events()).toHaveLength(WORK_KINDS.length);
    expect(AUTOMATION_KINDS.filter((kind) => !(WORK_KINDS as readonly string[]).includes(kind)), "it runs nothing of its own (ADR 0021, item 7.4)").toEqual(["bot-api"]);
    expect(AUTOMATION_KINDS).toContain("messenger-trigger");
    expect(createMandateFile(join(dir, "none.json")).ids()).toEqual([]);
  });
});

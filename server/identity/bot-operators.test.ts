import type { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";

import { botOperator, personOperator } from "../../shared/bot-operators.ts";
import { readAudit } from "./audit.ts";
import { createBotOperators, type OperatorFacts } from "./bot-operators.ts";
import { openIdentityDb } from "./db.ts";
import { temporaryIdentity } from "./test-fixtures.ts";

const closes: (() => void)[] = [];
afterEach(() => {
  for (const close of closes.splice(0)) close();
  vi.restoreAllMocks();
});

const ANA = personOperator("p_ana"), BIA = personOperator("p_bia"), HELPER = botOperator("helper");

function fixture() {
  const { db, close } = temporaryIdentity();
  closes.push(close);
  const active = new Set(["p_ana", "p_bia"]), links = new Set(["helper>shared"]);
  const bots: Record<string, { name: string; personal: boolean }> = { shared: { name: "Orders", personal: false }, helper: { name: "Helper", personal: false }, own: { name: "Mine", personal: true } };
  const facts: OperatorFacts = { bot: (id) => bots[id] ?? null, person: (key) => ["p_ana", "p_bia"].includes(key) ? { id: key.slice(2), active: active.has(key) } : null, connected: (from, to) => links.has(`${from}>${to}`) };
  const operators = createBotOperators(db, () => 42);
  operators.judgeWith(facts);
  const audited = () => readAudit(db, { limit: 50 }).events.map((line) => [line.event, line.actor, line.target, line.details]);
  return { db, operators, active, links, bots, audited };
}

describe("who operates a bot", () => {
  it("is nobody until granted, and then only who was granted, on that bot", () => {
    const { operators } = fixture();
    expect(operators.isOperator("shared", ANA)).toBe(false);
    expect(operators.setOperators("shared", [ANA, HELPER], "admin")).toEqual({ ok: true });
    expect([ANA, HELPER, BIA].map((who) => operators.isOperator("shared", who))).toEqual([true, true, false]);
    expect(operators.isOperator("helper", ANA)).toBe(false);
    expect(operators.setOperators("shared", [HELPER], "admin")).toEqual({ ok: true });
    expect(operators.isOperator("shared", ANA)).toBe(false);
  });

  it("stops counting with the account disabled, the link undone or the bot gone, with nothing written", () => {
    const { operators, active, links, bots } = fixture();
    operators.setOperators("shared", [ANA, HELPER], "admin");
    active.delete("p_ana");
    links.clear();
    expect([ANA, HELPER].map((who) => operators.isOperator("shared", who))).toEqual([false, false]);
    expect(operators.list("shared")).toEqual([{ key: HELPER, active: false }, { key: ANA, active: false }]);
    active.add("p_ana");
    expect(operators.isOperator("shared", ANA)).toBe(true);
    delete bots.shared;
    expect(operators.isOperator("shared", ANA)).toBe(false);
  });

  it("never stands on a person's own bot, not even one that became personal", () => {
    const { operators, bots } = fixture();
    expect(operators.setOperators("own", [ANA], "admin")).toEqual({ ok: false, reason: "personal" });
    operators.setOperators("shared", [ANA], "admin");
    bots.shared!.personal = true;
    expect(operators.isOperator("shared", ANA)).toBe(false);
  });

  it("refuses a bot without an active link, the bot itself, a person without an active account and a bot that is not there, and writes nothing", () => {
    const { operators, links, active, audited } = fixture();
    links.clear();
    active.delete("p_bia");
    for (const who of [HELPER, botOperator("shared"), BIA, personOperator("p_nobody")]) {
      expect(operators.setOperators("shared", [ANA, who], "admin"), who).toEqual({ ok: false, reason: "unknown", who });
    }
    expect(operators.setOperators("nowhere", [ANA], "admin")).toEqual({ ok: false, reason: "no-bot" });
    expect(operators.isOperator("shared", ANA)).toBe(false);
    expect(audited()).toEqual([]);
  });

  it("keeps an operator who stopped counting when someone else is added", () => {
    const { operators, active } = fixture();
    operators.setOperators("shared", [ANA], "admin");
    active.delete("p_ana");
    expect(operators.setOperators("shared", [ANA, BIA], "admin")).toEqual({ ok: true });
    expect(operators.list("shared").map((one) => one.key)).toEqual([ANA, BIA]);
  });

  it("records each change once, with who made it, the bot and the operator", () => {
    const { operators, audited } = fixture();
    operators.setOperators("shared", [ANA, HELPER], "admin");
    operators.setOperators("shared", [ANA, HELPER], "other");
    operators.setOperators("shared", [HELPER], "other");
    expect(audited()).toEqual([
      ["agents.operator-revoked", "other", "ana", { bot: "Orders", botId: "shared", scope: "person" }],
      ["agents.operator-granted", "admin", "helper", { bot: "Orders", botId: "shared", scope: "bot", name: "Helper" }],
      ["agents.operator-granted", "admin", "ana", { bot: "Orders", botId: "shared", scope: "person" }],
    ]);
  });

  it("grants nothing when the record cannot be written, and withdraws nothing either", () => {
    const { db, operators } = fixture();
    operators.setOperators("shared", [ANA], "admin");
    db.exec("CREATE TRIGGER no_audit BEFORE INSERT ON audit BEGIN SELECT RAISE(ABORT, 'no record'); END");
    expect(() => operators.setOperators("shared", [BIA], "admin")).toThrow("no record");
    expect([ANA, BIA].map((who) => operators.isOperator("shared", who))).toEqual([true, false]);
  });

  it("records each line an operator reads, whose it is, and what they are; a failure is the caller's to hear", () => {
    const { db, operators, audited } = fixture();
    operators.recordUse("shared", ANA, { id: "l1", origin: "person", ref: "p_bia" }, "read");
    operators.recordUse("shared", HELPER, { id: "l2", origin: "item", ref: null }, "read");
    expect(audited()).toEqual([
      ["agents.line-read", "system", null, { bot: "Orders", botId: "shared", scope: "bot", name: "Helper", line: "l2", origin: "item" }],
      ["agents.line-read", "ana", "bia", { bot: "Orders", botId: "shared", scope: "person", line: "l1", origin: "person" }],
    ]);
    db.exec("CREATE TRIGGER no_audit BEFORE INSERT ON audit BEGIN SELECT RAISE(ABORT, 'no record'); END");
    expect(() => operators.recordUse("shared", ANA, { id: "l1", origin: "item", ref: null }, "read")).toThrow("no record");
  });

  it("goes with a deleted bot, as the operated and as the operator", () => {
    const { operators, links, audited } = fixture();
    links.add("shared>helper");
    operators.setOperators("shared", [HELPER], "admin");
    operators.setOperators("helper", [ANA, botOperator("shared")], "admin");
    operators.botGone("shared", "Orders");
    expect(operators.list("shared")).toEqual([]);
    expect(operators.list("helper").map((one) => one.key)).toEqual([ANA]);
    expect(audited().slice(0, 2)).toEqual(expect.arrayContaining([
      ["agents.operator-revoked", "system", "helper", { bot: "Orders", botId: "shared", scope: "bot", name: "Helper" }],
      ["agents.operator-revoked", "system", "shared", { bot: "Helper", botId: "helper", scope: "bot", name: "Orders" }],
    ]));
  });

  it("says no when it cannot tell: before the server says who is who, or when the table cannot be read", () => {
    const { db, close } = temporaryIdentity();
    closes.push(close);
    expect(createBotOperators(db).isOperator("shared", ANA)).toBe(false);
    const other = fixture();
    other.operators.setOperators("shared", [ANA], "admin");
    other.db.exec("DROP TABLE bot_operators");
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(other.operators.isOperator("shared", ANA)).toBe(false);
    expect(said).toHaveBeenCalled();
  });
});

describe("bot_operators, schema 8", () => {
  it("is added empty to a file at schema 7", async () => {
    const { mkdtempSync, rmSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const dir = mkdtempSync(join(tmpdir(), "dmz-operators-"));
    closes.push(() => rmSync(dir, { recursive: true, force: true }));
    const old = openIdentityDb(dir);
    old.exec("DROP TABLE bot_operators; PRAGMA user_version = 7");
    old.close();
    const db: DatabaseSync = openIdentityDb(dir);
    closes.unshift(() => db.close());
    expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 11 });
    expect(db.prepare("SELECT count(*) AS n FROM bot_operators").get()!.n).toBe(0);
  });
});

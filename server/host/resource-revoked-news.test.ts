// A resource taken from a bot is told in Automations (2026-12-13-12, F6): one line per automation and resource, without
// content, whether the release was withdrawn, the server removed or the app disconnected.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";

import { appResource, botTarget, mcpResource } from "../../shared/resource-grants.ts";
import { createResourceGrants } from "../identity/resource-grants.ts";
import { temporaryIdentity } from "../identity/test-fixtures.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import type { AutomationItem, AutomationKind } from "./automation-authority.ts";
import { createAutomationLog } from "./automation-log.ts";
import { watchResourceRevocations } from "./resource-revoked-news.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-revoked-"));
const closes: (() => void)[] = [];
afterEach(() => { for (const close of closes.splice(0)) close(); });
afterAll(async () => { await removeTempDir(folder); });
let files = 0;

type Bot = { id: string; mcpServers?: string[]; connectorTools?: Record<string, unknown> };
const item = (id: string, botId: string, more: Partial<AutomationItem> = {}): AutomationItem => ({ id, name: `private ${id}`, botId, createdBy: "key-ana", enabled: true, ...more });

function fixture() {
  const { db, close } = temporaryIdentity();
  closes.push(close);
  const grants = createResourceGrants(db);
  const path = join(folder, `log-${++files}.json`);
  const log = createAutomationLog({ file: path });
  const bots: Bot[] = [{ id: "kiwi" }, { id: "fig" }, { id: "off", mcpServers: ["other"], connectorTools: {} }];
  const items: { kind: AutomationKind; item: AutomationItem }[] = [
    { kind: "routine", item: item("r-kiwi", "kiwi") },
    { kind: "webhook", item: item("w-fig", "fig") },
    { kind: "app", item: item("a-off", "off") },
    { kind: "channel", item: item("c-both", "kiwi", { botIds: ["kiwi"], botGroups: [["fig"]], createdBy: undefined }) },
  ];
  let at = 100;
  watchResourceRevocations({ grants, items: () => items, bot: (id) => bots.find((bot) => bot.id === id), log, now: () => ++at });
  const lines = () => log.events().map((line) => [line.subject.id, line.source, line.reason, line.count]).sort();
  return { grants, log, path, lines };
}

const erp = mcpResource("erp");

describe("a resource taken from a bot", () => {
  it("is one line for each automation of the bots that had it on, with the resource and no content", () => {
    const t = fixture();
    t.grants.grant(erp, "all", "cli");
    expect(t.lines()).toEqual([]);
    t.grants.setTargets(erp, [], "cli");
    expect(t.lines()).toEqual([["c-both", "mcp:erp", "release-withdrawn", 1], ["r-kiwi", "mcp:erp", "release-withdrawn", 1], ["w-fig", "mcp:erp", "release-withdrawn", 1]]);
    const line = t.log.events().find((one) => one.subject.id === "r-kiwi")!;
    expect(line).toMatchObject({ type: "resource-revoked", subject: { kind: "routine", id: "r-kiwi" }, responsible: "key-ana", needsAttention: true });
    expect(JSON.stringify(t.log.events())).not.toContain("private");
  });

  it("says nothing for a bot that keeps it, and only of the bot it was taken from", () => {
    const t = fixture();
    t.grants.setTargets(erp, [botTarget("kiwi"), botTarget("fig")], "cli");
    // Every bot: the two lose their own grant and keep the resource.
    t.grants.setTargets(erp, ["all"], "cli");
    expect(t.lines()).toEqual([]);
    t.grants.setTargets(erp, [botTarget("kiwi")], "cli");
    expect(t.lines().map(([id]) => id)).toEqual(["c-both", "w-fig"]);
  });

  it("is told when the server is removed or the app disconnected, and not when the bot is deleted", () => {
    const t = fixture();
    t.grants.grant(erp, botTarget("kiwi"), "cli");
    t.grants.grant(appResource("gmail"), botTarget("fig"), "cli");
    t.grants.grant(mcpResource("crm"), botTarget("kiwi"), "cli");
    t.grants.forgetResource(erp, "system");
    t.grants.forgetResource(appResource("gmail"), "cli");
    t.grants.forgetBot("kiwi", "cli");
    expect(t.lines()).toEqual([
      ["c-both", "app:gmail", "resource-removed", 1], ["c-both", "mcp:erp", "resource-removed", 1],
      ["r-kiwi", "mcp:erp", "resource-removed", 1], ["w-fig", "app:gmail", "resource-removed", 1],
    ]);
  });

  it("adds to the same line instead of repeating it, also after a restart", () => {
    const t = fixture();
    t.grants.grant(erp, botTarget("fig"), "cli");
    t.grants.setTargets(erp, [], "cli");
    t.grants.setTargets(erp, [], "cli");
    expect(createAutomationLog({ file: t.path }).events()).toHaveLength(2);
    t.grants.grant(erp, botTarget("fig"), "cli");
    t.grants.forgetResource(erp, "system");
    expect(t.lines()).toEqual([["c-both", "mcp:erp", "resource-removed", 2], ["w-fig", "mcp:erp", "resource-removed", 2]]);
    expect(createAutomationLog({ file: t.path }).events()).toHaveLength(2);
  });
});

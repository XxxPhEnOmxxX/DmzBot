// Who puts something in a bot's `connections` (2026-12-27-89). Security invariant: every way in asks server/host/may-connect.ts
// of each item, or only passes on what the bot it comes from has. A new way in says here which of the two it is.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ROOT = new URL("../../", import.meta.url);

/** `asks`: it calls the rule itself. The others say why they need not. */
const WRITERS: Record<string, { writes: number; asks?: string; why?: string }> = {
  "server/routes/bots-create.ts": { writes: 1, asks: "connectAllowed(" },
  "server/studio/connection-operations.ts": { writes: 2, asks: "mayConnect(" },
  "server/team-backup-connections.ts": { writes: 1, asks: "connectAllowed(" },
  "server/team-setup-requests.ts": { writes: 1, asks: "this.options.born?.(" },
  "server/bot-copy.ts": { writes: 1, why: "a copy has what the bot it is of has, less its computer without bots.trust" },
  "server/default-bot.ts": { writes: 1, why: "a person's own DmzBot starts with the organization's model, less what who manages it closed (bot-models.ts, P9)" },
  "server/drivers/agents-group-tool.ts": { writes: 1, why: "not the store's createBot: what was asked, on its way to the create-bot route, where born-host.ts decides" },
  "server/headless/team-apply.ts": { writes: 1, why: "the team's file as it is written from the bots here, not a bot" },
  "server/package-export.ts": { writes: 2, why: "another thing by that name: the servers a package's bots need, not a bot" },
};

const WRITES = [
  /\.connections\s*=(?![=>])/g,
  /\b(?:patchBot|createBot)\((?:[^;](?!\b(?:patchBot|createBot)\())*?\bconnections\b\s*[:,}]/g,
  /(?:ConnectionPatch|Partial<BotRecord>)\s*=\s*\{[^;}]*\bconnections\b/g,
];
const writesIn = (source: string) => WRITES.reduce((sum, one) => sum + [...source.matchAll(one)].length, 0);

/** An object with `connections` that is kept or given back, under whatever name: it reaches a bot by a later call the
 * patterns above cannot follow. Counted only where bots are handled. */
const CARRIED = /(?:(?<![=!<>])=(?![=>])|\breturn\b|\.\.\.\(|\?)\s*\(?\{[^;{}]*?(?<![.\w"'`-])connections\b(?=\s*[:,}])/g;
const HANDLES_BOTS = /\bBotRecord\b|\b(?:patchBot|createBot)\(/;
const carriedIn = (source: string) => [...source.matchAll(CARRIED)].length;

const CARRIERS: Record<string, { count: number; why: string }> = {
  "server/avatar-image.ts": { count: 1, why: "another thing by that name: whether the image providers are set up" },
  "server/bot-copy.ts": { count: 1, why: "the table of what a copy does with each field, not a value" },
  "server/bot-models.ts": { count: 2, why: "the list a model asks for: it reaches a bot through the rule, at creation" },
  "server/chat-apps-mcp.ts": { count: 1, why: "another thing by that name: the connections of the chat apps" },
  "server/drivers/agents-call.ts": { count: 1, why: "what create_bot asked, sent to the route, where born-host.ts decides" },
  "server/host/bot-floor.ts": { count: 1, why: "a refusal that names the field, not a list" },
  "server/index.ts": { count: 1, why: "what create_bot asked, passed on to the team setup, where born-host.ts decides" },
  "server/package-import.ts": { count: 2, why: "another thing by that name: the servers a package's bots need" },
  "server/store.ts": { count: 1, why: "createBot keeps the list its caller passed, and the callers are the writers above" },
  "server/stored-limits.ts": { count: 1, why: "what was on disk is read back, keeping only the known ids" },
  "server/studio/connection-operations.ts": { count: 3, why: "what is kept to undo a change and the patches that pass the rule, above" },
  "server/team-setup-requests.ts": { count: 2, why: "what was asked, kept on the request, and what born-host.ts allowed of it, which alone reaches the bot" },
  "server/team-backup-fields.ts": { count: 1, why: "the table of what a restore does with each field, not a value" },
  "server/team-backup.ts": { count: 1, why: "the backup's file, written from the bot, not a bot" },
};

const serverSources = () => execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "server"], { cwd: ROOT, encoding: "utf8" }).split("\n")
  .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts") && !file.startsWith("server/testing/"))
  .map((file) => [file, readFileSync(new URL(file, ROOT), "utf8")] as const);

describe("who writes what is connected to a bot", () => {
  it("knows a write when it sees one", () => {
    expect(writesIn("patch.connections = connected;")).toBe(1);
    expect(writesIn("store.patchBot(id, { name, connections: listed });")).toBe(1);
    expect(writesIn("store.createBot({ name, connections }, {});")).toBe(1);
    expect(writesIn("const patch: Partial<BotRecord> = { connections: all };")).toBe(1);
    expect(writesIn("if (bot.connections === undefined) return connectionsOf(bot); const { connections } = file;")).toBe(0);
  });

  it("knows one carried under another name", () => {
    expect(carriedIn("const extra = { connections: list };\nstore.patchBot(id, extra);")).toBe(1);
    expect(carriedIn("const more = { name, connections };\nObject.assign(bot, more);")).toBe(1);
    expect(carriedIn("return { connections };")).toBe(1);
    expect(carriedIn("const { connections } = file; if (a === b) use({ connections: c });")).toBe(0);
  });

  it("is only the files listed, each through the rule or with its reason", () => {
    const sources = serverSources();
    expect(Object.fromEntries(sources.map(([file, source]) => [file, writesIn(source)] as const).filter(([, writes]) => writes > 0)), "connect through may-connect.ts")
      .toEqual(Object.fromEntries(Object.entries(WRITERS).map(([file, { writes }]) => [file, writes])));
    for (const [file, { asks, why }] of Object.entries(WRITERS)) {
      if (asks) expect(sources.find(([name]) => name === file)![1], file).toContain(asks);
      else expect(why, file).toBeTruthy();
    }
  });

  it("is carried only where the list says", () => {
    const carried = Object.fromEntries(serverSources().filter(([, source]) => HANDLES_BOTS.test(source))
      .map(([file, source]) => [file, carriedIn(source)] as const).filter(([, count]) => count > 0));
    expect(carried, "a new one says here why it gives a bot nothing it was not given").toEqual(Object.fromEntries(Object.entries(CARRIERS).map(([file, { count }]) => [file, count])));
    for (const [file, { why }] of Object.entries(CARRIERS)) expect(why, file).toBeTruthy();
  });
});

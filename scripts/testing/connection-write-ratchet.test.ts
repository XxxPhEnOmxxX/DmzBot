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
  "server/bot-copy.ts": { writes: 1, why: "a copy has what the bot it is of has, less its computer without bots.trust" },
  "server/default-bot.ts": { writes: 1, why: "a person's own DmzBot starts with the organization's model, less what who manages it closed (bot-models.ts, P9)" },
  "server/headless/team-apply.ts": { writes: 1, why: "the team's file as it is written from the bots here, not a bot" },
  "server/package-export.ts": { writes: 2, why: "another thing by that name: the servers a package's bots need, not a bot" },
};

const WRITES = [
  /\.connections\s*=(?![=>])/g,
  /\b(?:patchBot|createBot)\((?:[^;](?!\b(?:patchBot|createBot)\())*?\bconnections\b\s*[:,}]/g,
  /(?:ConnectionPatch|Partial<BotRecord>)\s*=\s*\{[^;}]*\bconnections\b/g,
];
const writesIn = (source: string) => WRITES.reduce((sum, one) => sum + [...source.matchAll(one)].length, 0);

describe("who writes what is connected to a bot", () => {
  it("knows a write when it sees one", () => {
    expect(writesIn("patch.connections = connected;")).toBe(1);
    expect(writesIn("store.patchBot(id, { name, connections: listed });")).toBe(1);
    expect(writesIn("store.createBot({ name, connections }, {});")).toBe(1);
    expect(writesIn("const patch: Partial<BotRecord> = { connections: all };")).toBe(1);
    expect(writesIn("if (bot.connections === undefined) return connectionsOf(bot); const { connections } = file;")).toBe(0);
  });

  it("is only the files listed, each through the rule or with its reason", () => {
    const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "server"], { cwd: ROOT, encoding: "utf8" }).split("\n")
      .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts") && !file.startsWith("server/testing/"));
    const sources = files.map((file) => [file, readFileSync(new URL(file, ROOT), "utf8")] as const);
    expect(Object.fromEntries(sources.map(([file, source]) => [file, writesIn(source)] as const).filter(([, writes]) => writes > 0)), "connect through may-connect.ts")
      .toEqual(Object.fromEntries(Object.entries(WRITERS).map(([file, { writes }]) => [file, writes])));
    for (const [file, { asks, why }] of Object.entries(WRITERS)) {
      if (asks) expect(sources.find(([name]) => name === file)![1], file).toContain(asks);
      else expect(why, file).toBeTruthy();
    }
  });
});

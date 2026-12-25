import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, expect, it } from "vitest";

import { botTarget, mcpResource } from "../../shared/resource-grants.ts";
import { openIdentityDb } from "../identity/db.ts";
import { createResourceGrants } from "../identity/resource-grants.ts";
import { mcpCutTakesEffect, mcpSectionChanged, watchMcpGrants } from "./mcp-grants.ts";

const dirs: string[] = [];
const stops: Array<() => void> = [];
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function watched() {
  const dir = mkdtempSync(join(tmpdir(), "dmz-mcp-grants-"));
  dirs.push(dir);
  const grants = createResourceGrants(openIdentityDb(dir));
  stops.push(watchMcpGrants(grants));
  const rows = () => grants.list().map(({ resource, target }) => `${resource} ${target}`);
  return { grants, rows };
}
const server = (bot?: string) => ({ command: "npx", args: [], enabled: true, ...(bot ? { bot } : {}) });

it("releases a server made one bot's own to that bot, and nothing for a server that is every bot's", () => {
  const { rows } = watched();
  mcpSectionChanged({}, { own: server("iris"), shared: server() });
  expect(rows()).toEqual(["mcp:own bot:iris"]);
});

it("does not release again what was already that bot's, so a release taken back stays taken back", () => {
  const { grants, rows } = watched();
  mcpSectionChanged({}, { own: server("iris") });
  grants.revoke(mcpResource("own"), botTarget("iris"), "system");
  mcpSectionChanged({ own: server("iris") }, { own: { ...server("iris"), enabled: false } });
  expect(rows()).toEqual([]);
});

it("moves the release with a server that becomes another bot's", () => {
  const { rows } = watched();
  mcpSectionChanged({}, { own: server("iris") });
  mcpSectionChanged({ own: server("iris") }, { own: server("paul") });
  expect(rows()).toEqual(["mcp:own bot:paul"]);
});

it("forgets every release of a removed server, so one made again under its name inherits nothing", () => {
  const { grants, rows } = watched();
  grants.grant(mcpResource("notes"), "all", "system");
  mcpSectionChanged({ notes: server() }, {});
  expect(rows()).toEqual([]);
});

/** Every path that mounts a company server goes through mcp-servers-host.ts, which asks the releases. */
it("lets no other module read config.json's servers as mountable", () => {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const users = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
    .filter((file) => /\bcustomMcpServers\b/.test(readFileSync(join(root, file), "utf8")))
    .sort();
  expect(users).toEqual(["config.ts", join("host", "mcp-servers-host.ts")]);
});

it("says when taking a release back cuts the bot off: at once only for a URL server reached through the broker", () => {
  const url = { type: "http", url: "https://web.example/mcp", headers: {}, enabled: true };
  expect(mcpCutTakesEffect("web", url, true)).toBe("now");
  expect(mcpCutTakesEffect("web", url, false)).toBe("next-turn");
  expect(mcpCutTakesEffect("notes", server(), true)).toBe("next-turn");
});

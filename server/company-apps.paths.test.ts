// A new path that mounts or calls a resource of the company must ask whether the bot was released it (ADR 0025): a
// connected app through company-apps.ts, an MCP server through the MCP servers host. Each list is every file that does
// either; adding one means saying how it asks, or why it has nothing to ask.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const KNOWN: Record<string, string> = {
  "composio.ts": "defines them; its own calls list tools and reach no app",
  "index.ts": "the turn's relay: teamConnections.callRefusal and releaseStill",
  "host/team-connections-host.ts": "a turn's bridges: the company's is narrowed",
  "host/connector-gate-host.ts": "calls outside a turn: the gate asks released()",
  "host/email-draft-host.ts": "Gmail drafts, each person's own app",
  "host/login-mail-codes.ts": "emailed codes, each person's own mail app",
  "host/proactive.ts": "checks and briefs, each person's own mail and calendar",
  "host/share-github-access.ts": "a person's GitHub access on their own request",
};

/** What takes the configured MCP servers for a bot, or starts or reaches one. */
const SERVERS: Record<string, string> = {
  "config.ts": "defines the mount from the configuration",
  "mcp-probe.ts": "defines the probe",
  "host/mcp-servers-host.ts": "the one mount: only the released ones",
  "mcp-gate-config.ts": "how an engine reaches a server it was handed",
  "drivers/chat-mcp-tools.ts": "starts the turn's servers, as the host mounted them",
  "drivers/codex.ts": "starts the turn's servers, as the host mounted them",
  "drivers/pi-mcp-servers.ts": "starts the turn's servers, as the host mounted them",
  "drivers/turn-mcp.ts": "starts the turn's servers, as the host mounted them",
  "host/mcp-config.ts": "an administrator's Test of a server, for no bot",
};

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const callers = (call: RegExp): string[] => readdirSync(ROOT, { recursive: true, encoding: "utf8" })
  .map((file) => file.replaceAll("\\", "/"))
  .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts") && !file.startsWith("testing/"))
  .filter((file) => call.test(readFileSync(`${ROOT}${file}`, "utf8")))
  .sort();

it("has no unlisted caller of the connected apps' mount or relay", () => {
  expect(callers(/\b(mcpIntegration|relayMcp)\(/)).toEqual(Object.keys(KNOWN).sort());
});

it("has no unlisted caller of what mounts, starts or reaches a company MCP server", () => {
  expect(callers(/\b(customMcpServers|mcpStdioServer|probeMcpServer)\(/)).toEqual(Object.keys(SERVERS).sort());
});

// A release is never copied: a bot made by a bot, an imported package or a copy gets only what is for every bot or for
// its group. So nothing that makes a bot may be among who writes one.
it("writes a release only where someone who manages connections chose it, or a server is one bot's own", () => {
  expect(callers(/\b(releases|release|deps\.grants|resourceGrants)\??\.(grant|setTargets|set)\(/)).toEqual([
    "host/mcp-grants.ts",
    "resource-release.ts",
    "routes/internal-mcp-release.ts",
    "routes/resource-grants.ts",
    // The Studio's screen: refuses whoever lacks connectors.manage before it writes, undoing included, and takes none by a bot.
    "studio/resource-operations.ts",
  ]);
});


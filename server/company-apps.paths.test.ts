// A new path that mounts or calls the connected apps must ask whether the bot was released a company app (company-apps.ts).
// This list is every file that does either; adding one means saying how it asks, or why it has nothing to ask.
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

const ROOT = fileURLToPath(new URL(".", import.meta.url));

it("has no unlisted caller of the connected apps' mount or relay", () => {
  const found = readdirSync(ROOT, { recursive: true, encoding: "utf8" })
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts") && !file.startsWith("testing/"))
    .filter((file) => /\b(mcpIntegration|relayMcp)\(/.test(readFileSync(`${ROOT}${file}`, "utf8")));
  expect(found.sort()).toEqual(Object.keys(KNOWN).sort());
});

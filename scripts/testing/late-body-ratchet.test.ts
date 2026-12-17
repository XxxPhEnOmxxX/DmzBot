// A body can take minutes to arrive (2026-12-17-26). `readBody` asks the gate again once a session's body is here
// (server/request-auth.ts); these two ways around it must do it by hand, or say here why they need not.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ROOT = new URL("../../", import.meta.url);
/** The request's bytes read without `readBody`, or a refused `readBody` swallowed. */
const AROUND = /\b(?:req|request)\.(?:on\("data"|iterator\()|for await \(const \w+ of req\)|pipeline\(req\b|readRawBody\(req\b|readRawBytes\(req\b|readBody\((?:[^()]|\([^()]*\))*\)\.catch\(/;

/** Files that read around it and call no `requireSender`, each with what stands in its place. */
const EXEMPT: Record<string, string> = {
  "server/bot-api-host.ts": "a bot's own API key, no session",
  "server/bot-box/broker-github.ts": "a bot box's own credential, no session",
  "server/bot-box/broker.ts": "a bot box's own credential, no session",
  "server/cloud-send-files.ts": "the route is off in server mode",
  "server/fleet-agent.ts": "the fleet agent's own process and key",
  "server/harness/http.ts": "readBody itself",
  "server/routes/bot-holds.ts": "a swallowed refusal answers 400",
  "server/routes/bot-link.ts": "the route is off in server mode",
  "server/routes/caches.ts": "a swallowed refusal leaves dryRun, which removes nothing",
  "server/routes/cli-login.ts": "the route is off in server mode",
  "server/routes/extension-login.ts": "the route is off in server mode",
  "server/routes/github-sign-in.ts": "a swallowed refusal answers 400",
  "server/routes/network-connectors.ts": "the connector's own requests, answered before the gate",
  "server/routes/pair-extension.ts": "the extension's pairing, local mode's",
  "server/routes/perf-diagnostics.ts": "a swallowed refusal notes nothing",
  "server/routes/update-check.ts": "a swallowed refusal answers 400",
  "server/routes/usage-caps.ts": "a swallowed refusal answers 400",
  "server/webhook-ingress.ts": "a webhook's own secret, no session",
  "server/workspace-backup-http.ts": "asks its own check() after the body, and is off in server mode",
};

const sources = (): string[] => execFileSync("git", ["ls-files", "server"], { cwd: ROOT, encoding: "utf8" })
  .split("\n").filter((file) => file.endsWith(".ts") && !file.includes(".test.") && !file.includes("/testing/"));
const read = (file: string) => readFileSync(new URL(file, ROOT), "utf8");

describe("bodies read around the gate's second look", () => {
  it("each file that does asks for the sender again, or is listed with why not", () => {
    const unguarded = sources().filter((file) => AROUND.test(read(file)) && !read(file).includes("requireSender(") && !EXEMPT[file]);
    expect(unguarded).toEqual([]);
  });

  it("lists no file that no longer needs it", () => {
    const stale = Object.keys(EXEMPT).filter((file) => !sources().includes(file) || !AROUND.test(read(file)) || read(file).includes("requireSender("));
    expect(stale).toEqual([]);
  });
});

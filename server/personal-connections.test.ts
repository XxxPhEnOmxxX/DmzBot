import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import type { BotSandboxStatus } from "../shared/bot-sandbox.ts";
import { installationId, personalConnectionsAvailable, personalConnectionsChecking } from "./personal-connections.ts";
import { excludedWorkspaceAuthPath } from "./workspace-backup-policy.ts";

const dataDir = () => mkdtempSync(join(tmpdir(), "dmz-personal-connections-"));

const on = (failed: string[] = [], total = 30): BotSandboxStatus => ({ state: "on", reason: null, required: true, checks: { passed: total - failed.length, total, failed } });

describe("whether a personal connection may exist on this server", () => {
  it.each<[string, BotSandboxStatus | null]>([
    ["there is no box to report", null],
    ["the box is off", { state: "off", reason: "switched-off", required: false, checks: null }],
    ["the box is required and could not start", { state: "refusing", reason: "userns-refused", required: true, checks: null }],
    ["the self-check failed a must-pass check", { state: "refusing", reason: "self-check-failed", required: true, checks: { passed: 29, total: 30, failed: ["config-hidden"] } }],
    ["the box is on and its self-check has not answered", { state: "on", reason: null, required: true, checks: null }],
    ["the self-check ran nothing", on([], 0)],
    ["the box is refusing, whatever its checks say", { ...on(), state: "refusing" }],
    ["a box nobody required is on and failed a must-pass check", { ...on(["config-hidden"]), required: false }],
  ])("is no when %s", (_case, status) => {
    expect(personalConnectionsAvailable(status)).toBe(false);
  });

  it("is yes with the box on and every must-pass check passed, warnings or not", () => {
    expect(personalConnectionsAvailable(on())).toBe(true);
    expect(personalConnectionsAvailable(on(["hostname-private", "nested-userns-blocked"]))).toBe(true);
  });

  it("is still being checked only with the box on and no answer from its self-check yet", () => {
    expect(personalConnectionsChecking({ state: "on", reason: null, required: true, checks: null })).toBe(true);
    for (const status of [null, on(), on(["config-hidden"]), { state: "refusing", reason: "userns-refused", required: true, checks: null } as BotSandboxStatus]) {
      expect(personalConnectionsChecking(status)).toBe(false);
    }
    expect(personalConnectionsChecking()).toBe(false);
  });

  it("asks the real box, which is off until the server starts it", () => {
    expect(personalConnectionsAvailable()).toBe(false);
  });

});

describe("this installation's own id", () => {
  it("is drawn once and kept, different in every installation", () => {
    const dir = dataDir();
    const id = installationId(dir);
    expect(id).toMatch(/^in_[0-9a-f]{32}$/);
    expect(installationId(dir)).toBe(id);
    expect(installationId(dataDir())).not.toBe(id);
    expect(JSON.parse(readFileSync(join(dir, "installation-id.json"), "utf8"))).toEqual({ v: 1, id });
  });

  it("is carried by backups, so nobody connects again after a restore", () => {
    expect(excludedWorkspaceAuthPath("installation-id.json")).toBe(false);
  });

  it("is never drawn over a file that can't be read: every person's Composio user comes from it", () => {
    const dir = dataDir();
    writeFileSync(join(dir, "installation-id.json"), "{broken");
    expect(() => installationId(dir)).toThrow(/installation-id\.json/);
    expect(readFileSync(join(dir, "installation-id.json"), "utf8")).toBe("{broken");
  });
});

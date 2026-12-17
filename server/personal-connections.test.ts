import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import type { BoxReport } from "./bot-box/box.ts";
import { installationId, personalConnectionsAvailable, personalConnectionsChecking } from "./personal-connections.ts";
import { excludedWorkspaceAuthPath } from "./workspace-backup-policy.ts";

const dataDir = () => mkdtempSync(join(tmpdir(), "dmz-personal-connections-"));

const checks = (failed: string[] = [], total = 30) => ({ passed: total - failed.length, total, failed, at: 1 });
const on = (failed: string[] = [], total = 30): Box => ({ box: "bwrap", checks: checks(failed, total) });
type Box = Pick<BoxReport, "box" | "checks">;

describe("whether a personal connection may exist on this server", () => {
  it.each<[string, Box]>([
    ["the box is off", { box: "off", checks: null }],
    ["the box could not start, whatever an earlier check said", { box: "off", checks: checks() }],
    ["the box is on and its self-check has not answered", { box: "bwrap", checks: null }],
    ["the self-check could not run", { box: "bwrap", checks: { ...checks(), error: "no answer" } }],
    ["the self-check ran nothing", on([], 0)],
    ["the self-check failed a must-pass check", on(["config-hidden"])],
  ])("is no when %s", (_case, box) => {
    expect(personalConnectionsAvailable(box)).toBe(false);
  });

  it("is yes with the box on and every must-pass check passed, warnings or not, however the box was turned on", () => {
    expect(personalConnectionsAvailable(on())).toBe(true);
    expect(personalConnectionsAvailable(on(["hostname-private", "nested-userns-blocked"]))).toBe(true);
  });

  it("is still being checked only with the box on and no answer from its self-check yet", () => {
    expect(personalConnectionsChecking({ box: "bwrap", checks: null })).toBe(true);
    for (const box of [on(), on(["config-hidden"]), { box: "off", checks: null } as Box]) expect(personalConnectionsChecking(box)).toBe(false);
  });

  it("asks the real box, which is off until the server starts it", () => {
    expect(personalConnectionsAvailable()).toBe(false);
    expect(personalConnectionsChecking()).toBe(false);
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

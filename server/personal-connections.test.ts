import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { installationId, personalConnectionsAvailable } from "./personal-connections.ts";
import { excludedWorkspaceAuthPath } from "./workspace-backup-policy.ts";

const dataDir = () => mkdtempSync(join(tmpdir(), "dmz-personal-connections-"));

describe("whether a personal connection may exist on this server", () => {
  it("is no, until the isolation of people-connections/ from the bots is decided", () => {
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

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { hostedWorkspaceConfiguration, hostedWorkspaceConfigured, workspaceMembership } from "./enterprise.ts";
import { SessionRegistry } from "./sessions.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("hosted workspace configuration", () => {
  it("marks partial configuration as hosted", () => {
    expect(hostedWorkspaceConfigured({})).toBe(false);
    expect(hostedWorkspaceConfigured({ DMZ_PUBLIC_URL: "https://legacy.example.test" })).toBe(false);
    expect(hostedWorkspaceConfigured({ DMZ_ADMIN_URL: "" })).toBe(true);
    expect(hostedWorkspaceConfigured({ DMZ_ADMIN_WORKSPACE: "acme" })).toBe(true);
    expect(hostedWorkspaceConfigured({ DMZ_ADMIN_MEMBERSHIP: "portal" })).toBe(true);
  });

  it("requires complete valid hosted configuration before opting into portal membership", () => {
    const env = { DMZ_ADMIN_URL: "https://admin.example.test", DMZ_ADMIN_WORKSPACE: "acme", DMZ_PUBLIC_URL: "https://acme.example.test" };
    expect(hostedWorkspaceConfiguration(env)?.portalMembership).toBe(false);
    expect(hostedWorkspaceConfiguration({ ...env, DMZ_ADMIN_MEMBERSHIP: "portal" })?.portalMembership).toBe(true);
    expect(hostedWorkspaceConfiguration({ ...env, DMZ_ADMIN_MEMBERSHIP: "local" })?.portalMembership).toBe(false);
    for (const patch of [{ DMZ_ADMIN_URL: "" }, { DMZ_PUBLIC_URL: "http://acme.example.test" }, { DMZ_ADMIN_WORKSPACE: "" }, { DMZ_ADMIN_MEMBERSHIP: "PORTAL" }]) {
      expect(hostedWorkspaceConfiguration({ ...env, DMZ_ADMIN_MEMBERSHIP: "portal", ...patch })).toBeNull();
    }
    const dir = mkdtempSync(join(tmpdir(), "dmz-hosted-config-"));
    dirs.push(dir);
    const sessions = new SessionRegistry({ file: join(dir, "sessions.json"), portalMembership: hostedWorkspaceConfiguration({ DMZ_ADMIN_MEMBERSHIP: "portal" })?.portalMembership === true });
    const issued = sessions.issuePortal({ email: "member@example.test", grant: "g".repeat(43), scopes: ["client"] });
    expect(sessions.authenticate(issued.token)).toBeNull();
  });

  it("is local membership with pairing codes on a server that is not hosted", () => {
    expect(workspaceMembership({})).toEqual({ authority: "local", pairingCodes: true });
  });
});

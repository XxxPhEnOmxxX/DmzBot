import { describe, expect, it } from "vitest";

import { CLOUD_HOME_KEYS, retiredModeRefusal } from "./retired-modes.ts";

const CLOUD = `Cloud mode is not available in DmzBot. Remove ${CLOUD_HOME_KEYS.join(", ")} from the server's environment, then start it again.`;
const HOSTED = "hosted workspaces are not available in DmzBot. Remove DMZ_ADMIN_URL, DMZ_ADMIN_WORKSPACE and DMZ_ADMIN_MEMBERSHIP from the server's environment, then start it again.";

describe("a mode DmzBot no longer runs", () => {
  it("names the four Cloud home variables", () => {
    expect([...CLOUD_HOME_KEYS]).toEqual(["DMZ_CLOUD_ROLE", "DMZ_CLOUD_MACHINE_ID", "DMZ_CLOUD_ADMIN_URL", "DMZ_CLOUD_BOOTSTRAP_SECRET"]);
  });

  it.each(["DMZ_CLOUD_ROLE", "DMZ_CLOUD_MACHINE_ID", "DMZ_CLOUD_ADMIN_URL", "DMZ_CLOUD_BOOTSTRAP_SECRET"])("refuses a Cloud home with %s, even empty", (key) => {
    expect(retiredModeRefusal({ [key]: "x" })).toBe(CLOUD);
    expect(retiredModeRefusal({ [key]: "" })).toBe(CLOUD);
  });

  it.each(["DMZ_ADMIN_URL", "DMZ_ADMIN_WORKSPACE", "DMZ_ADMIN_MEMBERSHIP", "DMZ_HOSTED_MODELS", "DMZ_HOSTED_MODEL_TOKEN"])("refuses a hosted workspace with %s, even empty", (key) => {
    expect(retiredModeRefusal({ [key]: "x" })).toBe(HOSTED);
    expect(retiredModeRefusal({ [key]: "" })).toBe(HOSTED);
  });

  it("names the Cloud home first when both are set", () => {
    expect(retiredModeRefusal({ DMZ_CLOUD_ROLE: "home", DMZ_ADMIN_URL: "https://admin.example.test" })).toBe(CLOUD);
  });

  it("refuses nothing without them, whatever else is set", () => {
    expect(retiredModeRefusal({})).toBeUndefined();
    expect(retiredModeRefusal({ DMZ_PUBLIC_URL: "https://dmz.example.test", DMZ_CLOUD_X_TOKEN: "x", DMZ_HOSTED_MODEL_URL: "https://models.example.test", DMZ_CLOUD_TEAM_ID: "team-1" })).toBeUndefined();
  });
});

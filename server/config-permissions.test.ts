import { describe, expect, it } from "vitest";

import { CONFIG_PATCH_FIELDS } from "./config.ts";
import { CONFIG_PERMISSIONS, configPatchPermissions } from "./config-permissions.ts";

describe("who owns each setting", () => {
  it("names an owner for every field of the settings change, and no other", () => {
    expect(Object.keys(CONFIG_PERMISSIONS).sort()).toEqual(Object.keys(CONFIG_PATCH_FIELDS).sort());
  });

  it("one permission per area touched", () => {
    expect(configPatchPermissions({ budgets: {} } as never)).toEqual(["usage.manage"]);
    expect(configPatchPermissions({ composio: {}, language: "en" } as never).sort()).toEqual(["connectors.manage", "server.manage"]);
    expect(configPatchPermissions({ tts: {} } as never)).toEqual(["providers.manage"]);
  });

  it("New bot defaults that widen what a bot reaches take bots.trust", () => {
    expect(configPatchPermissions({ newBotDefaults: { profile: { approvalMode: "full" } } } as never).sort()).toEqual(["bots.trust", "server.manage"]);
    expect(configPatchPermissions({ newBotDefaults: { profile: { name: "x" } } } as never)).toEqual(["server.manage"]);
  });
});

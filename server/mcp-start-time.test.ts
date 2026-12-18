import { describe, expect, it } from "vitest";

import { startCheckTimeout } from "./mcp-start-time.ts";

describe("how long a command server gets to start", () => {
  it("knows a package runner by the program a command starts, whatever its folder or Windows extension", () => {
    const usual = startCheckTimeout("node");
    expect(usual).toBeUndefined();
    for (const command of ["npx", "/opt/homebrew/bin/uvx", "C:\\Program Files\\nodejs\\npx.CMD"]) expect(startCheckTimeout(command), command).toBe(120_000);
    expect(startCheckTimeout("C:\\Program Files\\nodejs\\node.EXE", true)).toBe(20_000);
  });
});

import { describe, expect, it } from "vitest";

import { missingTool } from "./bot-limits.ts";

const body = async () => ({});

describe("a bot with no computer", () => {
  it("is refused the computer's routes, and only those", async () => {
    const limits = { off: [], scope: undefined, computer: false };
    for (const tool of ["select_computer", "vm_exec", "reset_cloud_computer"]) {
      expect(await missingTool({ tools: [tool] }, limits, body)).toBe(tool);
      expect(await missingTool({ tools: [tool] }, { ...limits, computer: true }, body)).toBeNull();
    }
    expect(await missingTool({ tools: ["skill_read"] }, limits, body)).toBeNull();
  });
});

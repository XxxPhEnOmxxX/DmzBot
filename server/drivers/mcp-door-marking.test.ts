// Where a person's own MCP server marks a conversation on engines that do not name their calls (2026-12-13-13, Q907).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createTurnTaint } from "../turn-taint.ts";
import { acpCapabilities } from "./acp/capabilities.ts";

describe("an engine behind the door marks at the door, not at the mount", () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "door-marking-")); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("leaves a conversation that only mounted a server unmarked", () => {
    const taint = createTurnTaint({ file: join(dir, "t.json") });
    taint.mcpMounted("t1", ["crm"], undefined, true);
    expect(taint.turnReadOutside("t1")).toBe(false);
    // An engine with no door still marks at the mount.
    taint.mcpMounted("t2", ["crm"], undefined, undefined);
    expect(taint.readSources("t2")).toEqual([{ kind: "mcp", name: "crm" }]);
  });

  it("is what the ACP engines declare", () => {
    expect(acpCapabilities({} as never)).toMatchObject({ asksMcpDoor: true });
  });
});

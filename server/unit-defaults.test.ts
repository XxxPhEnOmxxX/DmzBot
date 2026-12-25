// What a new bot of a group starts with (ADR 0014; 2026-12-13-11 F6a3).
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { removeTempDir } from "./testing/cleanup.ts";
import { createUnitDefaults } from "./unit-defaults.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-unit-defaults-"));
afterAll(() => removeTempDir(folder));

const unit = (name: string, parentId: string | null, archived = false) => [name, { parentId, archived }] as const;
const units = new Map([unit("company", null), unit("south", "company"), unit("desk", "south"), unit("shut", "south", true), unit("under", "shut")]);
const model = (name: string) => ({ instanceId: "claudeAgent", model: name });

describe("a group's defaults for new bots", () => {
  it("come down from the widest group, the nearest winning field by field, archived groups counting for nothing", () => {
    const defaults = createUnitDefaults(join(folder, "a.json"));
    expect(defaults.effective(units, "desk")).toEqual({});
    defaults.write("company", { soul: "Company.", approvalMode: "auto", modelSelection: model("wide") });
    defaults.write("south", { soul: "South.", capabilityProfile: "support" });
    defaults.write("shut", { soul: "Shut.", approvalMode: "ask" });
    expect(defaults.effective(units, "desk")).toEqual({ soul: "South.", approvalMode: "auto", modelSelection: model("wide"), capabilityProfile: "support" });
    expect(defaults.effective(units, "under")).toEqual({ soul: "South.", approvalMode: "auto", modelSelection: model("wide"), capabilityProfile: "support" });
    expect(defaults.read("desk")).toEqual({});
  });

  it("keep only what is set, and survive a reload", () => {
    const file = join(folder, "b.json");
    createUnitDefaults(file).write("south", { soul: "  ", approvalMode: "ask" });
    expect(createUnitDefaults(file).read("south")).toEqual({ approvalMode: "ask" });
    createUnitDefaults(file).write("south", {});
    expect(createUnitDefaults(file).read("south")).toEqual({});
  });

  it("take no tool, connector or full-access default, from a caller or from the file", () => {
    const file = join(folder, "c.json"), defaults = createUnitDefaults(file);
    for (const extra of [{ mcpServers: ["x"] }, { toolScope: {} }, { connectorTools: {} }, { approvalMode: "full" }, { capabilityProfile: "nope" }, { soul: "é".repeat(12_001) }]) {
      expect(() => defaults.write("south", extra as never)).toThrow();
    }
    writeFileSync(file, JSON.stringify({ version: 1, defaults: { south: { mcpServers: ["x"] } } }));
    expect(() => createUnitDefaults(file).read("south")).toThrow();
  });
});

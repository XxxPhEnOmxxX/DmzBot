import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { LightModelRefusals } from "./light-model-refusals.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const file = () => { const dir = mkdtempSync(join(tmpdir(), "light-refusals-")); dirs.push(dir); return join(dir, "refused-light-models.json"); };

describe("light models an instance refused", () => {
  it("keeps the refused model per instance across a restart, and forgets it when cleared", () => {
    const path = file();
    const refusals = new LightModelRefusals(path);
    expect(refusals.refused("claude")).toBe(false);
    refusals.remember("claude", "claude-haiku-5-5");
    expect(refusals.refused("claude")).toBe(true);
    expect(refusals.refused("codex")).toBe(false);
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ claude: "claude-haiku-5-5" });
    expect(new LightModelRefusals(path).refused("claude")).toBe(true);
    refusals.clear("claude");
    expect(refusals.refused("claude")).toBe(false);
    expect(new LightModelRefusals(path).refused("claude")).toBe(false);
  });

  it("reads a damaged file as no refusal", () => {
    const path = file();
    writeFileSync(path, "{not json");
    expect(new LightModelRefusals(path).refused("claude")).toBe(false);
    writeFileSync(path, JSON.stringify({ claude: 5 }));
    expect(new LightModelRefusals(path).refused("claude")).toBe(false);
  });
});

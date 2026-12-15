// The bundled model catalog (server/model-catalog/, the models.dev snapshot and its build script) had no reader in the
// product and was retired in 2026-12-15-09 (docs/changes/decisions.md#plano-da-15-09). Its presets and Codex rules stay
// in the history (4854a985) for 2026-12-14-27. Only docs/ may still name it, as the record of what was done.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ROOT = new URL("../../", import.meta.url);
const SELF = "scripts/testing/model-catalog-retired.test.ts";
const RETIRED = ["server/model-catalog", "models-dev.snapshot", "third_party/models-dev", "build-model-catalog"];

const tracked = (): string[] =>
  execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: ROOT, encoding: "utf8" })
    .split("\n")
    .filter((file) => file !== "" && !file.startsWith("docs/") && file !== SELF);

describe("the retired model catalog", () => {
  it("has no file left: the catalog, its snapshot, its build script and the models.dev attribution", () => {
    expect(tracked().filter((file) => RETIRED.some((name) => file.includes(name)))).toEqual([]);
  });

  it("is named by nothing outside docs/", () => {
    const naming = tracked().flatMap((file) => {
      let text: string;
      try { text = readFileSync(new URL(file, ROOT), "utf8"); } catch { return []; }
      return RETIRED.filter((name) => text.includes(name)).map((name) => `${file}: ${name}`);
    });
    expect(naming).toEqual([]);
  });
});

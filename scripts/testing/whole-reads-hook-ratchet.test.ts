// The hooks that turn on the modes of a messenger's group and the triggers of one are for tests: the product imports neither,
// and has no other way to turn the modes on than the line of shared/messengers.ts.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ROOT = new URL("../../", import.meta.url);
const HOOK = "group-whole-reads-hooks", TRIGGERS_HOOK = "group-triggers-hooks";

const product = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: ROOT, encoding: "utf8" })
  .split("\n").filter((file) => /\.(?:[cm]?[jt]sx?|json|sh|ya?ml|service)$|(?:^|\/)Dockerfile$/.test(file) && !/\.test\.[cm]?[jt]sx?$/.test(file) && !/(?:^|\/)testing\//.test(file));
const read = (file: string) => { try { return readFileSync(new URL(file, ROOT), "utf8"); } catch { return ""; } };

describe("the modes of a messenger's group", () => {
  it("are turned on for tests by a hook that nothing of the product names", () => {
    expect(product.length).toBeGreaterThan(500);
    expect(product.filter((file) => read(file).includes(HOOK))).toEqual([]);
  });

  it("have their triggers turned on for tests by a hook that nothing of the product names either", () => {
    expect(product.filter((file) => read(file).includes(TRIGGERS_HOOK))).toEqual([]);
  });

  it("are turned on in the product by one literal, which no setting reaches", () => {
    expect(read("shared/messengers.ts")).toMatch(/^export const WHOLE_READS = (?:false|true);$/m);
    expect(product.filter((file) => /\bWHOLE_READS\s*=(?!=)/.test(read(file)))).toEqual(["shared/messengers.ts"]);
  });
});

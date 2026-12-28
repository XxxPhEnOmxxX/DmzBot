import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it } from "vitest";

import { modulesElsewhere, whySkipped } from "./real-box.ts";

const base = mkdtempSync(join(tmpdir(), "dmz-real-box-"));
afterAll(() => rmSync(base, { recursive: true, force: true }));
const tree = (name: string, make: (root: string) => void): string => { const root = join(base, name); mkdirSync(root); make(root); return root; };

it.skipIf(process.platform === "win32")("only a node_modules whose target is outside the tree is elsewhere", () => {
  mkdirSync(join(base, "modules"));
  expect(modulesElsewhere(tree("own", (root) => mkdirSync(join(root, "node_modules"))))).toBe(false);
  expect(modulesElsewhere(tree("inside", (root) => { mkdirSync(join(root, "kept")); symlinkSync(join(root, "kept"), join(root, "node_modules")); }))).toBe(false);
  expect(modulesElsewhere(tree("linked", (root) => symlinkSync(join(base, "modules"), join(root, "node_modules"))))).toBe(true);
  expect(modulesElsewhere(tree("none", () => {}))).toBe(false);
});

it("never skips for a box that did not start, but on CI's shards", () => {
  const here = { platform: "linux", elsewhere: false, box: false, ci: false };
  expect(whySkipped(here)).toBeNull();
  expect(whySkipped({ ...here, box: true, ci: true })).toBeNull();
  expect(whySkipped({ ...here, ci: true })).toMatch(/bot box job/);
  expect(whySkipped({ ...here, elsewhere: true })).toMatch(/link to another checkout/);
  expect(whySkipped({ ...here, platform: "darwin" })).toMatch(/Linux only/);
});

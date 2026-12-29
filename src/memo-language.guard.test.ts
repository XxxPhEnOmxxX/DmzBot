// A memoised component does not draw again with its parent, so one that writes text must follow the page's language
// itself: the account's arrives after the first draw (2026-12-29-29). StudioTreeView's is still to do.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const root = join(import.meta.dirname, "components");

it("every memoised component that writes text reads the active locale", () => {
  const left: string[] = [];
  for (const name of readdirSync(root, { recursive: true, encoding: "utf8" })) {
    if (!name.endsWith(".tsx") || name.includes(".test.")) continue;
    const text = readFileSync(join(root, name), "utf8");
    if (!/(?<![\w.])t\(["'`a-z]/.test(text)) continue;
    const memos = text.match(/const \w+ = (?:Object\.assign\()?memo\(/g)?.length ?? 0;
    const follows = text.match(/useActiveLocale\(\)/g)?.length ?? 0;
    if (memos > follows) left.push(name);
  }
  expect(left.sort()).toEqual([join("studio", "StudioTreeView.tsx")]);
});

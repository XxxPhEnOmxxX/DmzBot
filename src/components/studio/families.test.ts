// Every family the server's reading may send has a name on the screen (2026-12-27-90): one that has none shows its code.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { familyLook } from "./families";

const READING = join(process.cwd(), "server", "studio");
/** What a line between nodes has: the map draws no family for it. One that comes to be held by a node leaves this list. */
const OF_A_LINE = ["channel-permission", "channel-trigger", "group-connection"];

/** Named only as not read, and the map leaves it out: links are lines (lib/studio/tree.ts). */
const LINES = "link";

/** The families as the reading's sources write them: on the item, by a constant, or given to what gathers each family. */
function sent(): string[] {
  const found = new Set<string>();
  const texts = new Map(readdirSync(READING).filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts")).map((name) => [name, readFileSync(join(READING, name), "utf8")]));
  for (const [file, text] of texts) {
    for (const [, code] of text.matchAll(/\b(?:family: |family\(|ofBots\(|unavailable\.push\(|missing\.push\()"([a-z-]+)"/g)) found.add(code!);
    for (const [, name] of text.matchAll(/\b(?:family: |family\(|ofBots\(|missing\.push\()([A-Z][A-Z_]+)\b/g)) {
      const written = new RegExp(`const ${name} = "([a-z-]+)"`), code = [text, ...texts.values()].map((one) => written.exec(one)?.[1]).find(Boolean);
      expect(code, `${file} names a family by ${name}, whose code this test cannot read`).toBeDefined();
      found.add(code!);
    }
  }
  return [...found].sort();
}

it("names every family the reading sends", () => {
  const families = sent();
  // Each way of writing one is still read.
  expect(families).toEqual(expect.arrayContaining(["mcp", "skill", "routine", "event-channel", "person-channel", "group-mode", "channel"]));
  expect(families.filter((code) => code !== LINES && !OF_A_LINE.includes(code) && familyLook(code).name === code)).toEqual([]);
  expect(OF_A_LINE.filter((code) => !families.includes(code)), "gone from the reading").toEqual([]);
});

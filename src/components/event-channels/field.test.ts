import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

import * as fields from "./field";

const HERE = "src/components/event-channels", SELF_DRAWN = /type="(checkbox|radio|range|color|file|hidden)"/;

/** The opening tags of the fields a person types in; src/components/Select.guard.test.ts looks after the lists. Braces are counted, because a handler has a `>` of its own. */
function fieldTags(source: string): string[] {
  return [...source.matchAll(/<(?:input|textarea)\b/g)].map(({ index }) => {
    let depth = 0, end = index;
    while (end < source.length && !(source[end] === ">" && depth === 0)) { depth += source[end] === "{" ? 1 : source[end] === "}" ? -1 : 0; end++; }
    return source.slice(index, end + 1);
  }).filter((tag) => !SELF_DRAWN.test(tag));
}

it("reads a whole tag, past the arrow of a handler", () => {
  expect(fieldTags('<input type="file" /><textarea onChange={(e) => { go(e); }} className={X}></textarea>')).toEqual(["<textarea onChange={(e) => { go(e); }} className={X}>"]);
});

it("gives every field of a channel an edge that shows keyboard focus", () => {
  const files = readdirSync(HERE, { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".tsx"));
  const tags = files.flatMap((name) => fieldTags(readFileSync(join(HERE, name), "utf8")).map((tag) => ({ name, tag })));
  expect(tags.length).toBeGreaterThan(10);
  // src/styles.css takes the outline from a field and paints its border: without one of ./field, focus is not seen.
  expect(tags.filter(({ tag }) => !/className=\{[^]*\bCHANNEL_(INPUT|AREA|TITLE)\b/.test(tag)).map(({ name, tag }) => `${name}: ${tag.slice(0, 70)}`)).toEqual([]);
  for (const [name, classes] of Object.entries(fields)) expect(classes.split(" "), name).toContain("border");
});

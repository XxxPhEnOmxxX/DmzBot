// Security: a subject's audience and the folder of its layer are written in one place (audience.ts), from the key the
// registry of lines gives. Written by hand elsewhere, from a conversation, one line's things could reach another's.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const root = join(import.meta.dirname, "..");
/** "subject:" or "--subject-" put before something else. */
const BY_HAND = /(?:`[^`\n]*(?:subject:|--subject-)\$\{)|(?:["'][^"'\n]*(?:subject:|--subject-)["']\s*\+)/;

it("no other file of the server puts a subject's audience or layer together by hand", () => {
  expect(["`subject:${id}`", "`${bot}--subject-${id}`", '"subject:" + id', "'--subject-' + id"].filter((text) => !BY_HAND.test(text))).toEqual([]);
  expect(['{ subject: "x" }', '`subject: ${title}`', '"subject:"'].filter((text) => BY_HAND.test(text))).toEqual([]);
  const files = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".ts") && !file.endsWith("test.ts") && !file.split(/[\\/]/).includes("testing"));
  expect(files.length).toBeGreaterThan(500);
  expect(files.filter((file) => BY_HAND.test(readFileSync(join(root, file), "utf8")))).toEqual(["audience.ts"]);
});

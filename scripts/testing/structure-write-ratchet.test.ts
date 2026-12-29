// What changes the structure goes through the operations (server/studio/operations.ts), so each change leaves its author, its
// way in and what undoes it (2026-12-27-88). A direct write anywhere else fails here and is listed.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "../..");
/** The executor, and the one it writes through. */
const MAY = new Set(["server/studio/operations.ts", "server/host/org-host.ts"]);
const WRITE = /[.?]\s*(createUnit|changeUnit|archiveUnit|moveBot|setPerson|removePerson|setCoordinator|setReach)\s*(?:\?\.)?\(/g;

const writesIn = (code: string): string[] => [...code.replace(/^\s*(?:\/\/|\*|\/\*).*$/gm, "").matchAll(WRITE)].map((found) => found[1]!);

it("nothing outside the executor writes the structure", () => {
  const files = readdirSync(join(ROOT, "server"), { recursive: true, withFileTypes: true })
    .filter((one) => one.isFile() && one.name.endsWith(".ts") && !one.name.endsWith(".test.ts")).map((one) => relative(ROOT, join(one.parentPath, one.name)));
  expect(files.length).toBeGreaterThan(500);
  for (const file of MAY) expect(files).toContain(file);
  expect(files.filter((file) => !MAY.has(file) && !file.startsWith("server/testing/")).flatMap((file) => writesIn(readFileSync(join(ROOT, file), "utf8")).map((write) => `${file}: ${write}`))).toEqual([]);
});

it("sees each of them, however it is called", () => {
  expect(writesIn(`org.createUnit(a); host.changeUnit (a);\n  org\n    .archiveUnit(a); deps.org?.moveBot(a); org.setPerson?.(a); x.removePerson(a); x.setCoordinator(a); x.setReach(a);`))
    .toEqual(["createUnit", "changeUnit", "archiveUnit", "moveBot", "setPerson", "removePerson", "setCoordinator", "setReach"]);
  expect(writesIn("// org.createUnit(a)\nmoveBot: 1; createUnit(a)")).toEqual([]);
});

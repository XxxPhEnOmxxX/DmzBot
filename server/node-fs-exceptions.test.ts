// What a nextTick throws in the turn that finishes an fs call reaches uncaughtException, which the crash guard needs.
// Node 24 swallows it for these calls (nodejs/node c9f1d2d319, fixed in 26.14.0): this fails on a Node without the fix.
import { execFile } from "node:child_process";
import { mkdtempSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, expect, it } from "vitest";

import { removeTempDir } from "./testing/cleanup.ts";

const CALLS = {
  mkdtemp: "mkdtemp(join(dir, 'made-'))",
  realpath: "realpath(dir)",
  readlink: "readlink(join(dir, 'link'))",
  "recursive mkdir": "mkdir(join(dir, 'a', 'b'), { recursive: true })",
};
const REPORTED = 7;

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-fs-exceptions-"));
  symlinkSync(dir, join(dir, "link"), "junction");
});
afterAll(() => removeTempDir(dir));

it.each(Object.entries(CALLS))("reports what a tick throws after an awaited %s", async (_name, call) => {
  const script = `
    import { mkdir, mkdtemp, readlink, realpath } from "node:fs/promises";
    import { join } from "node:path";
    const dir = process.argv[1];
    process.on("uncaughtException", (error) => process.exit(error.message === "thrown in a tick" ? ${REPORTED} : 1));
    await ${call};
    process.nextTick(() => { throw new Error("thrown in a tick"); });
  `;
  const code = await promisify(execFile)(process.execPath, ["--input-type=module", "-e", script, dir]).then(() => 0, (error: { code?: unknown }) => error.code);
  expect(code, `${process.version} swallowed it`).toBe(REPORTED);
});

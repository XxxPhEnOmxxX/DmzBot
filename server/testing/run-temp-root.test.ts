// The run's temporary root (global-setup.ts): every test file, and every child it starts with the inherited environment,
// finds its system temp folder inside the one folder the run removes when it ends.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname } from "node:path";
import { describe, expect, it } from "vitest";

describe("the temporary root of this run", () => {
  it("is where tmpdir() and the three temp variables point", () => {
    expect(basename(tmpdir())).toMatch(/^dv-\d+$/);
    for (const name of ["TEMP", "TMP", "TMPDIR"]) expect(process.env[name], name).toBe(tmpdir());
  });

  it("exists before any file runs, and holds this file's home", () => {
    expect(basename(tmpdir())).toMatch(/^dv-\d+$/);
    expect(existsSync(tmpdir())).toBe(true);
    expect(dirname(process.env.HOME!)).toBe(tmpdir());
    expect(readdirSync(tmpdir())).toContain(basename(process.env.HOME!));
  });

  it("reaches a child that inherits the environment", () => {
    const child = spawnSync(process.execPath, ["-p", "require('node:os').tmpdir()"], { env: process.env, encoding: "utf8" });
    expect(basename(child.stdout.trim())).toMatch(/^dv-\d+$/);
    expect(child.stdout.trim()).toBe(tmpdir());
  });
});

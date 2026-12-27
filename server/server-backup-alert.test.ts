import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { createBackupAlert } from "./server-backup-alert.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function setup(managers: string[] = ["ana", "bia"]) {
  const root = mkdtempSync(join(tmpdir(), "dmz-backup-alert-"));
  dirs.push(root);
  const dir = join(root, "status");
  const dataDir = join(root, "data");
  mkdirSync(dir);
  mkdirSync(dataDir);
  const told: string[] = [];
  const who = { managers };
  const make = () => createBackupAlert({ dir, dataDir, managers: () => who.managers, notify: (person) => told.push(person) });
  const say = (text: string) => writeFileSync(join(dir, "last"), text);
  return { make, say, told, who };
}

describe("the warning of a failed backup", () => {
  it("tells each manager of bots once per failed run, across restarts", () => {
    const { make, say, told } = setup();
    say("result=failed\nat=100\n");
    const alert = make();
    alert.check();
    alert.check();
    make().check();
    expect(told).toEqual(["ana", "bia"]);
    say("result=failed\nat=200\n");
    alert.check();
    expect(told).toEqual(["ana", "bia", "ana", "bia"]);
  });

  it.each([["a backup that worked", "result=ok\nat=100\n"], ["a file it cannot read as one", "failed"], ["a failure with no time", "result=failed\n"]])(
    "says nothing for %s", (_, text) => {
      const { make, say, told } = setup();
      say(text);
      make().check();
      expect(told).toEqual([]);
    });

  it("says nothing where no backup ever ran", () => {
    const { make, told } = setup();
    make().check();
    expect(told).toEqual([]);
  });

  it("keeps the failure for later while nobody manages bots yet", () => {
    const { make, say, told, who } = setup([]);
    say("result=failed\nat=100\n");
    const alert = make();
    alert.check();
    who.managers = ["ana"];
    alert.check();
    expect(told).toEqual(["ana"]);
  });
});

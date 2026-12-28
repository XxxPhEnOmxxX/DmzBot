import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createRestored, MESSENGERS_RESTORED_FILE, type RestoredDeps } from "./restored.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) { chmodSync(dir, 0o700); rmSync(dir, { recursive: true, force: true }); } });
function fixture(more: Partial<RestoredDeps> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-restored-")), record = vi.fn(), marker = join(dir, MESSENGERS_RESTORED_FILE);
  dirs.push(dir);
  return { dir, marker, record, ...createRestored({ dataDir: dir, administers: (by) => by === "p_admin", record, ...more }) };
}

describe("after a backup was put back", () => {
  it("is held from when the script says so until an administrator lets it, which is written down", () => {
    const { heldAfterRestore, release, record, marker } = fixture();
    expect(heldAfterRestore()).toBe(false);
    writeFileSync(marker, "");
    expect(heldAfterRestore()).toBe(true);
    for (const by of ["p_lia", ""]) expect(release(by)).toBe("forbidden");
    expect([heldAfterRestore(), record.mock.calls]).toEqual([true, []]);
    expect(release("p_admin")).toBe("released");
    expect([heldAfterRestore(), record.mock.calls]).toEqual([false, [["p_admin"]]]);
    expect(release("p_admin")).toBe("not-held");
    expect(record).toHaveBeenCalledTimes(1);
  });

  it("stays held when it could not be written down", () => {
    const { heldAfterRestore, release, marker } = fixture({ record: () => { throw new Error("no audit"); } });
    writeFileSync(marker, "");
    expect(() => release("p_admin")).toThrow("no audit");
    expect(heldAfterRestore()).toBe(true);
  });

  it("is held when it cannot be told", () => {
    const { dir } = fixture();
    writeFileSync(join(dir, "file"), "");
    expect(createRestored({ dataDir: join(dir, "file"), administers: () => true, record: () => {} }).heldAfterRestore()).toBe(true);
    mkdirSync(join(dir, MESSENGERS_RESTORED_FILE));
    expect(existsSync(join(dir, MESSENGERS_RESTORED_FILE))).toBe(true);
    expect(createRestored({ dataDir: dir, administers: () => true, record: () => {} }).heldAfterRestore()).toBe(true);
  });
});

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";
import { describe, expect, it, vi } from "vitest";

import { RELEASE_BUILD_DEFINE } from "./bot-box/test-box-hook.ts";
import { TEST_DISK_READING_ENV, TEST_DISK_REFRESH_MS, testDiskReading } from "./data-quota-test-hook.ts";

describe("the data quota's test build hook", () => {
  it("is off without DMZ_TEST_DISK_READING, and says nothing", () => {
    const log = vi.fn();
    expect(testDiskReading({}, log)).toBeNull();
    expect(testDiskReading({ [TEST_DISK_READING_ENV]: "" }, log)).toBeNull();
    expect(log).not.toHaveBeenCalled();
  });

  it("reads the volume from the file each time, often, and says in the log that it is on", async () => {
    const folder = mkdtempSync(join(tmpdir(), "dmz-disk-hook-"));
    try {
      const file = join(folder, "reading.json");
      writeFileSync(file, JSON.stringify({ bsize: 4096, blocks: 100, bavail: 50 }));
      const log = vi.fn();
      const hook = testDiskReading({ [TEST_DISK_READING_ENV]: file }, log)!;
      expect(hook.refreshMs).toBe(TEST_DISK_REFRESH_MS);
      expect(await hook.read("/data")).toEqual({ bsize: 4096, blocks: 100, bavail: 50 });
      writeFileSync(file, JSON.stringify({ bsize: 4096, blocks: 100, bavail: 4 }));
      expect(await hook.read("/data")).toEqual({ bsize: 4096, blocks: 100, bavail: 4 });
      expect(log).toHaveBeenCalledTimes(1);
      expect(log.mock.calls[0]![0]).toMatch(/TEST BUILD HOOK ACTIVE/);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it("is gone from a release bundle: built with the release mark, it returns null and the variable's name is not in it", async () => {
    const bundled = await build({
      stdin: { contents: 'export { testDiskReading } from "./data-quota-test-hook.ts";', resolveDir: fileURLToPath(new URL(".", import.meta.url)), loader: "ts" },
      bundle: true, platform: "node", format: "esm", write: false,
      minifyWhitespace: true, minifySyntax: true, define: RELEASE_BUILD_DEFINE,
    });
    const code = bundled.outputFiles[0]!.text;
    expect(code).not.toContain(TEST_DISK_READING_ENV);
    const released = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`) as typeof import("./data-quota-test-hook.ts");
    expect(released.testDiskReading({ [TEST_DISK_READING_ENV]: "/tmp/reading.json" }, () => {})).toBeNull();
  });
});

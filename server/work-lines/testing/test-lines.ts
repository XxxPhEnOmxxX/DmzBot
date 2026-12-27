import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { onTestFinished } from "vitest";

import { createWorkLinesHost, type WorkLinesHost } from "../../host/work-lines-host.ts";

/** The lines of work of one test, gone with it. */
export function testLines(): WorkLinesHost {
  const dir = mkdtempSync(join(tmpdir(), "dmz-test-lines-")), lines = createWorkLinesHost({ dataDir: dir });
  onTestFinished(() => { lines.close(); rmSync(dir, { recursive: true, force: true }); });
  return lines;
}

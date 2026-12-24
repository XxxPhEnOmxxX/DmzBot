// 2026-12-14-26, 4b.3: a request from this machine is a stranger like any other. No `RequestAuth` of kind "loopback" exists:
// who calls is a session (a person, a script token) or a bot's turn. A test builds a session with server/testing/session.ts.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..", "..");
const KIND = /kind:\s*"loopback"|kind\s*[!=]==\s*"loopback"/;
const SCANNED = /^(server|shared|scripts)\/.*\.(ts|tsx|mts)$/;
// policy.ts, broker.ts and provider-credentials.ts name a destination's network kind (an address on this machine), not a RequestAuth.
const MAY_NAME_IT = new Set(["scripts/testing/loopback-removed-ratchet.test.ts", "server/browser/egress/policy.ts", "server/routes/provider-credentials.ts", "server/bot-box/broker.ts"]);

describe("no auth of kind loopback", () => {
  it("is named nowhere in server/, shared/ or scripts/", () => {
    const files = execFileSync("git", ["ls-files", "server", "shared", "scripts"], { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean);
    const found = files
      .filter((file) => SCANNED.test(file) && !MAY_NAME_IT.has(file))
      .flatMap((file) => {
        const hits = readFileSync(join(ROOT, file), "utf8").split("\n").filter((line) => KIND.test(line)).length;
        return hits ? [`${file}: ${hits}`] : [];
      });
    expect(found).toEqual([]);
  });
});

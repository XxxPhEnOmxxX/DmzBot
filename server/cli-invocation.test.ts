import { describe, expect, it } from "vitest";

import { cliCommand, cliPrefix } from "./cli-invocation.ts";

describe("cliPrefix", () => {
  it("prints commands the way the CLI was started", () => {
    expect(cliPrefix({}, "/home/me/.npm/_npx/1a2b/node_modules/dmzbot/dist-server/dmzbot.js")).toBe("npx dmzbot");
    expect(cliPrefix({ npm_command: "exec" }, "/repo/node_modules/vitest/vitest.mjs"), "another tool run by npx").toBe("dmzbot");
    expect(cliPrefix({ npm_lifecycle_event: "dmz" }, "/repo/server/dmzbot.ts")).toBe("pnpm dmz");
    expect(cliPrefix({ DMZ_CLI_PREFIX: "docker compose exec dmz dmzbot" }, "/app/dist-server/dmzbot.js")).toBe("docker compose exec dmz dmzbot");
    expect(cliPrefix({}, "/usr/lib/node_modules/dmzbot/dist-server/dmzbot.js")).toBe("dmzbot");
    expect(cliCommand("pair", {}, "C:\\Users\\me\\AppData\\Local\\npm-cache\\_npx\\9\\node_modules\\dmzbot\\x.js")).toBe("npx dmzbot pair");
  });
});

// A person's connections and the company's Composio key never reach a boxed process (2026-12-17-21): the box's mounts
// show neither, and a plan that would is refused before anything starts.
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { assertProcessPlanIsBrokered } from "./brokered-spawn.ts";
import { bwrapArgs, planBox, under, visibleInBox, type BoxRequest, type BoxSetup } from "./plan.ts";

const home = "/data", dataDir = "/data/.dmzbot";
const setup: BoxSetup = { dataDir, home, codeRoots: ["/app"], engineRoots: [], bridges: [], seccompFd: 3 };
const cwd = join(dataDir, "task-workspaces", "bot-a", "thread-1");
const plan = (request: Partial<BoxRequest> = {}) => planBox(setup, { command: "/usr/bin/claude", args: [], cwd, env: { HOME: home }, ...request });
const SECRETS = ["config.json", "people-connections/project-apps.json", "people-connections/mcp-keys.json", "people-connections/mcp-oauth/p_someone.json", "people-connections/grants.json"];
const spawn = (of: ReturnType<typeof plan>) => () => assertProcessPlanIsBrokered({ plan: of, env: {} }, { home, dataDir }, { isFile: () => false, isDirectory: () => false });

describe.skipIf(process.platform === "win32")("a boxed process and the connections", () => {
  it.each([
    ["a turn", {}],
    ["a process the bot's conversations share", { botThreads: true }],
    ["a turn in the bot's own folder", { cwd: join(dataDir, "workspaces", "bot-a") }],
    ["a turn in a project folder outside the data folder", { cwd: "/srv/project" }],
  ])("sees neither: %s", (_what, request) => {
    const made = plan(request as Partial<BoxRequest>);
    for (const secret of SECRETS) expect(visibleInBox(made, join(dataDir, secret)), secret).toBe("none");
    // And no mount's source holds them under another name.
    const args = bwrapArgs(made);
    for (let at = 0; at < args.length; at += 1) {
      if (!/^--(ro-)?bind(-try)?$/.test(args[at]!)) continue;
      const source = args[at + 1]!;
      for (const secret of SECRETS) {
        const held = under(join(dataDir, secret), source);
        if (held) expect(visibleInBox(made, join(args[at + 2]!, join(dataDir, secret).slice(source.length))), `${secret} through ${source}`).toBe("none");
      }
    }
    expect(spawn(made)).not.toThrow();
  });

  it.each(["people-connections", "people-connections/mcp-oauth"])("is refused where a folder setting points at %s", (inside) => {
    expect(spawn(plan({ cwd: join(dataDir, inside) }))).toThrow(/people-connections/);
  });
});

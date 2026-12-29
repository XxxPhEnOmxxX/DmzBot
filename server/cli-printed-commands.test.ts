// Every command the CLI prints is a command it accepts: a person pastes them as they are.
import { describe, expect, it } from "vitest";

import { parseArgs } from "./cli.ts";
import { HEADLESS_VERB_NAMES, routeCli, usage } from "./cli-usage.ts";

describe("printed commands", () => {
  it("every command and flag the usage text lists is one the CLI takes", () => {
    let command: string | null = null;
    const checked: string[] = [];
    for (const line of usage().split("\n")) {
      const head = /^ {2}dmzbot ([a-z][a-z-]*)/.exec(line);
      if (head) command = head[1]!;
      else if (!/^ {10,}/.test(line) || /^ {2}dmzbot -/.test(line)) command = null;
      if (!command || routeCli([command]).headless || HEADLESS_VERB_NAMES.has(command) || ["sentinel", "config", "owner", "identity", "messengers"].includes(command)) continue;
      const action = command === "browser" ? ["install"] : [];
      expect(parseArgs([command, ...action], {}), command).not.toHaveProperty("error");
      for (const [flag] of line.matchAll(/--[a-z][a-z-]*/g)) {
        const value = flag === "--public-url" ? "https://bots.example.com" : flag === "--port" ? "8800" : "x";
        const answers = [parseArgs([command, ...action, flag], {}), parseArgs([command, ...action, flag, value], {})];
        expect([command, flag, answers.every((answer) => "error" in answer && answer.error.includes("unknown argument"))]).toEqual([command, flag, false]);
        checked.push(`${command} ${flag}`);
      }
    }
    expect(checked).toEqual(expect.arrayContaining(["serve --public-url", "serve --port", "browser --with-deps"]));
  });

  it("says nothing of the commands that are gone", () => {
    expect(usage()).not.toMatch(/dmzbot (setup|start|service|account|pair|login|logout|servers|use|connect|token)\b|--lan|--domain|--no-pair|--no-open|--local/);
  });

  it("says how to run the CLI without sending anyone to npm, which does not carry DmzBot", () => {
    const text = usage();
    expect(text).toContain("Run it from a checkout with `pnpm dmz`, or in the Docker or Podman image with `dmzbot`. Node 26.14+ is required.");
    expect(text).not.toMatch(/\bnpx\b|\bnpm\b/);
  });

  it("writes commands the way the CLI was started", () => {
    expect(usage("docker compose exec dmz dmzbot")).toContain("  docker compose exec dmz dmzbot serve");
  });
});

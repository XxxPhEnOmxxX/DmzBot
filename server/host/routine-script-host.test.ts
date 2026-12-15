import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { routineScriptTools, type RoutineScriptHost } from "./routine-script-host.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function host(over: Partial<RoutineScriptHost> = {}): RoutineScriptHost & { minted: unknown[]; ended: string[] } {
  const root = mkdtempSync(join(tmpdir(), "dmz-script-host-"));
  dirs.push(root);
  const minted: unknown[] = [], ended: string[] = [];
  return {
    port: 1, begin: () => "gen-1", revoke: (threadId, generation) => { ended.push(`revoke ${threadId} ${generation}`); }, release: (turn) => { ended.push(`release ${turn.threadId}`); },
    mint: (capability) => { minted.push(capability); return "token"; },
    browserIntegration: async () => ({ integration: { env: { DMZ_BROWSER_TOKEN: "b" } } }),
    bot: (id) => (id === "own" ? { id, cwd: join(root, "own-folder") } : { id }),
    workspaceDir: (botId) => join(root, "bots", botId),
    minted, ended, ...over,
  };
}

describe("a routine script's run on this server", () => {
  it("makes a new bot's folder for its first command, and leaves a folder the person chose alone", () => {
    const h = host();
    const tools = routineScriptTools(h);
    const folder = tools.folder("new-bot");
    expect(folder.endsWith(join("bots", "new-bot"))).toBe(true);
    expect(existsSync(folder)).toBe(true);
    expect(tools.folder("own")).toContain("own-folder");
    expect(existsSync(tools.folder("own"))).toBe(false);
  });

  it("mints its capabilities as a turn of the bot's own, and ends them with what the turn held", () => {
    const h = host();
    const tools = routineScriptTools(h);
    const turn = { botId: "b", threadId: "routine-script-r1", generation: tools.open("b", "routine-script-r1") };
    tools.mint(turn, "connectors");
    tools.close(turn);
    expect(h.minted).toEqual([{ botId: "b", threadId: "routine-script-r1", generation: "gen-1", kind: "connectors", depth: 0, skillAuthoring: false, createdBots: 0, openedThreads: 0 }]);
    expect(h.ended).toEqual(["revoke routine-script-r1 gen-1", "release routine-script-r1"]);
  });

});

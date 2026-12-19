import { describe, expect, it, vi } from "vitest";

import { DmzBotApiError } from "../../scripts/mcp-base-url.ts";
import type { HeadlessIo } from "./output.ts";
import { runHeadless } from "./main.ts";

// A token cannot place a bot or a room in a team: the server refuses with 403 and the CLI says where to do it instead.
function run(argv: string[], refusal: Error) {
  const callTool = vi.fn(async () => { throw refusal; });
  const out: string[] = [];
  const err: string[] = [];
  const io: HeadlessIo = { out: (text) => out.push(text), err: (text) => err.push(text), readStdin: async () => "" };
  const request = vi.fn(async () => ({ bots: [{ id: "a", name: "a" }, { id: "b", name: "b" }] }));
  return runHeadless(argv, { env: { DMZBOT_URL: "http://127.0.0.1:19999", DMZBOT_TOKEN: "t" }, io, callTool: callTool as any, request: request as any })
    .then((code) => ({ code, err: err.join("\n"), callTool }));
}

describe("a team given with a token", () => {
  const sectionRefusal = () => new DmzBotApiError(403, `DmzBot API error (403): ${JSON.stringify({ error: 'forbidden: "section" is an admin\'s to set' })}`);

  it.each([
    ["new-bot", ["new-bot", "Mira", "--section", "Work"]],
    ["new-bot", ["new-bot", "Mira", "--team", "Work"]],
    ["new-channel", ["new-channel", "Room", "--members", "a,b", "--team", "Work"]],
  ])("%s exits 2 and names the sidebar and team apply", async (_verb, argv) => {
    const { code, err, callTool } = await run(argv, sectionRefusal());
    expect(callTool).toHaveBeenCalledTimes(1);
    expect(code).toBe(2);
    expect(err).toMatch(/sidebar/i);
    expect(err).toMatch(/team apply/);
  });

  it("leaves any other refusal as it was", async () => {
    const { code, err } = await run(["new-bot", "Mira"], new DmzBotApiError(403, "DmzBot API error (403): " + JSON.stringify({ error: 'forbidden: "model" is an admin\'s to set' })));
    expect(code).toBe(5);
    expect(err).not.toMatch(/team apply/);
  });
});

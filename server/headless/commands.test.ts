import { describe, expect, it, vi } from "vitest";

import { DmzBotApiError } from "../../scripts/mcp-base-url.ts";
import type { HeadlessIo } from "./output.ts";
import { runHeadless } from "./main.ts";

// `new-bot --team` names a group: the bot is made and then put in it. A token cannot move a bot, so it is refused
// before anything is made.
type Sent = { path: string; method: string; body?: unknown };
function run(argv: string[], routes: { org?: Error; gains?: Error; move?: Error; create?: Error; missing?: object[] } = {}) {
  const sent: Sent[] = [];
  const out: string[] = [];
  const err: string[] = [];
  const io: HeadlessIo = { out: (text) => out.push(text), err: (text) => err.push(text), readStdin: async () => "" };
  const callTool = vi.fn(async (name: string, args: unknown) => {
    sent.push({ path: `tool ${name}`, method: "TOOL", body: args });
    if (routes.create) throw routes.create;
    return { bot: { id: "new", name: "Mira" }, ...(routes.missing ? { missing: routes.missing } : {}), channel: { id: "room", name: "Mira" } };
  });
  const request = vi.fn(async (path: string, init: RequestInit = {}) => {
    sent.push({ path, method: init.method ?? "GET", ...(init.body ? { body: JSON.parse(String(init.body)) } : {}) });
    if (path === "/api/org" && routes.org) throw routes.org;
    if (path === "/api/org") return { units: [{ id: "w", parentId: null, name: "Work" }] };
    if (path === "/api/org/units/w/gains" && routes.gains) throw routes.gains;
    if (path === "/api/bots/new/unit" && routes.move) throw routes.move;
    return { bots: [{ id: "a", name: "a" }, { id: "b", name: "b" }] };
  });
  return runHeadless(argv, { env: { DMZBOT_URL: "http://127.0.0.1:19999", DMZBOT_TOKEN: "t" }, io, callTool: callTool as any, request: request as any })
    .then((code) => ({ code, out: out.join("\n"), err: err.join("\n"), callTool, sent }));
}
const refusal = (status: number, error: string) => new DmzBotApiError(status, `DmzBot API error (${status}): ${JSON.stringify({ error })}`);

describe("new-bot --team", () => {
  it("makes the bot and puts it in the group of that name, sending no department", async () => {
    const { code, out, sent } = await run(["new-bot", "Mira", "--team", "work"]);
    expect(code).toBe(0);
    expect(sent.filter((one) => one.method !== "GET")).toEqual([
      { path: "tool create_bot", method: "TOOL", body: { name: "Mira" } },
      { path: "/api/bots/new/unit", method: "PUT", body: { unitId: "w" } },
    ]);
    expect(out).toContain("Created Mira in the group Work");
  });

  it("refuses a token before anything is made, naming the Groups page and team apply", async () => {
    const { code, err, callTool } = await run(["new-bot", "Mira", "--team", "Work"], { gains: refusal(403, "forbidden") });
    expect(code).toBe(2);
    expect(callTool).not.toHaveBeenCalled();
    expect(err).toMatch(/Groups page/);
    expect(err).toMatch(/team apply/);
  });

  it.each([
    ["new-bot", ["new-bot", "Mira", "--team", "Work"], /Groups page/],
    ["bots delete", ["bots", "delete", "--team", "Work", "--dry-run"], /name the bots by name or id/],
  ])("%s with a token, which does not see groups, is refused and changes nothing", async (_verb, argv, hint) => {
    const { code, err, sent } = await run(argv, { org: refusal(403, "not allowed: only a signed-in person reads or changes groups") });
    expect(code).toBe(2);
    expect(err).toMatch(hint);
    expect(sent.filter((one) => one.method !== "GET")).toEqual([]);
  });

  it("refuses a group there is none of before anything is made", async () => {
    const { code, err, callTool } = await run(["new-bot", "Mira", "--team", "Nope"]);
    expect(code).not.toBe(0);
    expect(callTool).not.toHaveBeenCalled();
    expect(err).toContain('no group named "Nope"');
  });

  it("says the bot was made and is in no group when the move is refused", async () => {
    const { code, err } = await run(["new-bot", "Mira", "--team", "Work"], { move: refusal(409, "a group with bots and no members needs a responsible") });
    expect(code).not.toBe(0);
    expect(err).toMatch(/Mira was made \(id new\) and is in no group/);
    expect(err).toContain("needs a responsible");
  });

  it("leaves a refusal to create as it was", async () => {
    const { code, err } = await run(["new-bot", "Mira"], { create: refusal(403, 'forbidden: "model" is an admin\'s to set') });
    expect(code).toBe(5);
    expect(err).not.toMatch(/team apply/);
  });
});

describe("options that named a department", () => {
  it.each([
    ["new-bot", "Mira", "--section", "Work"],
    ["new-channel", "Desk", "--members", "a,b", "--team", "Work"],
    ["new-channel", "Desk", "--members", "a,b", "--section", "Work"],
  ])("%s %s is refused and nothing is made (%s %s)", async (...argv) => {
    const { code, callTool } = await run(argv);
    expect(code).toBe(2);
    expect(callTool).not.toHaveBeenCalled();
  });
});

describe("bots get", () => {
  it.each([
    ["none kept", {}, "full"],
    ["none kept, and the old switch off", { autoApprove: false }, "full"],
    ["only the old switch", { autoApprove: true }, "auto"],
    ["one kept", { approvalMode: "edits" }, "edits"],
    ["one this build does not know", { approvalMode: "someday" }, "ask"],
  ])("says the approval level the bot runs at: %s", async (_name, kept, level) => {
    const out: string[] = [], bots = [{ id: "a", name: "Ada", ...kept }];
    const io: HeadlessIo = { out: (text) => out.push(text), err: () => {}, readStdin: async () => "" };
    const request = vi.fn(async (path: string) => (path === "/api/org" ? { units: [] } : { bots }));
    expect(await runHeadless(["bots", "get", "Ada"], { env: { DMZBOT_URL: "http://127.0.0.1:19999", DMZBOT_TOKEN: "t" }, io, callTool: vi.fn() as any, request: request as any })).toBe(0);
    expect(out.join("\n")).toMatch(new RegExp(`approvals +${level}$`, "mu"));
  });
});

describe("new-bot --connect", () => {
  it("sends what to connect, and says what was not", async () => {
    const { code, out, sent } = await run(["new-bot", "Mira", "--connect", "images, computer"], { missing: [{ item: "computer", because: "computer", who: "bots.trust" }] });
    expect([code, sent]).toEqual([0, [{ path: "tool create_bot", method: "TOOL", body: { name: "Mira", connections: ["images", "computer"] } }]]);
    expect(out).toContain("Not connected: computer (it takes bots.trust)");
  });
  it("refuses an empty list before anything is made", async () => {
    const { code, sent } = await run(["new-bot", "Mira", "--connect", " , "]);
    expect([code, sent]).toEqual([2, []]);
  });
});

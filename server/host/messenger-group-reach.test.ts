import { describe, expect, it } from "vitest";

import { INTERNAL_ROUTES } from "../identity/internal-route-permissions.ts";
import type { GroupTool } from "../identity/messenger-groups.ts";
import { GROUP_ROUTES, mayInGroup, MATTER_ROUTES, routeInGroup, routeInMatter, type GroupCallOf, type GroupReach } from "./messenger-group-reach.ts";

const ROOT = "/api/internal/";

describe("an internal route in the turn of a group", () => {
  it("is decided on, each of them: a new one goes in the list, open or closed", () => {
    const all = INTERNAL_ROUTES.flatMap(({ methods, path }) => methods.map((method) => `${method} ${path.slice(ROOT.length)}`));
    expect(Object.keys(GROUP_ROUTES).sort()).toEqual([...new Set(all)].sort());
  });

  it("is closed when nobody decided, whatever it is called", () => {
    for (const path of ["new-tool", "constructor", "__proto__", "memory/else", "../memory"]) expect(routeInGroup("POST", ROOT + path), path).toBe("closed");
    expect(routeInGroup("DELETE", `${ROOT}memory`)).toBe("closed");
    expect(routeInGroup("POST", "/api/messengers")).toBe("closed");
  });

  it("opens the skills of the bot and the notes of its line, and nothing that acts, reads other conversations or runs a command", () => {
    expect(Object.entries(GROUP_ROUTES).filter(([, rule]) => rule === "open").map(([route]) => route).sort()).toEqual([
      "GET skill-read", "GET skills", "GET tool-result", "POST group-connections", "POST hook", "POST mcp-http/:kind", "POST memory", "POST tool-result", "POST tool-timing",
    ]);
    expect(Object.entries(GROUP_ROUTES).filter(([, rule]) => rule === "connection").map(([route]) => route).sort()).toEqual(["POST connectors/mcp", "POST mcp-call"]);
    expect(routeInGroup("POST", `${ROOT}mcp-http/agents`)).toBe("open");
  });
});

describe("an internal route in a conversation answered only about a matter", () => {
  it("is what carries the turn and the messenger tool, and nothing of the bot's memory, skills or connections", () => {
    expect([...MATTER_ROUTES].sort()).toEqual(["GET tool-result", "POST hook", "POST mcp-http/:kind", "POST messenger", "POST tool-result", "POST tool-timing"]);
    for (const route of MATTER_ROUTES) expect(Object.hasOwn(GROUP_ROUTES, route), route).toBe(true);
    expect([routeInMatter("POST", `${ROOT}messenger`), routeInMatter("POST", `${ROOT}mcp-http/agents`)]).toEqual([true, true]);
    for (const [method, path] of [["POST", "memory"], ["GET", "skills"], ["POST", "mcp-call"], ["POST", "group-connections"], ["POST", "write-first"], ["POST", "new-tool"]] as const) expect(routeInMatter(method, ROOT + path), path).toBe(false);
  });
});

describe("a call to a connection in the turn of a group", () => {
  const ana: GroupReach = { person: "ana" };
  const tools: GroupTool[] = [
    { bot: "sales", connection: "crm", mark: "read-act", reads: ["find_client"] },
    { bot: "sales", connection: "stock", mark: "act", reads: ["count"] },
    { bot: "support", connection: "tickets", mark: "read-act", reads: ["find_ticket"] },
  ];
  const call = (more: Partial<GroupCallOf> = {}): GroupCallOf => ({ bot: "sales", connection: "crm", tool: "find_client", cls: null, own: true, ...more });
  const REFUSED = { ok: false };

  it("reads without asking where that was let, and acts with a yes", () => {
    expect(mayInGroup(ana, tools, call())).toEqual({ ok: true, ask: false, result: "full" });
    for (const cls of ["write", "send-pay", "delete", "grant-access"] as const) {
      expect(mayInGroup(ana, tools, call({ tool: "change", cls })), cls).toEqual({ ok: true, ask: true, result: "full" });
      expect(mayInGroup(ana, tools, call({ connection: "stock", tool: "change", cls })), cls).toEqual({ ok: true, ask: true, result: "done-only" });
    }
  });

  it("asks about a tool that was shown as reading and acts now", () => {
    expect(mayInGroup(ana, tools, call({ cls: "write" }))).toEqual({ ok: true, ask: true, result: "full" });
  });

  it.each<[string, GroupReach | null, Partial<GroupCallOf>]>([
    ["someone from outside, to read", { outsider: true }, {}],
    ["someone from outside, to act", { outsider: true }, { cls: "write" }],
    ["nobody, to read", { nobody: true }, {}],
    ["nobody, to act", { nobody: true }, { cls: "write" }],
    ["who cannot be told", null, {}],
    ["a connection nobody marked", ana, { connection: "mail" }],
    ["a connection of another bot", ana, { connection: "tickets", tool: "find_ticket" }],
    ["reading, where it was only let act", ana, { connection: "stock", tool: "count" }],
    ["a tool that reads and came after the mark", ana, { tool: "list_debts" }],
    ["a person's own connection with the name of a marked one, to read", ana, { own: false }],
    ["a person's own connection with the name of a marked one, to act", ana, { own: false, cls: "write" }],
  ])("is refused for %s, in the same words", (_what, reach, more) => {
    const answer = mayInGroup(reach, tools, call(more));
    expect(answer).toMatchObject(REFUSED);
    expect(answer).toEqual(mayInGroup({ outsider: true }, tools, call()));
  });
});

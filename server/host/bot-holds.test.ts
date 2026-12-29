import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createBotHoldRoutes } from "../routes/bot-holds.ts";
import type { RouteContext } from "../routes/table.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { ownerTestSession } from "../testing/session.ts";
import { createBotHolds } from "./bot-holds.ts";

const dirs: string[] = [];
afterEach(async () => { for (const dir of dirs.splice(0)) await removeTempDir(dir); });

function setup() {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-bot-holds-"));
  dirs.push(dataDir);
  const bots: Array<{ id: string; name: string; unitId?: string }> = [
    { id: "ada", name: "Ada", unitId: "sales" },
    { id: "bo", name: "Bo", unitId: "sales" },
    { id: "cy", name: "Cy", unitId: "support" },
    { id: "di", name: "Di" },
  ];
  const changed = vi.fn();
  const units = new Map([["sales", { parentId: null, name: "Sales" }], ["support", { parentId: null, name: "Support" }]]);
  const make = () => createBotHolds({ dataDir, bots: () => bots, changed, units: () => units,
    line: (_language, key, params) => `${key}:${params.bot}${params.group ? `:${params.group}` : ""}` });
  return { dataDir, bots, changed, make };
}

describe("pausing a bot or a group", () => {
  it("pauses one bot, or every bot in a group, and says which way it was paused", () => {
    const { make, changed } = setup();
    const holds = make();
    expect(holds.heldBots()).toEqual([]);
    expect(holds.set("bot", "cy", true).newlyHeld).toEqual(["cy"]);
    expect(holds.set("unit", "sales", true).newlyHeld).toEqual(["ada", "bo"]);
    expect(holds.heldBots()).toEqual(["ada", "bo", "cy"]);
    expect(holds.held("di")).toBe(false);
    expect(holds.text("cy")).toBe("server.botHeld:Cy");
    expect(holds.text("ada")).toBe("server.botHeldGroup:Ada:Sales");
    expect(holds.text("di")).toBeNull();
    expect(holds.handoff("ada")).toContain("@Ada is paused by the person (its Sales group is paused)");
    expect(holds.handoff("di")).toBeNull();
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it("keeps the pause across restarts, in a file only this user reads", () => {
    const { make, dataDir } = setup();
    make().set("unit", "support", true);
    expect(make().heldBots()).toEqual(["cy"]);
    // Windows has no POSIX mode bits: Node reports 0o666 for any writable file there.
    if (process.platform !== "win32") expect(statSync(join(dataDir, "paused-bots.json")).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(join(dataDir, "paused-bots.json"), "utf8"))).toMatchObject({ bots: [], units: ["support"] });
  });

  it("resumes, and forgets a bot that is gone", () => {
    const { make } = setup();
    const holds = make();
    holds.set("bot", "di", true);
    holds.set("unit", "sales", true);
    expect(holds.set("unit", "sales", false).newlyHeld).toEqual([]);
    expect(holds.held("ada")).toBe(false);
    holds.forget("di");
    expect(holds.state()).toEqual({ bots: [] });
  });
});

describe("a group being put together", () => {
  /** Sales is being put together, with Field (Ed) below it. */
  function assembling() {
    const made = setup();
    const units = new Map<string, { parentId: string | null; name: string; assembling?: boolean }>([
      ["sales", { parentId: null, name: "Sales", assembling: true }], ["field", { parentId: "sales", name: "Field" }], ["support", { parentId: null, name: "Support" }],
    ]);
    made.bots.push({ id: "ed", name: "Ed", unitId: "field" });
    const holds = createBotHolds({ dataDir: made.dataDir, bots: () => made.bots, changed: made.changed, units: () => units,
      line: (_language, key, params) => `${key}:${params.bot}${params.group ? `:${params.group}` : ""}` });
    return { holds, units };
  }

  it("holds its bots and those below, and is no pause: resuming it or every bot does not end it", () => {
    const { holds, units } = assembling();
    expect(holds.heldBots()).toEqual(["ada", "bo", "ed"]);
    expect(holds.state()).toEqual({ bots: [] });
    expect(holds.groupPause("sales")).toEqual({ paused: false, above: null });
    holds.set("all", "", true);
    holds.set("unit", "sales", true);
    holds.set("all", "", false);
    holds.set("unit", "sales", false);
    expect(holds.heldBots()).toEqual(["ada", "bo", "ed"]);
    holds.set("unit", "sales", true);
    units.get("sales")!.assembling = false;
    expect(holds.heldBots()).toEqual(["ada", "bo", "ed"]);
    holds.set("unit", "sales", false);
    expect(holds.heldBots()).toEqual([]);
  });

  it("keeps a group below that is still being put together held once the one above is active", () => {
    const { holds, units } = assembling();
    units.get("field")!.assembling = true;
    units.get("sales")!.assembling = false;
    expect(holds.heldBots()).toEqual(["ed"]);
  });

  it("says so only to who manages the group: anyone else, a bot and nobody read the words of the pause", () => {
    const { holds } = assembling();
    const paused = "server.botHeldGroup:Ed:Sales";
    expect(holds.text("ed", "en", { manages: (unit) => unit === "sales" })).toBe("server.botAssembling:Ed:Sales");
    expect(holds.text("ed", "en", { manages: (unit) => unit === "field" })).toBe(paused);
    expect(holds.text("ed", "en")).toBe(paused);
    expect(holds.handoff("ed")).toBe(assembled("Ed"));
    // What the same bot answers when the group is only paused, byte for byte.
    function assembled(name: string) {
      const { make } = setup(), held = make();
      held.set("unit", "sales", true);
      return held.handoff("ada")!.replaceAll("Ada", name);
    }
  });

  it("tells the screens when the groups change who is held, and only then", () => {
    const made = setup(), units = new Map([["sales", { parentId: null, name: "Sales", assembling: true }]]);
    const holds = createBotHolds({ dataDir: made.dataDir, bots: () => made.bots, changed: made.changed, units: () => units, line: (_language, key) => key });
    holds.groupsChanged();
    holds.groupsChanged();
    expect(made.changed).toHaveBeenCalledTimes(1);
    units.get("sales")!.assembling = false;
    holds.groupsChanged();
    expect(made.changed).toHaveBeenCalledTimes(2);
  });

  it("tells what holds a bot apart: the pause first, when both do", () => {
    const { holds } = assembling();
    expect(holds.assemblingOf("ed")).toBe("sales");
    expect(holds.assemblingOf("cy")).toBeNull();
    holds.set("bot", "ed", true);
    expect(holds.assemblingOf("ed")).toBeNull();
    expect(holds.text("ed", "en", { manages: () => true })).toBe("server.botHeld:Ed");
  });
});

describe("pausing every bot", () => {
  it("holds every bot, says so, survives a restart, and ending it leaves the earlier pauses in place", () => {
    const { make, dataDir, bots } = setup();
    const holds = make();
    holds.set("bot", "cy", true);
    expect(holds.set("all", "", true).newlyHeld).toEqual(["ada", "bo", "di"]);
    expect(holds.state()).toEqual({ bots: ["cy"], all: true });
    expect(holds.heldBots()).toEqual(["ada", "bo", "cy", "di"]);
    expect(holds.text("cy")).toBe("server.botHeldAll:Cy");
    expect(holds.handoff("di")).toContain("@Di is paused by the person (every bot is paused)");
    bots.push({ id: "ed", name: "Ed" });
    expect(holds.held("ed")).toBe(true);
    expect(JSON.parse(readFileSync(join(dataDir, "paused-bots.json"), "utf8"))).toMatchObject({ bots: ["cy"], all: true });
    expect(make().heldBots()).toEqual(["ada", "bo", "cy", "di", "ed"]);
    expect(holds.set("all", "", true).newlyHeld).toEqual([]);

    expect(holds.set("all", "", false).newlyHeld).toEqual([]);
    expect(holds.state()).toEqual({ bots: ["cy"] });
    expect(holds.heldBots()).toEqual(["cy"]);
    expect(holds.text("cy")).toBe("server.botHeld:Cy");
    expect(make().state()).toEqual({ bots: ["cy"] });
  });
});

describe("a pause file that cannot be read", () => {
  const copies = (dataDir: string) => readdirSync(dataDir).filter((name) => name.startsWith("paused-bots.json.unreadable-"));

  it.each([
    ["is not JSON", "{\"bots\": [\"cy\"], "],
    ["is not an object", "null"],
    ["holds something else where a list goes", "{\"bots\": \"cy\"}"],
    ["holds something else where the all pause goes", "{\"bots\": [], \"all\": \"yes\"}"],
  ])("keeps every bot paused, says so in the log and keeps a copy, when it %s", (_case, content) => {
    const { make, dataDir } = setup();
    const file = join(dataDir, "paused-bots.json");
    writeFileSync(file, content);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const holds = make();
    expect(holds.heldBots()).toEqual(["ada", "bo", "cy", "di"]);
    expect(holds.state()).toEqual({ bots: [], all: true });
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0]![0])).toContain(file);
    expect(copies(dataDir).map((name) => readFileSync(join(dataDir, name), "utf8"))).toEqual([content]);
    expect(readFileSync(file, "utf8")).toBe(content);

    expect(holds.set("all", "", false).state).toEqual({ bots: [] });
    expect(make().heldBots()).toEqual([]);
    expect(copies(dataDir)).toHaveLength(1);
    log.mockRestore();
  });

  it("does not replace a file it could not copy, and stays paused", () => {
    const { make, dataDir } = setup();
    // A folder where the file goes can be neither read nor copied.
    mkdirSync(join(dataDir, "paused-bots.json"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const holds = make();
    expect(() => holds.set("all", "", false)).toThrow(expect.objectContaining({ status: 503 }));
    expect(holds.state()).toEqual({ bots: [], all: true });
    expect(statSync(join(dataDir, "paused-bots.json")).isDirectory()).toBe(true);
    log.mockRestore();
  });

  it("says nothing when there is no file yet", () => {
    const { make } = setup();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(make().heldBots()).toEqual([]);
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });
});

describe("the pause routes", () => {
  function call(routes: ReturnType<typeof createBotHoldRoutes>, method: string, body?: unknown, path = "/api/paused") {
    const out: { status?: number; body?: Record<string, unknown> } = {};
    return routes({ req: {} as never, res: {} as never, url: new URL(`http://x${path}`), path, method, auth: ownerTestSession(),
      json: ((_res: unknown, status: number, value: Record<string, unknown>) => { out.status = status; out.body = value; }) as never,
      readBody: (async () => body) as never,
    } as RouteContext).then(() => out);
  }

  it("pauses, stops only the bots that just became paused, records it, and resumes without stopping anything", async () => {
    const { make } = setup();
    const holds = make();
    const stop = vi.fn(async (ids: readonly string[]) => ids.length);
    const audit = vi.fn();
    const routes = createBotHoldRoutes({ groups: { name: () => null, manages: () => false }, holds, stop, audit, bots: () => ["ada", "bo"],
      named: (id) => ({ ada: "Ada", bo: "Bo" } as Record<string, string>)[id] ?? null });

    expect(await call(routes, "POST", { kind: "bot", id: "ada", paused: true })).toMatchObject({ status: 200, body: { bots: ["ada"], heldBots: ["ada"], stopped: 1 } });
    expect(await call(routes, "POST", { kind: "bot", id: "bo", paused: true })).toMatchObject({ status: 200, body: { heldBots: ["ada", "bo"], stopped: 1 } });
    expect(stop.mock.calls).toEqual([[["ada"]], [["bo"]]]);
    expect(await call(routes, "POST", { kind: "bot", id: "bo", paused: false })).toMatchObject({ status: 200, body: { heldBots: ["ada"], stopped: 0 } });
    expect(stop).toHaveBeenCalledTimes(2);
    expect(audit.mock.calls.map(([entry]) => entry)).toEqual([
      { kind: "bot", id: "ada", name: "Ada", paused: true },
      { kind: "bot", id: "bo", name: "Bo", paused: true },
      { kind: "bot", id: "bo", name: "Bo", paused: false },
    ]);
    expect(await call(routes, "GET")).toMatchObject({ status: 200, body: { bots: ["ada"], heldBots: ["ada"] } });
    expect(await call(routes, "POST", { kind: "department", id: "Sales", paused: true })).toMatchObject({ status: 400 });
    expect(await call(routes, "POST", { kind: "bot", id: "nobody", paused: true })).toMatchObject({ status: 404 });
    expect(await call(routes, "POST", { kind: "room", id: "x", paused: true })).toMatchObject({ status: 400 });
  });

  it("pauses every bot in one call, stops the ones that were still working, and records it", async () => {
    const { make } = setup();
    const holds = make();
    holds.set("bot", "ada", true);
    const stop = vi.fn(async (ids: readonly string[]) => ids.length);
    const audit = vi.fn();
    const named = vi.fn(() => null);
    const routes = createBotHoldRoutes({ groups: { name: () => null, manages: () => false }, holds, stop, audit, named, bots: () => ["ada", "bo", "cy", "di"] });

    expect(await call(routes, "POST", { kind: "all", paused: true })).toMatchObject({ status: 200, body: { all: true, bots: ["ada"], heldBots: ["ada", "bo", "cy", "di"], stopped: 3 } });
    expect(stop.mock.calls).toEqual([[["bo", "cy", "di"]]]);
    expect(await call(routes, "GET")).toMatchObject({ status: 200, body: { all: true, heldBots: ["ada", "bo", "cy", "di"] } });
    const resumed = await call(routes, "POST", { kind: "all", paused: false });
    expect(resumed).toMatchObject({ status: 200, body: { bots: ["ada"], heldBots: ["ada"], stopped: 0 } });
    expect(resumed.body).not.toHaveProperty("all");
    expect(stop).toHaveBeenCalledTimes(1);
    expect(named).not.toHaveBeenCalled();
    expect(audit.mock.calls.map(([entry]) => entry)).toEqual([
      { kind: "all", id: "all", name: "Every bot", paused: true },
      { kind: "all", id: "all", name: "Every bot", paused: false },
    ]);
    expect(await call(routes, "POST", { kind: "all" })).toMatchObject({ status: 400 });
  });

  it("stops every bot's work, or some bots', without pausing any of them", async () => {
    const { make } = setup();
    const holds = make();
    const stop = vi.fn(async (ids: readonly string[]) => ids.length * 2);
    const audit = vi.fn();
    const routes = createBotHoldRoutes({ groups: { name: () => null, manages: () => false }, holds, stop, audit, bots: () => ["ada", "bo"],
      named: (id) => ({ ada: "Ada", bo: "Bo" } as Record<string, string>)[id] ?? null });

    expect(await call(routes, "POST", { all: true }, "/api/turns/stop")).toEqual({ status: 200, body: { botIds: ["ada", "bo"], stopped: 4 } });
    expect(await call(routes, "POST", { botIds: ["bo", "bo"] }, "/api/turns/stop")).toEqual({ status: 200, body: { botIds: ["bo"], stopped: 2 } });
    expect(await call(routes, "POST", { botIds: ["bo", "nobody"] }, "/api/turns/stop")).toMatchObject({ status: 404, body: { missing: ["nobody"] } });
    expect(await call(routes, "POST", { all: false }, "/api/turns/stop")).toMatchObject({ status: 400 });
    expect(stop.mock.calls).toEqual([[["ada", "bo"]], [["bo"]]]);
    expect(holds.heldBots()).toEqual([]);
    expect(audit).not.toHaveBeenCalled();
  });
});

describe("pausing a group", () => {
  const units = new Map([["south", { parentId: null, name: "Sul" }], ["desk", { parentId: "south", name: "Balcão" }], ["north", { parentId: null, name: "Norte" }]]);
  const grouped = () => {
    const dataDir = mkdtempSync(join(tmpdir(), "dmz-group-holds-"));
    dirs.push(dataDir);
    const bots = [{ id: "ada", name: "Ada", unitId: "south" }, { id: "bo", name: "Bo", unitId: "desk" }, { id: "cy", name: "Cy", unitId: "north" }, { id: "di", name: "Di" }];
    return () => createBotHolds({ dataDir, bots: () => bots, units: () => units, changed: () => {},
      line: (_language, key, params) => `${key}:${params.bot}${params.group ? `:${params.group}` : ""}` });
  };

  it("holds the group and the groups below it, never the one above or beside, and survives a restart", () => {
    const make = grouped();
    const holds = make();
    expect(holds.set("unit", "desk", true).newlyHeld).toEqual(["bo"]);
    expect(holds.set("unit", "south", true).newlyHeld).toEqual(["ada"]);
    expect(make().heldBots()).toEqual(["ada", "bo"]);
    expect(holds.text("ada")).toBe("server.botHeldGroup:Ada:Sul");
    expect(holds.text("bo")).toBe("server.botHeldGroup:Bo:Balcão");
    expect(holds.handoff("bo")).toContain("its Balcão group is paused");
    holds.set("all", "all", true);
    holds.set("all", "all", false);
    holds.set("bot", "cy", true);
    holds.set("unit", "south", false);
    expect(holds.state()).toEqual({ bots: ["cy"], units: ["desk"] });
    expect(holds.heldBots()).toEqual(["bo", "cy"]);
  });
});

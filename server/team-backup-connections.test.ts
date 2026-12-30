// What a restored bot has connected (2026-12-27-89): what its file lists, as far as whoever restores it may connect it.
import { beforeEach, describe, expect, it } from "vitest";
import { rmSync } from "node:fs";

import type { ConnectionId } from "../shared/connections.ts";
import type { Permission } from "../shared/identity/permissions.ts";
import { DATA_DIR } from "./config.ts";
import { hasBrowser, readBy, withConnections } from "./connections.ts";
import type { Connecting } from "./host/may-connect.ts";
import { RoutineManager } from "./routines.ts";
import { Store } from "./store.ts";
import { type Restoring, restoredStart } from "./team-backup-connections.ts";
import { importedLimits } from "./team-backup-fields.ts";
import { createTeamBackup, importTeamBackup, previewTeamBackup } from "./team-backup.ts";

const ANA = "p_aaaaaaaaaaaaaaaaaaaaaa";
const selection = { instanceId: "fixture", model: "fixture-model" };
beforeEach(() => rmSync(DATA_DIR, { recursive: true, force: true }));

const world = () => {
  const store = new Store(() => selection);
  const routines = new RoutineManager({ botState: () => "ready", goalState: () => "ready", createTask: (id, title) => store.createTask(id, title), startTurn: async () => { throw new Error("never"); } });
  const bot = store.createBot({ name: "Caixa" }, { seedMessages: false });
  return { store, routines, bot, file: () => JSON.parse(JSON.stringify(createTeamBackup(store, [], "Equipe"))) };
};
/** Ana, holding `permissions`, who owns what she restores. */
const by = (permissions: Permission[], more: Partial<Restoring> = {}) => {
  const asked: [string, string[]][] = [];
  const who = (): Connecting => ({ person: ANA, holds: (one) => permissions.includes(one), edits: true, responds: false });
  return { asked, restoring: { who, held: null, floor: undefined, profileOff: () => [], open: (bot, items) => void asked.push([bot, [...items]]), ...more } satisfies Restoring };
};
const restore = ({ store, routines }: ReturnType<typeof world>, file: unknown, restoring: Restoring) => {
  const answer = importTeamBackup(store, routines, file, selection, { createdBy: ANA, restoring });
  return { bot: store.bot(answer.bots[0]!.id)!, said: answer.reconnected[0]! };
};
const ALL: Permission[] = ["bots.manage", "bots.trust"];

describe("a restored bot's connections", () => {
  it("come back whole for who may connect them all, in an order of their own and with nothing missing", () => {
    const here = world(), { restoring, asked } = by(ALL);
    here.store.patchBot(here.bot.id, { connections: ["images", "browser", "computer"] });
    const { bot, said } = restore(here, here.file(), restoring);
    expect(bot.connections).toEqual(["images", "browser", "computer"]);
    expect(said).toEqual({ bot: bot.id, name: "Caixa 2", connected: ["images", "browser", "computer"], missing: [] });
    expect(asked).toEqual([]);
  });

  it("bring the built-in skills back with the rest", () => {
    const here = world(), { restoring } = by([]);
    here.store.patchBot(here.bot.id, { connections: ["dmzbot-docs", "social-posts"] });
    expect(restore(here, here.file(), restoring).bot.connections).toEqual(["dmzbot-docs", "social-posts"]);
  });

  it("come back in part for who may connect part, and the rest is asked for", () => {
    const here = world(), { restoring, asked } = by([]);
    here.store.patchBot(here.bot.id, { connections: ["images", "computer"] });
    const { bot, said } = restore(here, here.file(), restoring);
    expect(bot.connections).toEqual(["images"]);
    expect(said.missing).toEqual([{ item: "computer", because: "computer", who: "bots.trust" }]);
    expect(asked).toEqual([[bot.id, ["computer"]]]);
  });

  it("never go past the floor in the file, for its owner", () => {
    const here = world(), { restoring } = by([]);
    here.store.patchBot(here.bot.id, { connections: ["images", "pages"] });
    const file = here.file();
    Object.assign(file.bots[0], { toolsOff: ["images"], managerLimits: { toolsOff: ["images"] } });
    const { bot, said } = restore(here, file, restoring);
    expect(bot).toMatchObject({ connections: ["pages"], toolsOff: ["images"], managerLimits: { toolsOff: ["images"] } });
    expect(said.missing).toEqual([{ item: "images", because: "manager-limit", who: "manages-bot" }]);
  });

  it("never go past the administrator's default, which is a floor under the bot as in one just made", () => {
    const here = world(), held = { toolsOff: ["images" as const], browser: false }, { restoring } = by([], { held, floor: held });
    here.store.patchBot(here.bot.id, { connections: ["images", "pages", "browser"] });
    const file = here.file();
    Object.assign(file.bots[0], { toolsOff: ["voice"], managerLimits: { toolsOff: ["voice"] } });
    const { bot, said } = restore(here, file, restoring);
    expect(bot).toMatchObject({ connections: ["pages"], browser: false, managerLimits: { browser: false } });
    for (const list of [bot.toolsOff, bot.managerLimits!.toolsOff]) expect([...list!].sort()).toEqual(["images", "voice"]);
    expect(said.missing.map(({ item, because }) => [item, because])).toEqual([["images", "manager-limit"], ["browser", "manager-limit"]]);
  });

  it("are none for a file that lists none, or when nobody is said to restore it", () => {
    const here = world(), file = here.file();
    expect(file.bots[0]).not.toHaveProperty("connections");
    expect(restore(here, file, by(ALL).restoring).bot.connections).toBeUndefined();
    file.bots[0].connections = ["images"];
    const { bots, reconnected } = importTeamBackup(here.store, here.routines, file, selection);
    expect(bots[0]!.connections).toBeUndefined();
    expect(reconnected).toEqual([]);
  });

  it("refuse the whole file when one has a name nobody knows", () => {
    const here = world(), file = here.file(), before = here.store.bots.length;
    file.bots[0].connections = ["images", "telepathy"];
    expect(() => restore(here, file, by(ALL).restoring)).toThrow(/Invalid backup/);
    expect(here.store.bots).toHaveLength(before);
  });

  it("leave no bot behind when what is missing cannot be kept", () => {
    const here = world(), before = here.store.bots.length;
    here.store.patchBot(here.bot.id, { connections: ["computer"] });
    const { restoring } = by([], { open: () => { throw new Error("cannot be kept"); } });
    expect(() => restore(here, here.file(), restoring)).toThrow("cannot be kept");
    expect(here.store.bots).toHaveLength(before);
  });
});

describe("where a restored bot works", () => {
  const started = (source: object, permissions: Permission[], connected: (bot: { connections?: readonly ConnectionId[] }, id: ConnectionId) => boolean) =>
    restoredStart({ name: "Caixa", ...source }, { createdBy: ANA }, by(permissions).restoring, readBy(connected)).patch;
  const inEffect = (bot: { connections?: readonly ConnectionId[] }, id: ConnectionId) => bot.connections?.includes(id) ?? false;

  it("is said by its connections once they have effect: a limit comes back only where there was one", () => {
    expect(started({}, ALL, inEffect)).toMatchObject({ browser: undefined, computer: undefined });
    expect(started({ connections: ["browser", "computer"] }, ALL, inEffect)).toMatchObject({ browser: undefined, computer: undefined });
    expect(started({ connections: ["browser", "computer"], browser: false, computer: "off" }, ALL, inEffect)).toMatchObject({ connections: ["browser"], browser: false, computer: "off" });
  });

  it("stays closed until then for what is not connected, which would be read as open", () => {
    const allOpen = () => true;
    expect(started({}, ALL, allOpen)).toMatchObject({ browser: false, computer: "off" });
    expect(started({ connections: ["browser", "computer"] }, [], allOpen)).toMatchObject({ browser: undefined, computer: "off" });
    expect(started({ connections: ["browser", "computer"] }, ALL, allOpen)).toMatchObject({ browser: undefined, computer: undefined });
  });

  it("stays closed on a bot restored before connections took effect, whatever is connected to it afterwards", () => {
    // The record as that restore wrote it, then read by the server as it reads now.
    const record = { name: "Caixa", ...started({}, ALL, () => true) };
    for (const connections of [[], ["browser", "computer"]] as ConnectionId[][]) {
      expect(hasBrowser({ ...record, connections })).toBe(false);
      expect(record.computer).toBe("off");
    }
    // Someone turned it off, so it is not the bot's to ask for; only who may reopen it does, by saying so.
    expect(withConnections(record).notConnected).not.toContain("browser");
    expect(withConnections(record).notConnected).toContain("computer");
  });

  it("goes in the file as a limit and never by its name", () => {
    const here = world();
    here.store.patchBot(here.bot.id, { browser: false, computer: "off" });
    expect(here.file().bots[0]).toMatchObject({ browser: false, computer: "off" });
    here.store.patchBot(here.bot.id, { browser: true, computer: "cloud" });
    for (const field of ["browser", "computer"]) expect(here.file().bots[0]).not.toHaveProperty(field);
    // Named by hand, they give nothing.
    expect(started({ browser: true, computer: "cloud" }, ALL, () => true)).toMatchObject({ browser: false, computer: "off" });
    expect(started({ browser: true, computer: "cloud" }, ALL, inEffect)).toMatchObject({ browser: undefined, computer: undefined });
  });

  it("does not change what a package's bot starts with", () => {
    expect(importedLimits({ name: "Pacote" })).toEqual({ approvalMode: "ask", autoApprove: false, composio: false, connectorTools: {}, mcpServers: [], computer: "off", browser: false });
  });
});

describe("the summary before restoring", () => {
  it("says what restoring says, and makes nothing", () => {
    const here = world(), { restoring, asked } = by([]);
    here.store.patchBot(here.bot.id, { connections: ["images", "computer"] });
    const file = here.file(), before = structuredClone(here.store.bots);
    const { bots } = previewTeamBackup(here.store, file, restoring, { createdBy: ANA });
    expect([here.store.bots, asked]).toEqual([before, []]);
    const { bot: _id, ...said } = restore(here, file, restoring).said;
    expect(bots).toEqual([said]);
  });
});

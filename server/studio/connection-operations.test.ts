import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { ConnectionId } from "../../shared/connections.ts";
import { floorAfter } from "../manager-limits.ts";
import { activePerson, temporaryIdentity } from "../identity/test-fixtures.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { BotRecord } from "../store.ts";
import "../server-line-packs.ts";
import { createStudioOperations, OWN_UNDO_MS, StudioRefusal, type OperationFamily } from "./apply.ts";
import { createChanges } from "./changes.ts";
import { connectionFamily } from "./connection-operations.ts";
import type { StudioViewer } from "./structure.ts";

let identity: ReturnType<typeof temporaryIdentity>, ids: Record<"owner" | "boss" | "other", string>, bot: BotRecord, actor: keyof typeof ids, later: number, level: string, seen: boolean;
let between: () => void, denials: string[][], saves: number;
/** What each person holds as the change is made. */
let held: string[];

const viewer = (as: keyof typeof ids, ...permissions: string[]): StudioViewer => {
  actor = as;
  held = permissions;
  return {
    person: personKeyOf(ids[as]),
    auth: { kind: "session", via: "cookie", session: { id: "s", userId: ids[as] }, principal: { permissions: new Set(permissions) } } as unknown as RequestAuth,
    visible: { bot: () => seen, level: () => (as === "owner" ? "edit" : level), responsibleFor: () => false } as unknown as StudioViewer["visible"],
  };
};
const interrupted = (family: OperationFamily): OperationFamily => ({ ...family, rehearse: async (...args) => { const outcome = await family.rehearse(...args); between(); return outcome; } });
const make = () => createStudioOperations({
  families: [interrupted(connectionFamily({
    bots: () => [bot], profileOff: (one) => (one.capabilityProfile ? ["images"] : []),
    responds: () => false,
    save(who, one, patch) {
      saves++;
      const manages = held.includes("bots.manage"), after = { ...one, ...patch } as BotRecord;
      bot = { ...after, ...(manages ? { managerLimits: floorAfter(one, after, () => [], one.createdBy !== who.person) } : {}) };
    },
    denied: (_who, _bot, items) => { denials.push([...items]); },
  }))],
  asNow: (who) => ({ ...who, auth: { ...who.auth, principal: { permissions: new Set(held) } } as unknown as RequestAuth }),
  nodeName: () => "Till", changes: createChanges(identity.db), version: () => 1, personId: () => ids[actor], now: () => Date.now() + later,
});
const refused = async (work: Promise<unknown>) => {
  try { await work; } catch (error) { if (error instanceof StudioRefusal) return { status: error.status, code: error.code, params: error.params }; throw error; }
  throw new Error("it was not refused");
};
const connect = (...items: string[]) => [{ op: "connect_bot", bot: "till", items }], disconnect = (...items: string[]) => [{ op: "disconnect_bot", bot: "till", items }];
const yes = async (service: ReturnType<typeof make>, who: StudioViewer, operations: object[]) => service.apply(who, operations, (await service.preview(who, operations)).mark);

beforeEach(() => {
  identity = temporaryIdentity();
  ids = { owner: activePerson(identity.db, "owner@x.test", "member").id, boss: activePerson(identity.db, "boss@x.test", "admin").id, other: activePerson(identity.db, "other@x.test", "member").id };
  bot = { id: "till", name: "Till", createdBy: personKeyOf(ids.owner) } as BotRecord;
  later = 0; level = "chat"; seen = true; between = () => {}; denials = []; saves = 0;
});
afterEach(() => identity.close());

describe("connecting", () => {
  it("shows what it gives, waits for the yes, and is undone", async () => {
    const service = make(), owner = viewer("owner"), preview = await service.preview(owner, connect("images", "browser"));
    expect(preview).toMatchObject({ confirm: true, undoable: true, gains: [{ family: "capability", text: expect.stringContaining("Images and video") }, { family: "capability", text: expect.stringMatching(/browser/i) }], losses: [] });
    expect(await refused(service.apply(owner, connect("images", "browser")))).toMatchObject({ status: 409, code: "confirm" });
    expect(saves).toBe(0);
    const { change } = await service.apply(owner, connect("images", "browser"), preview.mark);
    expect(bot.connections).toEqual(["images", "browser"]);
    await service.undo(owner, change!);
    expect(bot.connections ?? []).toEqual([]);
  });

  it("adds to what there is, and says nothing changed when it is all there", async () => {
    const service = make(), owner = viewer("owner");
    bot.connections = ["pages"];
    await yes(service, owner, connect("images", "pages"));
    expect(bot.connections).toEqual(["pages", "images"]);
    expect(await service.apply(owner, connect("images"))).toEqual({ change: null, undoable: false });
    expect(saves).toBe(1);
  });

  it("refuses the whole call for one item, names it, and is recorded", async () => {
    expect(await refused(make().preview(viewer("owner"), connect("images", "computer")))).toMatchObject({ status: 403, code: "denied", params: { what: expect.stringMatching(/computer/i) } });
    expect([bot.connections, denials]).toEqual([undefined, [["computer"]]]);
  });

  it("changes nothing when the permission went away between the preview and the yes", async () => {
    const service = make(), boss = viewer("boss", "bots.manage"), { mark } = await service.preview(boss, connect("images"));
    between = () => { held = []; };
    expect(await refused(service.apply(boss, connect("images"), mark))).toMatchObject({ status: 403, code: "denied" });
    expect([bot.connections, saves, denials]).toEqual([undefined, 0, [["images"]]]);
  });

  it.each([["unknown", ["laser"]], ["always there", ["memory"]], ["twice", ["images", "images"]], ["none", []]] as [string, string[]][])("refuses an item that is %s", async (_name, items) => {
    expect(await refused(make().preview(viewer("owner"), connect(...items)))).toMatchObject({ status: 400, code: "invalid" });
  });

  it("answers for a bot they don't see as for none", async () => {
    seen = false;
    expect(await refused(make().preview(viewer("other"), connect("images")))).toMatchObject({ status: 404, code: "missing" });
  });
});

describe("what both say", () => {
  it("is that it applies from the next message, which may take longer; not when nothing changes", async () => {
    bot.connections = ["images"];
    const said = async (operations: object[]) => (await make().preview(viewer("owner"), operations)).lines.join("\n");
    expect(await said(connect("pages"))).toMatch(/next message.*few seconds longer/);
    expect(await said(disconnect("images"))).toMatch(/next message.*few seconds longer/);
    expect(await said(connect("images"))).not.toMatch(/next message/);
  });
});

describe("a limit and a connection", () => {
  it("stays: connecting says which one still closes it", async () => {
    Object.assign(bot, { toolsOff: ["images"], browser: false, toolScope: { allow: ["native:Bash"] } });
    const { lines } = await make().preview(viewer("owner"), connect("images", "browser", "pages"));
    expect(lines.join("\n")).toMatch(/Images and video.*switched off[\s\S]*browser.*switched off[\s\S]*Pages and apps.*selection/i);
    await yes(make(), viewer("owner"), connect("images", "browser"));
    expect(bot).toMatchObject({ connections: ["images", "browser"], toolsOff: ["images"], browser: false });
  });

  it("of who manages the bot refuses the owner and says whose it is", async () => {
    bot.managerLimits = { toolsOff: ["images"] };
    bot.toolsOff = ["images"];
    const service = make();
    await expect(service.preview(viewer("owner"), connect("images"))).rejects.toMatchObject({ status: 403, line: "server.studio.connection.refused.managerLimit" });
    await yes(service, viewer("boss", "bots.manage"), connect("images"));
    expect(bot).toMatchObject({ connections: ["images"], toolsOff: [] });
    expect(bot.managerLimits).toBeUndefined();
  });
});

describe("who manages the bot connecting what was closed on it", () => {
  const boss = () => viewer("boss", "bots.manage");

  it("opens only the limit in the floor, of the item asked, and says which before the yes and after it", async () => {
    Object.assign(bot, { toolsOff: ["images", "pages"], browser: false, managerLimits: { toolsOff: ["images", "pages"], browser: false } });
    const service = make(), { lines, mark } = await service.preview(boss(), connect("images"));
    const opens = lines.filter((line) => /opens it again/.test(line));
    expect(opens).toEqual([expect.stringMatching(/Images and video.*Till/)]);
    expect(await service.apply(boss(), connect("images"), mark)).toMatchObject({ notice: opens[0] });
    expect(bot).toMatchObject({ connections: ["images"], toolsOff: ["pages"], browser: false, managerLimits: { toolsOff: ["pages"], browser: false } });
  });

  it.each<[string, string, Partial<BotRecord>]>([
    ["the switch its owner turned off", "images", { toolsOff: ["images"] }],
    ["the browser its owner turned off", "browser", { browser: false }],
    ["the selection of tools", "images", { toolScope: { allow: ["native:Bash"] } }],
    ["the permission for research", "research", { xResearch: false }],
    ["the profile nobody put in the floor", "images", { capabilityProfile: "support" }],
  ])("leaves %s, and says it still closes", async (_name, item, limits) => {
    Object.assign(bot, limits);
    const service = make(), { lines, mark } = await service.preview(boss(), connect(item));
    expect(lines.join("\n")).toMatch(/stays off/);
    expect(lines.join("\n")).not.toMatch(/opens it again/);
    expect(await service.apply(boss(), connect(item), mark)).not.toHaveProperty("notice");
    expect(bot).toMatchObject({ connections: [item], ...limits });
    expect(bot.toolsOn).toBeUndefined();
  });

  it("opens the profile they chose for that item alone, and leaves what its owner switched off besides", async () => {
    Object.assign(bot, { capabilityProfile: "support", toolsOff: ["images"], managerLimits: { capabilityProfile: "support", toolsOn: [] } });
    const service = make(), { lines } = await service.preview(boss(), connect("images"));
    expect(lines.join("\n")).toMatch(/profile.*opens it again[\s\S]*switched off in the bot itself/);
    await yes(service, boss(), connect("images"));
    expect(bot).toMatchObject({ connections: ["images"], capabilityProfile: "support", toolsOn: ["images"], toolsOff: ["images"] });
  });

  it("is nobody else's to do: the same item, asked by the others, opens nothing", async () => {
    const limits = { toolsOff: ["images"] as BotRecord["toolsOff"], managerLimits: { toolsOff: ["images"] as BotRecord["toolsOff"] } };
    Object.assign(bot, structuredClone(limits));
    level = "edit";
    for (const who of ["owner", "other"] as const) {
      expect(await refused(make().preview(viewer(who), connect("images"))), who).toMatchObject({ status: 403 });
      expect(bot, who).toMatchObject(limits);
    }
    expect([bot.connections, saves]).toEqual([undefined, 0]);
  });

  it("says it too when undoing opens what the change had closed, and is not for the owner to undo", async () => {
    bot.connections = ["images"];
    const service = make(), { change } = await service.apply(boss(), disconnect("images"));
    expect(await refused(service.previewUndo(viewer("owner"), change!))).toMatchObject({ status: 404 });
    const { lines, mark } = await service.previewUndo(boss(), change!);
    expect(lines.join("\n")).toMatch(/opens it again/);
    expect(await service.undo(boss(), change!, mark)).toMatchObject({ notice: expect.stringMatching(/opens it again/) });
  });
});

describe("connecting what was also switched off, when that is what was asked", () => {
  const open = (...items: string[]) => [{ op: "connect_bot", bot: "till", items, opens: true }];

  it("switches it on too, says so before the yes, and is undone whole", async () => {
    const service = make(), owner = viewer("owner");
    Object.assign(bot, { toolsOff: ["images", "voice"], browser: false });
    const { lines } = await service.preview(owner, open("images", "browser"));
    expect(lines.filter((line) => /switches it on again/u.test(line))).toEqual([expect.stringContaining("Images and video"), expect.stringContaining("the built-in browser")]);
    expect(lines.join()).not.toMatch(/stays off|whoever manages/u);
    const { change } = await yes(service, owner, open("images", "browser"));
    expect([bot.connections, bot.toolsOff, bot.browser]).toEqual([["images", "browser"], ["voice"], undefined]);
    await service.undo(owner, change!);
    expect([bot.connections ?? [], bot.toolsOff, bot.browser]).toEqual([[], ["images", "voice"], false]);
  });

  it("opens the bot's profile for that item alone", async () => {
    const service = make(), owner = viewer("owner");
    bot.capabilityProfile = "support";
    expect((await service.preview(owner, open("images"))).lines.join()).toMatch(/profile.*this alone/u);
    await yes(service, owner, open("images"));
    expect([bot.toolsOn, bot.capabilityProfile]).toEqual([["images"], "support"]);
  });

  it("switches on one already connected, and changes nothing when it is on", async () => {
    const service = make(), owner = viewer("owner");
    Object.assign(bot, { connections: ["images"], toolsOff: ["images"] });
    await yes(service, owner, open("images"));
    expect([bot.toolsOff, saves]).toEqual([[], 1]);
    expect(await service.preview(owner, open("images"))).toMatchObject({ confirm: false, gains: [] });
  });

  it("never goes past what who manages the bot closed", async () => {
    const service = make();
    Object.assign(bot, { toolsOff: ["images"], managerLimits: { toolsOff: ["images"] } });
    expect(await refused(service.preview(viewer("owner"), open("images")))).toMatchObject({ status: 403 });
    expect(saves).toBe(0);
  });
});

describe("disconnecting", () => {
  beforeEach(() => { bot.connections = ["images", "browser", "computer"]; });

  it("needs no yes, takes effect at once, and is the owner's to take back", async () => {
    const service = make(), owner = viewer("owner"), { change } = await service.apply(owner, disconnect("images"));
    expect(bot.connections).toEqual(["browser", "computer"]);
    expect(bot.toolsOff).toBeUndefined();
    later = OWN_UNDO_MS + 1000;
    const seenAgain = await service.previewUndo(owner, change!);
    expect(seenAgain.confirm).toBe(true);
    await service.undo(owner, change!, seenAgain.mark);
    expect(bot.connections).toEqual(["images", "browser", "computer"]);
  });

  it("of a bot that is not theirs leaves the limit too, which its owner does not go past", async () => {
    const service = make(), { change } = await service.apply(viewer("boss", "bots.manage"), disconnect("images", "browser"));
    expect(bot).toMatchObject({ connections: ["computer"], toolsOff: ["images"], browser: false, managerLimits: { toolsOff: ["images"], browser: false } });
    expect(await refused(service.preview(viewer("owner"), connect("browser")))).toMatchObject({ status: 403 });
    await service.undo(viewer("boss", "bots.manage"), change!);
    expect(bot.connections).toEqual(["images", "browser", "computer"]);
    expect([bot.toolsOff, bot.browser, bot.managerLimits]).toEqual([undefined, undefined, undefined]);
  });

  it("is for who edits the bot, even what they could not connect; later, taking it back is not theirs", async () => {
    level = "edit";
    const service = make(), { change } = await service.apply(viewer("other"), disconnect("computer"));
    later = OWN_UNDO_MS + 1000;
    const { mark } = await service.previewUndo(viewer("other"), change!);
    expect(await refused(service.undo(viewer("other"), change!, mark))).toMatchObject({ status: 403 });
    expect(bot.connections).toEqual(["images", "browser"]);
    later = 0;
    await service.undo(viewer("other"), change!);
    expect(bot.connections).toEqual(["images", "browser", "computer"] satisfies ConnectionId[]);
  });

  it("is not for who only talks to it", async () => {
    expect(await refused(make().apply(viewer("other"), disconnect("images")))).toMatchObject({ status: 403, code: "denied" });
    expect(denials).toEqual([["images"]]);
  });

  it("is not undone once the bot changed", async () => {
    const service = make(), { change } = await service.apply(viewer("owner"), disconnect("images"));
    bot.toolsOff = ["pages"];
    expect(await refused(service.undo(viewer("owner"), change!))).toMatchObject({ status: 409, code: "stale" });
  });
});

// A built-in skill is connected like a capability (2026-12-27-89), but it is only text: who manages a bot sets no floor on it.
describe("a built-in skill", () => {
  it("is connected by its name, and disconnected", async () => {
    const service = make(), owner = viewer("owner"), preview = await service.preview(owner, connect("social-posts"));
    expect(preview.gains).toEqual([{ family: "capability", meaning: "assigned", text: expect.stringContaining("Social post previews") }]);
    await service.apply(owner, connect("social-posts"), preview.mark);
    expect(bot.connections).toEqual(["social-posts"]);
    await yes(service, owner, disconnect("social-posts"));
    expect(bot.connections).toEqual([]);
  });

  it("taken by who manages the bot leaves no limit, so its owner connects it again", async () => {
    const service = make();
    bot.connections = ["dmzbot-docs", "images"];
    await yes(service, viewer("boss", "bots.manage"), disconnect("dmzbot-docs", "images"));
    expect(bot).toMatchObject({ connections: [], toolsOff: ["images"] });
    await yes(service, viewer("owner"), connect("dmzbot-docs"));
    expect(bot.connections).toEqual(["dmzbot-docs"]);
  });
});

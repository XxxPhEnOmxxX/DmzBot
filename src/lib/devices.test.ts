import { describe, expect, it } from "vitest";
import { vpsServerId, type BotComputerRow } from "../../shared/bot-computers";
import { withBots } from "./device-bots";
import { buildDevices, groupByKind, kindFromLabel, nameKey, type DeviceSources } from "./devices";
import { setLocale } from "./i18n";

const NOW = 1_800_000_000_000;
const here = { name: "This computer", kind: "computer" as const, version: "0.1.180" };
const build = (over: Partial<DeviceSources>) => buildDevices({ here, now: NOW, ...over });

describe("the device list", () => {
  it("is this place alone when nothing else is connected", () => {
    const [self, ...rest] = build({});
    expect(rest).toEqual([]);
    expect(self).toMatchObject({ id: "here", kind: "laptop", status: "online", route: "here", here: true, canRunBots: true, canHostComputer: false, version: "0.1.180" });
    expect(buildDevices({ here: { name: "My Cloud", kind: "cloud" } })[0]).toMatchObject({ kind: "cloud", canHostComputer: false });
  });

  it("joins a signed-in device and a server bots reach over SSH when they carry one name", () => {
    const devices = build({
      sessions: { current: null, sessions: [{ id: "s1", label: "Studio Mini", scopes: ["admin", "client"], lastSeenAt: NOW - 30_000 }] },
      vps: [{ alias: "studio", name: "Studio mini" }],
    });
    expect(devices.map((device) => device.id)).toEqual(["here", "session:s1"]);
    expect(devices[1]).toMatchObject({ status: "online", routes: ["local", "ssh"], canHostComputer: true, sources: [{ type: "session", id: "s1" }, { type: "vps", id: "studio" }] });
  });

  it("keeps two sessions with one label apart, and never joins a phone to a computer", () => {
    const sessions = [
      { id: "s1", label: "Chrome on Mac", scopes: ["admin"], lastSeenAt: NOW - 1_000 },
      { id: "s2", label: "Chrome on Mac", scopes: ["admin"], lastSeenAt: NOW - 86_400_000 },
      { id: "s3", label: "Pixel 9", scopes: ["admin"], lastSeenAt: NOW },
    ];
    const devices = build({ sessions: { current: null, sessions }, vps: [{ alias: "pixel", name: "Pixel 9" }] });
    expect(devices.map((device) => device.id)).toEqual(["here", "session:s1", "session:s2", "session:s3", "vps:pixel"]);
    expect(devices[1]).toMatchObject({ status: "online", kind: "laptop" });
    expect(devices[2]).toMatchObject({ status: "offline" });
    expect(devices[3]).toMatchObject({ kind: "phone" });
  });

  it("shows a copy of DmzBot's sessions as one device with one Remove", () => {
    const installation = "mbx_" + "A".repeat(22);
    const sessions = [
      { id: "m1", label: "DmzBot (Chrome)", scopes: ["admin", "client"], lastSeenAt: NOW - 86_400_000, installation },
      { id: "laptop", label: "Chrome on Mac", scopes: ["admin"], lastSeenAt: NOW },
      { id: "m2", label: "DmzBot (Chrome)", scopes: ["admin", "client"], lastSeenAt: NOW - 1_000, installation },
    ];
    const devices = build({ sessions: { current: null, sessions } });
    expect(devices.map((device) => device.id)).toEqual(["here", `dmzbot:${installation}`, "session:laptop"]);
    expect(devices[1]).toMatchObject({ name: "DmzBot (Chrome)", status: "online", sources: [{ type: "session", id: "m1" }, { type: "session", id: "m2" }] });
    expect(devices[1]!.actions).toEqual([{ type: "remove", source: { type: "session", id: "m1" } }]);
  });

  it("leaves out this browser, script tokens and, on a Cloud, chat-only sessions", () => {
    const sessions = [
      { id: "me", label: "Chrome on Mac", scopes: ["admin"], lastSeenAt: NOW },
      { id: "cli", label: "Script", scopes: ["admin"], lastSeenAt: NOW, token: true as const },
      { id: "mate", label: "Safari on iPhone", scopes: ["client"], lastSeenAt: NOW },
      { id: "mine", label: "Safari on iPad", scopes: ["admin", "client"], lastSeenAt: NOW - 600_000 },
    ];
    const cloud = buildDevices({ here: { name: "My Cloud", kind: "cloud" }, now: NOW, sessions: { current: "me", sessions } });
    expect(cloud.map((device) => device.id)).toEqual(["here", "session:mine"]);
    expect(cloud[1]).toMatchObject({ route: "cloud", kind: "phone", status: "offline" });
    const server = buildDevices({ here: { name: "box", kind: "server" }, now: NOW, sessions: { current: "me", sessions } });
    expect(server.map((device) => device.id)).toEqual(["here", "session:mate", "session:mine"]);
    expect(server[1]!.route).toBe("internet");
  });

  it("groups a signed-in phone by stored deviceKind when the label is only a model code", () => {
    const handset = buildDevices({
      here: { name: "box", kind: "server" },
      now: NOW,
      sessions: {
        current: null,
        sessions: [{ id: "handset", label: "22081212UG", deviceKind: "phone", scopes: ["client"], lastSeenAt: NOW - 6 * 60_000 }],
      },
    });
    expect(groupByKind(handset)).toEqual([{ group: "phones", devices: [expect.objectContaining({ name: "22081212UG", kind: "phone", route: "internet" })] }]);
  });

  it("keeps an arbitrary computer name in Computers when deviceKind says laptop", () => {
    const devices = buildDevices({
      here: { name: "box", kind: "server" },
      now: NOW,
      sessions: {
        current: null,
        sessions: [{ id: "pc", label: "Office-PC", deviceKind: "laptop", scopes: ["admin"], lastSeenAt: NOW }],
      },
    });
    expect(groupByKind(devices)).toEqual([{ group: "computers", devices: [expect.objectContaining({ kind: "laptop", name: "Office-PC" })] }]);
  });

  it("reads servers bots reach over SSH as computers bots can use, once each", () => {
    const devices = build({ vps: [{ alias: "my-vps" }, { alias: "my-vps", name: "Again" }, { alias: "gpu", name: "GPU box" }] });
    expect(devices.map((device) => device.id)).toEqual(["here", vpsServerId("my-vps"), vpsServerId("gpu")]);
    expect(devices[2]!.name).toBe("GPU box");
    expect(devices[1]).toMatchObject({ kind: "server", route: "ssh", status: "unknown", canHostComputer: true, actions: [] });
  });

  it("groups the map by what each device is, in one fixed order, this place apart", () => {
    const devices = build({
      sessions: { current: null, sessions: [{ id: "p", label: "Safari on iPhone", scopes: ["admin"], lastSeenAt: NOW }, { id: "c", label: "Chrome on Mac", scopes: ["admin"], lastSeenAt: NOW }] },
      vps: [{ alias: "gpu" }],
    });
    expect(groupByKind(devices).map((group) => [group.group, group.devices.map((device) => device.id)])).toEqual([
      ["phones", ["session:p"]], ["computers", ["session:c"]], ["servers", ["vps:gpu"]],
    ]);
    expect(groupByKind(build({}))).toEqual([]);
  });
});

describe("the bots on each device", () => {
  const row = (botId: string, kind: BotComputerRow["kind"], computerId: string | null, state: BotComputerRow["state"], over: Partial<BotComputerRow> = {}): BotComputerRow =>
    ({ botId, kind, computerId, name: null, state, stateAt: state === "unknown" ? null : NOW, ...over });
  const names: Record<string, string> = { b1: "Scout", b2: "Writer", b3: "Builder" };
  const named = (id: string) => names[id] ?? null;
  const devices = () => build({ vps: [{ alias: "gpu", name: "GPU box" }] });
  setLocale("en");

  it("puts each bot on the device it works on, once, and makes a device of each cloud desktop", () => {
    const out = withBots(devices(), [
      row("b1", "local", "local", "ready"), row("b1", "local", "local", "ready", { threadId: "t1" }), row("b2", "vm", "vm:b2", "asleep"),
      row("b3", "vps", "vps:gpu/dmz-b3", "ready", { vps: { serverId: vpsServerId("gpu"), alias: "gpu", container: "dmz-b3" } }),
      row("b2", "cloud", "cloud:b2", "asleep"), row("b3", "browser", null, "unknown"), row("b1", "auto", null, "unknown"),
    ], "computer", named);
    expect(Object.fromEntries(out.map((device) => [device.id, device.bots ?? []]))).toEqual({ here: ["b1", "b2"], "vps:gpu": ["b3"], "cloud:b2": ["b2"] });
    expect(out.at(-1)).toMatchObject({ kind: "vm", name: "Writer’s cloud desktop", status: "offline", desktop: "asleep", route: "cloud" });
  });

  it("shows no state for a cloud desktop nothing knows about, and no device for a computer the server cannot name", () => {
    const out = withBots(devices(), [row("b1", "cloud", "cloud:team-1", "unknown", { name: "Team desktop" }), row("b2", "cloud", "cloud:b2", "none"), row("b3", "auto", null, "unknown")], "computer", () => null);
    expect(out.slice(-2).map((device) => [device.name, device.status, device.desktop])).toEqual([["Team desktop", "unknown", undefined], ["Cloud desktop", "unknown", undefined]]);
  });

  it("follows Auto to the place it settled on, and leaves a bot on this computer out on a Cloud's page", () => {
    const out = withBots(devices(), [row("b1", "auto", "local", "ready", { autoKind: "local" }), row("b2", "local", "local", "ready")], "cloud", named);
    expect(out.find((device) => device.here)?.bots).toBeUndefined();
    expect(withBots(devices(), [row("b1", "auto", "local", "ready", { autoKind: "local" })], "computer", named)[0]!.bots).toEqual(["b1"]);
  });

  it("draws nothing extra when the list is empty, refused or missing", () => {
    expect(withBots(devices(), [], "computer", named)).toEqual(devices());
    expect(withBots(devices(), null, "computer", named)).toEqual(devices());
  });
});

describe("names", () => {
  it("compare without case, punctuation or a .local suffix", () => {
    expect(nameKey("Ada’s MacBook-Pro.local")).toBe(nameKey("ads macbook pro".replace("ads", "adas")));
    expect(kindFromLabel("Safari on iPhone")).toBe("phone");
    expect(kindFromLabel("22081212UG")).toBe("phone");
    expect(kindFromLabel("SM-S918B")).toBe("phone");
    expect(kindFromLabel("Studio Mac mini")).toBe("desktop");
    expect(kindFromLabel("Custom-Desktop")).toBe("desktop");
    expect(kindFromLabel("Office-PC")).toBe("laptop");
    expect(kindFromLabel("Chrome on Windows")).toBe("laptop");
  });
});

import { vpsServerId, type BotComputerState } from "../../shared/bot-computers";
import type { ServerInstall } from "../types/desktop-bridge";

/** What a device is, for its icon and its group on the map. `vm` is a bot's cloud desktop. */
export type DeviceKind = "laptop" | "desktop" | "server" | "cloud" | "phone" | "vm";
/** `unknown`: nothing says how it is right now (a Cloud the Admin runs, a server bots reach over SSH). */
export type DeviceStatus = "online" | "offline" | "attention" | "unknown";
/** How a device reaches the place on screen: `here` is the place itself. */
export type DeviceRoute = "here" | "tailscale" | "cloud" | "ssh";
/** What needs the person, when `status` is `attention` (or `offline` with a way to try again). `no-way-in`: a phone with
 * none of its ways to this computer turned on. `connecting`: its ssh tunnel is opening, which needs nothing from them. */
export type DeviceNote = "update" | "signed-out" | "insecure" | "unreachable" | "reconnecting" | "connecting" | "no-way-in";

/** Where a device was read from, and its id there: what every action acts on. */
export type DeviceSource =
  | { type: "vps"; id: string }
  | { type: "desktop"; id: string };

export type DeviceAction =
  | { type: "switch"; placeId: string }
  | { type: "copy-address"; address: string }
  | { type: "retry"; placeId: string }
  | { type: "copy-update"; install: ServerInstall | null }
  | { type: "manage"; page: "ai" | "desktops" | "app"; anchor?: string }
  | { type: "turn-on-way" }
  /** A server this app set up over ssh: open its tunnel again now, or stop and remove it there (its data stays). */
  | { type: "reconnect"; placeId: string }
  | { type: "uninstall"; placeId: string };

export interface Device {
  /** Stable across reads: the first source's type and its own id there, never the name. */
  id: string;
  kind: DeviceKind;
  name: string;
  status: DeviceStatus;
  /** The way it reaches this place now (or last did); `routes` holds every way any of its sources says is open. A
   * `route` missing from `routes` is not shown. */
  route: DeviceRoute;
  routes: DeviceRoute[];
  lastSeen?: number;
  version?: string;
  /** The address another device opens; for the details, never the map. */
  address?: string;
  note?: DeviceNote;
  sources: DeviceSource[];
  /** It runs bots of its own: a place this app opens, or this place itself. */
  canRunBots: boolean;
  /** Bots can work on it: this desktop, a computer lent to this place, a server bots reach over SSH. */
  canHostComputer: boolean;
  here?: true;
  /** The place the bots live: My Cloud, or a server the person made their home. */
  home?: true;
  /** This desktop lets that place's bots use it (Share this computer is on). */
  usesThisComputer?: boolean;
  /** Connected at this moment (a phone on its link now, a place this app is connected to), not merely seen lately. */
  live?: true;
  /** The bots that work on it, by id, from `GET /api/computers/bots`. */
  bots?: string[];
  /** A cloud desktop's last-known state; absent while nothing says. */
  desktop?: Exclude<BotComputerState, "none" | "unknown">;
  actions: DeviceAction[];
}

export interface DeviceSources {
  here: { name: string; kind: "computer" | "cloud" | "team" | "server"; version?: string | null };
  /** The servers bots reach over SSH: the SSH alias, and the name the person gave it. */
  vps?: ReadonlyArray<{ alias: string; name?: string }> | null;
}

function fromVps({ alias, name }: { alias: string; name?: string }): Device {
  return {
    id: vpsServerId(alias), kind: "server", name: name?.trim() || alias, status: "unknown", route: "ssh", routes: ["ssh"], sources: [{ type: "vps", id: alias }],
    canRunBots: false, canHostComputer: true, actions: [],
  };
}

/** Every device the sources know, this place first. */
export function buildDevices(sources: DeviceSources): Device[] {
  const { here } = sources;
  const self: Device = {
    id: "here", kind: here.kind === "computer" ? "laptop" : here.kind === "server" ? "server" : "cloud", name: here.name, status: "online", route: "here", routes: ["here"],
    ...(here.version ? { version: here.version } : {}), sources: [], canRunBots: true, canHostComputer: false, here: true, actions: [],
  };
  const vps = (sources.vps ?? []).filter((server, index, all) => server.alias && all.findIndex((other) => other.alias === server.alias) === index).map(fromVps);
  return [self, ...vps];
}

/** The map's groups, by what a person calls each device. */
export type DeviceGroup = "computers" | "servers" | "phones";
export const GROUP_ORDER: readonly DeviceGroup[] = ["phones", "computers", "servers"];
export const deviceGroup = (device: Device): DeviceGroup =>
  device.kind === "phone" ? "phones" : device.kind === "laptop" || device.kind === "desktop" ? "computers" : "servers";

/** The groups around this place, in a fixed order; empty groups are left out unless `all` asks for them. */
export function groupByKind(devices: readonly Device[], { all = false }: { all?: boolean } = {}): Array<{ group: DeviceGroup; devices: Device[] }> {
  return GROUP_ORDER.map((group) => ({ group, devices: devices.filter((device) => !device.here && deviceGroup(device) === group) }))
    .filter((entry) => all || entry.devices.length > 0);
}

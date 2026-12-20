import { vpsServerId, type BotComputerState } from "../../shared/bot-computers";
import type { ServerInstall } from "../types/desktop-bridge";
import { kindFromLabel, resolveSessionDeviceKind, type SessionDeviceKind } from "../../shared/session-device.ts";

export { kindFromLabel };

/** What a device is, for its icon and its group on the map. `vm` is a bot's cloud desktop. */
export type DeviceKind = "laptop" | "desktop" | "server" | "cloud" | "phone" | "vm";
/** `unknown`: nothing says how it is right now (a Cloud the Admin runs, a server bots reach over SSH). */
export type DeviceStatus = "online" | "offline" | "attention" | "unknown";
/** How a device reaches the place on screen: `here` is the place itself. `paired` is a device signed in with a code,
 * whose way in the server does not record. */
export type DeviceRoute = "here" | "local" | "tailscale" | "cloud" | "internet" | "ssh" | "paired";
/** What needs the person, when `status` is `attention` (or `offline` with a way to try again). `no-way-in`: a phone with
 * none of its ways to this computer turned on. `connecting`: its ssh tunnel is opening, which needs nothing from them. */
export type DeviceNote = "update" | "signed-out" | "insecure" | "unreachable" | "reconnecting" | "connecting" | "no-way-in";

/** Where a device was read from, and its id there: what every action acts on. */
export type DeviceSource =
  | { type: "session"; id: string }
  | { type: "vps"; id: string }
  | { type: "desktop"; id: string };

export type DeviceAction =
  | { type: "switch"; placeId: string }
  | { type: "remove"; source: DeviceSource }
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
  /** A device signed in with a code: what it may do here, and whose email it signed in with. */
  access?: "full" | "chat";
  email?: string;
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

/** A device signed in to this server with a pairing code (`GET /api/auth/sessions`). */
export interface SignedInDevice {
  id: string;
  label: string;
  scopes: string[];
  lastSeenAt: number;
  email?: string;
  person?: string;
  token?: true;
  deviceKind?: SessionDeviceKind;
  /** A copy of DmzBot: its sessions here are one device, and removing it removes them all. */
  installation?: string;
}

export interface DeviceSources {
  here: { name: string; kind: "computer" | "cloud" | "team" | "server"; version?: string | null };
  sessions?: { sessions: readonly SignedInDevice[]; current: string | null } | null;
  /** The servers bots reach over SSH: the SSH alias, and the name the person gave it. */
  vps?: ReadonlyArray<{ alias: string; name?: string }> | null;
  now?: number;
}

/** A signed-in device last seen this recently counts as on now: sessions record when they were used, not presence. */
export const SESSION_ONLINE_MS = 5 * 60_000;

/** The name two sources would both give one machine: case, punctuation and a `.local` suffix aside. */
export function nameKey(name: string): string {
  return name.toLowerCase().replace(/[’']/g, "").replace(/\.local$/, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function fromSession(session: SignedInDevice, route: DeviceRoute, now: number): Device {
  const name = session.person ? `${session.person} · ${session.label}` : session.label;
  return {
    id: `session:${session.id}`, kind: resolveSessionDeviceKind(session.deviceKind, session.label), name, status: now - session.lastSeenAt < SESSION_ONLINE_MS ? "online" : "offline",
    route, routes: [route], lastSeen: session.lastSeenAt, sources: [{ type: "session", id: session.id }], canRunBots: false, canHostComputer: false,
    access: session.scopes.includes("admin") ? "full" : "chat", ...(session.email && session.email !== session.person ? { email: session.email } : {}),
    actions: [{ type: "remove", source: { type: "session", id: session.id } }],
  };
}

function fromVps({ alias, name }: { alias: string; name?: string }): Device {
  return {
    id: vpsServerId(alias), kind: "server", name: name?.trim() || alias, status: "unknown", route: "ssh", routes: ["ssh"], sources: [{ type: "vps", id: alias }],
    canRunBots: false, canHostComputer: true, actions: [],
  };
}

/** Joined sources keep the one that needs the person first, then the one that is online. */
const STATUS_RANK: Record<DeviceStatus, number> = { attention: 4, online: 3, offline: 1, unknown: 0 };
const isComputer = (kind: DeviceKind) => kind !== "phone";

/** One machine two sources both list: the first keeps its id and kind; routes, sources and actions join. */
function join(into: Device, other: Device): Device {
  const status = STATUS_RANK[other.status] > STATUS_RANK[into.status] ? other.status : into.status;
  const seen = Math.max(into.lastSeen ?? 0, other.lastSeen ?? 0);
  return {
    ...into, status, note: status === into.status ? into.note : other.note, routes: [...new Set([...into.routes, ...other.routes])],
    ...(into.live || other.live ? { live: true as const } : {}),
    ...(seen ? { lastSeen: seen } : {}), version: into.version ?? other.version, address: into.address ?? other.address,
    sources: [...into.sources, ...other.sources], canRunBots: into.canRunBots || other.canRunBots, canHostComputer: into.canHostComputer || other.canHostComputer,
    actions: [...into.actions, ...other.actions.filter((action) => action.type === "remove" || !into.actions.some((mine) => mine.type === action.type))],
  };
}

/** Merges the device lists in order of how much each knows. A later device joins an earlier one when they are the
 * same sort (a phone with a phone, a computer with a computer), from another source, and share a name that is unique
 * on both sides. */
function mergeAll(lists: Device[][]): Device[] {
  const out: Device[] = [];
  const count = new Map<string, number>();
  for (const device of lists.flat()) {
    const key = `${device.sources[0]!.type}|${nameKey(device.name)}`;
    count.set(key, (count.get(key) ?? 0) + 1);
  }
  const unique = (device: Device) => count.get(`${device.sources[0]!.type}|${nameKey(device.name)}`) === 1;
  for (const list of lists) {
    for (const device of list) {
      const key = nameKey(device.name);
      const at = out.findIndex((known) => {
        if (isComputer(known.kind) !== isComputer(device.kind)) return false;
        if (known.sources.some((source) => source.type === device.sources[0]!.type)) return false;
        return key !== "" && nameKey(known.name) === key && unique(known) && unique(device);
      });
      if (at < 0) out.push(device);
      else out[at] = join(out[at]!, device);
    }
  }
  return out;
}

/** Every device the sources know, this place first. */
export function buildDevices(sources: DeviceSources): Device[] {
  const now = sources.now ?? Date.now();
  const { here } = sources;
  const self: Device = {
    id: "here", kind: here.kind === "computer" ? "laptop" : here.kind === "server" ? "server" : "cloud", name: here.name, status: "online", route: "here", routes: ["here"],
    ...(here.version ? { version: here.version } : {}), sources: [], canRunBots: true, canHostComputer: false, here: true, actions: [],
  };
  const remote: DeviceRoute = here.kind === "computer" ? "local" : here.kind === "server" ? "internet" : "cloud";
  // A Cloud lists only the devices that can manage it: its chat-only sessions are teammates' (the pairing rule of `canPairDevices`).
  const signedIn = (sources.sessions?.sessions ?? [])
    .filter((session) => session.id !== sources.sessions?.current && !session.token && (here.kind === "computer" || here.kind === "server" || session.scopes.includes("admin")))
    .reduce<Device[]>((devices, session) => {
      const device = fromSession(session, remote, now);
      const at = session.installation ? devices.findIndex((other) => other.id === `dmzbot:${session.installation}`) : -1;
      // Removing any one of a copy's sessions removes the copy: one Remove is enough.
      if (at >= 0) devices[at] = { ...join(devices[at], device), actions: devices[at].actions };
      else devices.push(session.installation ? { ...device, id: `dmzbot:${session.installation}` } : device);
      return devices;
    }, []);
  const vps = (sources.vps ?? []).filter((server, index, all) => server.alias && all.findIndex((other) => other.alias === server.alias) === index).map(fromVps);
  return [self, ...mergeAll([signedIn, vps])];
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

// The sidecar's end-to-end state: the transport key, the psk of every paired device and of the open pairing window, and
// which device holds which live session over which route.
import type { Duplex } from "node:stream";

import { credentialHash, credentialHashFromHex, keyId, psk } from "./credentials.ts";
import { descriptorFor, type E2EDescriptor } from "./descriptor.ts";
import { CLOSE, type KeyPair, type PskCandidate, type TransportByte } from "./noise.ts";
import { E2ESession, type RecordTransport } from "./session.ts";

export type LiveRoute = "wifi" | "tailscale";
export type Peer = { kind: "device"; id: string } | { kind: "pairing" };

/** Shared by every stream of one session, so a pairing session becomes that device's once it has paired. */
export interface E2EContext {
  peer: Peer;
  route: LiveRoute;
}

/** The paired devices and open pairing windows: the sidecar's DeviceRegistry, or a server's sessions. A server keeps only
 * a pairing credential's SHA-256 (hex), so a window carries that or its token. */
export interface E2EDevices {
  records(): readonly { id: string; tokenHash: string; routes?: "any" | "local" }[];
  pairingWindows(): readonly ({ token: string } | { tokenHash: string })[];
  confirm(id: string): void;
  markE2E(id: string): void;
}

const windowHash = (window: { token: string } | { tokenHash: string }): Buffer | null =>
  "token" in window ? credentialHash(window.token) : credentialHashFromHex(window.tokenHash);

interface Live {
  session: E2ESession<Peer>;
  context: E2EContext;
}

const ROUTE_RANK: Record<LiveRoute, number> = { wifi: 0, tailscale: 1 };
/** A session keyed by the pairing token may only pair; one that hasn't by then is closed. */
export const PAIRING_SESSION_MS = 150_000;
/** Handshakes in progress at once; more are refused until one finishes. */
export const MAX_PENDING_HANDSHAKES = 16;

export class E2ERegistry {
  readonly #devices: E2EDevices;
  readonly #live = new Set<Live>();
  #key: KeyPair | null = null;
  #pending = 0;

  constructor(devices: E2EDevices) {
    this.#devices = devices;
  }

  get enabled(): boolean {
    return this.#key !== null;
  }

  setKey(key: KeyPair | null): void {
    this.#key = key;
    if (!key) this.closeAll(CLOSE.normal);
  }

  /** Every paired device, plus each open pairing window (at most 22). */
  candidates(): PskCandidate<Peer>[] {
    if (!this.#key) return [];
    const id = keyId(this.#key.publicKey);
    const out: PskCandidate<Peer>[] = [];
    for (const device of this.#devices.records()) {
      const hash = credentialHashFromHex(device.tokenHash);
      if (hash) out.push({ id: { kind: "device", id: device.id }, psk: psk(hash, id) });
    }
    for (const window of this.#devices.pairingWindows()) {
      const hash = windowHash(window);
      if (hash) out.push({ id: { kind: "pairing" }, psk: psk(hash, id) });
    }
    return out;
  }

  /** For one device (null: a phone that is pairing now). A restricted device is told so. */
  descriptor(deviceId: string | null): E2EDescriptor | null {
    if (!this.#key) return null;
    const device = deviceId ? this.#devices.records().find((candidate) => candidate.id === deviceId) : null;
    return descriptorFor(this.#key.publicKey, device?.routes === "local" ? "local" : undefined);
  }

  /** One WebSocket that just opened. Null when refused. */
  accept(
    transport: RecordTransport,
    transportByte: TransportByte,
    route: LiveRoute,
    connectOrigin: (context: E2EContext) => Promise<Duplex>,
  ): E2ESession<Peer> | null {
    const key = this.#key;
    if (!key || this.#pending >= MAX_PENDING_HANDSHAKES) {
      transport.close(CLOSE.rejected);
      return null;
    }
    this.#pending += 1;
    const live: Live = { context: { peer: { kind: "pairing" }, route }, session: null as unknown as E2ESession<Peer> };
    live.session = E2ESession.computer<Peer>({
      transport,
      transportByte,
      staticKey: key,
      candidates: () => this.candidates(),
      connectOrigin: () => connectOrigin(live.context),
      opened: (peer) => {
        live.context.peer = peer;
        this.#live.add(live);
        if (peer.kind === "device") {
          this.#devices.confirm(peer.id);
          return this.#devices.markE2E(peer.id);
        }
        const timer = setTimeout(() => {
          if (live.context.peer.kind === "pairing") live.session.close(CLOSE.rejected);
        }, PAIRING_SESSION_MS);
        timer.unref?.();
        void live.session.closed.then(() => clearTimeout(timer));
      },
    });
    let counted = true;
    const settle = () => {
      if (!counted) return;
      counted = false;
      this.#pending -= 1;
    };
    live.session.ready.then(settle, settle);
    void live.session.closed.then(() => {
      settle();
      this.#live.delete(live);
    });
    return live.session;
  }

  /** A pairing session that redeemed the window now speaks for the new device. */
  paired(context: E2EContext, deviceId: string): void {
    context.peer = { kind: "device", id: deviceId };
    this.#devices.markE2E(deviceId);
  }

  /** Removal: the phone hears 4001 ("removed from your computer"). */
  closeDevice(deviceId: string, code: number = CLOSE.rejected): void {
    for (const live of this.#live) {
      if (live.context.peer.kind !== "device" || live.context.peer.id !== deviceId) continue;
      if (code === CLOSE.rejected) live.session.remove();
      else live.session.close(code);
    }
  }

  /** The best live route per device, for "Connected · Wi-Fi". */
  routes(): Record<string, LiveRoute> {
    const out: Record<string, LiveRoute> = {};
    for (const live of this.#live) {
      if (live.context.peer.kind !== "device" || live.session.state !== "open") continue;
      const current = out[live.context.peer.id];
      if (!current || ROUTE_RANK[live.context.route] < ROUTE_RANK[current]) out[live.context.peer.id] = live.context.route;
    }
    return out;
  }

  closeAll(code: number = CLOSE.normal): void {
    for (const live of this.#live) {
      if (code === CLOSE.normal) live.session.shutdown();
      else live.session.close(code);
    }
  }
}

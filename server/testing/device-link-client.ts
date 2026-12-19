// A lent computer for server/device-links.test.ts: one connection of the device link over the shared protocol. Its check
// of what My Cloud asks for is only what those tests drive: web ports and public addresses.
import type { Socket } from "node:net";
import type { Duplex } from "node:stream";

import { createLinkMux } from "../../shared/device-link-protocol.mjs";
import { addressClass } from "../../shared/egress-addresses.mjs";

export interface LinkClientOptions {
  url: string;
  signal: AbortSignal;
  onOpen?: () => void;
  lends?: () => { internet: boolean; chrome: boolean };
  chrome?: { open(): Promise<{ socket: Duplex }> };
  egress?: {
    /** Unused here: the test names no network of its own. */
    interfaces?(): object;
    resolve(host: string): Promise<Array<{ address: string }>>;
    connect(options: { port: number }): Socket;
  };
}

/** Resolves with the close code once the connection ends; `signal` aborting ends it. */
export function runDeviceLink({ url, signal, onOpen = () => {}, lends = () => ({ internet: true, chrome: false }), chrome, egress }: LinkClientOptions): Promise<{ code: number }> {
  return new Promise((done) => {
    const ws = new WebSocket(url);
    ws.binaryType = "arraybuffer";
    const connect = async (port: number, host: string) => {
      if (port !== 443 && port !== 80) return { refused: "port" };
      const addresses = await egress!.resolve(host);
      if (addresses.some(({ address }) => addressClass(address) !== "public")) return { refused: "home-network" };
      const socket = egress!.connect({ port });
      return new Promise<{ socket: Socket }>((connected) => socket.once("connect", () => connected({ socket })));
    };
    const mux = createLinkMux({
      send: (frame) => ws.send(frame),
      accept: async (target) => {
        const toChrome = "chrome" in target;
        if (!lends()[toChrome ? "chrome" : "internet"]) return { refused: "not-lent" };
        return toChrome ? chrome!.open() : connect(target.port as number, target.host as string);
      },
    });
    const finish = (code: number) => {
      mux.close();
      ws.close();
      done({ code });
    };
    signal.addEventListener("abort", () => finish(1000), { once: true });
    ws.onopen = () => onOpen();
    ws.onmessage = ({ data }) => mux.receive(data as string | ArrayBuffer);
    ws.onclose = ({ code }) => finish(code);
  });
}

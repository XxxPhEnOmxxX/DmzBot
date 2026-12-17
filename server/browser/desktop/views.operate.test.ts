// The desktop view (VNC) of a person lowered to only view a bot: it keeps showing the browser and passes nothing they
// do on to it (decisions.md#controle-do-navegador).
import { createServer, type Server } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { Duplex } from "node:stream";

import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";

import { DesktopViews, type DesktopRequest, type DesktopTarget } from "./views.ts";

const HANDSHAKE = Buffer.concat([Buffer.from("RFB 003.008\n", "latin1"), Buffer.from([1, 1])]);
const key = (keysym: number) => { const message = Buffer.alloc(8); message[0] = 4; message[1] = 1; message.writeUInt32BE(keysym, 4); return message; };
const updateRequest = () => Buffer.from([3, 1, 0, 0, 0, 0, 5, 0, 3, 32]);

class Display extends Duplex {
  readonly received: Buffer[] = [];
  _read(): void {}
  _write(chunk: Buffer, _encoding: BufferEncoding, done: () => void): void {
    this.received.push(chunk);
    done();
  }
}

let server: Server;
afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

describe("desktop view of a person lowered to view", () => {
  it("drops their keys from the next one on, and goes on showing the display", async () => {
    const display = new Display();
    let operates = true;
    // Their hold itself is let go by the view that took it, which the downgrade closes.
    const control = { owner: "alice", canControl: () => true, onChange: () => () => undefined };
    const target: DesktopTarget = { socket: "/unused", control, used: () => undefined, resized: () => undefined };
    const views = new DesktopViews({ desktop: async () => target, connectSocket: () => display });
    server = createServer();
    server.on("upgrade", (req, socket, head) => {
      const request: DesktopRequest = {
        target: { session: "s", key: "bot:a" }, botId: "a", owner: "session-1", person: "alice", canOperate: true, mayOperate: () => operates,
        req, socket: socket as Socket, head, isCurrent: () => true,
      };
      views.open(request);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const ws = new WebSocket(`ws://127.0.0.1:${(server.address() as AddressInfo).port}/`);
    await new Promise((resolve, reject) => { ws.once("open", resolve); ws.once("error", reject); });
    const received = () => Buffer.concat(display.received);
    ws.send(Buffer.concat([HANDSHAKE, key(0x61)]));
    await expect.poll(() => received().includes(key(0x61))).toBe(true);
    operates = false;
    ws.send(Buffer.concat([key(0x62), updateRequest()]));
    await expect.poll(() => received().includes(updateRequest())).toBe(true);
    expect(received().includes(key(0x62))).toBe(false);
    expect(ws.readyState).toBe(WebSocket.OPEN);
    ws.terminate();
  });
});

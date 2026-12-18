// A browser suite's local page at a public address: a SOCKS5 upstream for `browserEngine.egress.proxy` that hands
// connections for that one address to the page, and refuses the rest. The gate's own policy is untouched.
import { once } from "node:events";
import { connect, createServer, type AddressInfo, type Socket } from "node:net";

const ADDRESS = "93.184.216.34";

export interface PublicSite {
  /** Where the page answers, for a browser behind the gate. */
  url: string;
  /** The value for `browserEngine.egress.proxy`. */
  proxy: string;
  close(): Promise<void>;
}

export async function openPublicSite(localPort: number): Promise<PublicSite> {
  const sockets = new Set<Socket>();
  const track = (socket: Socket) => {
    sockets.add(socket);
    socket.on("error", () => socket.destroy()).on("close", () => sockets.delete(socket));
  };
  // The only client is the gate, which sends the greeting and then an IPv4 CONNECT, each in one write it waits on.
  const server = createServer((client) => {
    track(client);
    client.once("data", () => {
      client.write(Buffer.from([5, 0]));
      client.once("data", (request: Buffer) => {
        const wanted = [...request.subarray(4, 8)].join(".") === ADDRESS && request[3] === 1 && request.readUInt16BE(8) === 80;
        if (!wanted) return void client.end(Buffer.from([5, 2, 0, 1, 0, 0, 0, 0, 0, 0]));
        const page = connect(localPort, "127.0.0.1", () => {
          client.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]));
          client.pipe(page).pipe(client);
        });
        track(page);
        client.on("close", () => page.destroy());
      });
    });
  });
  await once(server.listen(0, "127.0.0.1"), "listening");
  return {
    url: `http://${ADDRESS}`,
    proxy: `socks5://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => new Promise((resolve) => {
      for (const socket of sockets) socket.destroy();
      server.close(() => resolve());
    }),
  };
}

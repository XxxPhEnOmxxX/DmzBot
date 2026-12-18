import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer, request, type IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { EDGE_SOCKET_MODE, listenEdgeSocket } from "./edge-socket.ts";
import { ipcPeer, isProxied } from "./request-auth.ts";

// The VM's Caddy runs as its own user (deploy/caddy/Dockerfile, 2026-12-12-09), not as the server's: it can connect to
// the server's two sockets only when they are open to every user. They sit in the `edge` volume, which only the server
// and Caddy mount, and a request on one is a remote one to the server.
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe.skipIf(process.platform === "win32")("the server's sockets for the edge", () => {
  it("are open to every user whatever the umask, replacing one a stopped server left", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dmz-edge-socket-"));
    dirs.push(dir);
    const path = join(dir, "http.sock");
    writeFileSync(path, "left behind");
    const seen: IncomingMessage[] = [];
    const server = createServer((req, res) => {
      seen.push(req);
      res.end("ok");
    });
    const umask = process.umask(0o077);
    try {
      await new Promise<void>((resolve) => listenEdgeSocket(server, path, resolve));
    } finally {
      process.umask(umask);
    }
    try {
      expect(EDGE_SOCKET_MODE).toBe(0o666);
      expect(statSync(path).isSocket()).toBe(true);
      expect(statSync(path).mode & 0o777).toBe(0o666);
      // A request over it, even one naming loopback as its host, is remote: never the owner's loopback trust.
      const body = await new Promise<string>((resolve, reject) => {
        const sent = request({ socketPath: path, path: "/api/bots", headers: { host: "127.0.0.1:8799" } }, (response) => {
          let text = "";
          response.setEncoding("utf8").on("data", (chunk: string) => { text += chunk; }).on("end", () => resolve(text));
        });
        sent.on("error", reject);
        sent.end();
      });
      expect(body).toBe("ok");
      expect(seen).toHaveLength(1);
      expect(ipcPeer(seen[0]!)).toBe(true);
      expect(isProxied(seen[0]!)).toBe(true);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("is how the server opens its tunnel socket", () => {
    const index = readFileSync(join(import.meta.dirname, "index.ts"), "utf8");
    expect(index).toContain("listenEdgeSocket(tunnelListener, TUNNEL_SOCKET, ");
    expect(index).not.toContain("tunnelListener.listen(");
  });
});

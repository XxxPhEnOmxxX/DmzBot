import { chmodSync, rmSync } from "node:fs";
import type { Server } from "node:net";

/** The mode of the server's two sockets for Caddy (DMZ_TUNNEL_SOCKET, DMZ_WEBHOOK_SOCKET): open to every user. The VM's
 * Caddy runs as its own user (deploy/caddy/Dockerfile, 2026-12-12-09) and must connect to them. They sit in the `edge`
 * volume, which only the server and Caddy mount (a bot's box has its own /run), and a request on one is a remote one to
 * the server (ipcPeer, server/request-auth.ts): it never gets loopback trust. */
export const EDGE_SOCKET_MODE = 0o666;

/** Opens a socket the server listens on to every user, whatever the process's umask. */
export function openEdgeSocket(path: string): void {
  if (process.platform !== "win32") chmodSync(path, EDGE_SOCKET_MODE);
}

/** Listens on `path`, replacing a socket a stopped server left (a server killed with -9 never unlinks its own), and opens
 * it to every user before `listening` runs. A failed listen reaches the server's own "error" listeners, as before. */
export function listenEdgeSocket(server: Server, path: string, listening: () => void): void {
  if (process.platform !== "win32") rmSync(path, { force: true });
  server.listen(path, () => {
    openEdgeSocket(path);
    listening();
  });
}

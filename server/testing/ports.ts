// Ports for suites that boot real servers: probe first, so two suites at once never lose an unchecked bind.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createServer as createLock, type Server } from "node:net";

import { mcpOAuthRedirectUri } from "../mcp-oauth.ts";
import { forWorker } from "./worker-port.ts";

const isFree = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const probe = createServer();
    probe.once("error", () => resolve(false));
    probe.listen(port, "127.0.0.1", () => probe.close(() => resolve(true)));
  });

/** Ports this process handed out lately. A probe frees its port at once, so two fixtures booting side by side (as
 * Promise.all does) could each be handed the same free port before either binds it; a port handed out stays this
 * suite's until its server has had time to take it. */
const handedOut = new Map<number, number>();
const HELD_MS = 120_000;
const handedOutRecently = (port: number) => {
  const at = handedOut.get(port);
  if (at === undefined) return false;
  if (Date.now() - at < HELD_MS) return true;
  handedOut.delete(port);
  return false;
};

/** The name a process listens on while it holds `port`, which another test run on this machine then cannot take: the
 * workers of two runs have the same numbers, so worker-port.ts does not keep them apart. The name is the kernel's, never a
 * file: it goes when the process does, however it ends. macOS has none, and there a port is only probed. */
const lockName = (port: number): string | null =>
  process.platform === "linux" ? `\0dmz-test-port-${port}` : process.platform === "win32" ? `\\\\.\\pipe\\dmz-test-port-${port}` : null;

/** Null when another process holds the port. */
const lock = (port: number): Promise<{ release: () => void } | null> => {
  const name = lockName(port);
  if (name === null) return Promise.resolve({ release: () => {} });
  return new Promise((resolve) => {
    const held: Server = createLock((socket) => socket.destroy());
    held.once("error", () => resolve(null));
    held.listen(name, () => resolve({ release: () => held.close() }));
    held.unref();
  });
};

/** A base of this worker where every `base + offset` is free (the harness also opens a webhook receiver one above
 * itself). The ports are probed and let go before they are returned, for the server to take, and kept from every other
 * test process for HELD_MS. A range too narrow to share is one a suite keeps to itself. */
export async function freePortBlock(offsets: number[], from = 19_600, span = 3_000): Promise<number> {
  for (let attempt = 0; attempt < 40; attempt++) {
    const picked = from + Math.floor(Math.random() * span);
    const base = span < 64 ? picked : forWorker(picked);
    const ports = offsets.map((offset) => base + offset);
    if (ports.some(handedOutRecently)) continue;
    // Held before the probe, so a second call in this process meanwhile cannot pick the same ports.
    for (const port of ports) handedOut.set(port, Date.now());
    const locks = await Promise.all(ports.map(lock));
    const release = () => { for (const held of locks) held?.release(); };
    if (locks.every(Boolean) && (await Promise.all(ports.map(isFree))).every(Boolean)) {
      setTimeout(release, HELD_MS).unref();
      return base;
    }
    release();
    for (const port of ports) handedOut.delete(port);
  }
  throw new Error(`no free port block for offsets ${offsets.join(",")} in ${from}..${from + span}`);
}

/** The lowest port the OS hands out itself: Linux's ip_local_port_range, else IANA's dynamic range (macOS, Windows). */
function ephemeralFloor(): number {
  try {
    return Number(readFileSync("/proc/sys/net/ipv4/ip_local_port_range", "utf8").trim().split(/\s+/)[0]) || 49_152;
  } catch {
    return 49_152;
  }
}

/** A pre-registered sign-in app returns to one loopback port derived from the URL (mcpOAuthRedirectUri).
 * On Linux the top of 20000-39999 is the ephemeral range, held by client connections and TIME_WAIT, so
 * a query moves the derived port below it. */
export async function withFreeSignInPort(url: string): Promise<string> {
  const floor = ephemeralFloor();
  for (let attempt = 0; attempt < 200; attempt++) {
    const candidate = new URL(url);
    candidate.searchParams.set("app", String(attempt));
    const port = Number(new URL(mcpOAuthRedirectUri(candidate.toString())).port);
    if (port < floor && await isFree(port)) return candidate.toString();
  }
  throw new Error(`no free sign-in redirect port below ${floor} for ${url}`);
}

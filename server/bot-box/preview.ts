// The preview of a site a bot is building (ADR 0012, 5.8): its browser reaches `localhost:<port>` in the box of its own
// conversation, over that box's relay (relay.ts). Never the server, never the internet, and no port opens on the host.
import type { Socket } from "node:net";

import type { BoxRelay } from "./relay.ts";

export const PREVIEW_PORT_MIN = 1024;
export const MAX_PREVIEW_CONNECTIONS = 64;
/** While someone watches a preview, the conversation's engine counts as in use, this long at most. */
export const PREVIEW_HOLD_MS = 30 * 60_000;
const DIAL_MS = 3_000;
/** A preview connection with nothing sent either way this long is closed. */
const QUIET_MS = 10 * 60_000;

export const previewPort = (port: number): boolean => Number.isInteger(port) && port >= PREVIEW_PORT_MIN && port <= 65_535;

export interface PreviewBox {
  botId: string;
  /** The one conversation the process runs; null for a process the bot's conversations share. */
  threadId: string | null;
  /** The engine home of a shared process (`member-…` is one person's), else null. */
  home: string | null;
  /** The box's own loopback ports: its gates. */
  reserved: ReadonlySet<number>;
}

interface Held { since: number; last: number; watched(): boolean }
interface Entry extends PreviewBox { relay: BoxRelay; open: number }

export class PreviewBoxes {
  private readonly boxes: Entry[] = [];
  private readonly holds = new Map<string, Held>();

  /** Registers one box; the answer takes it out and closes its relay. */
  add(box: PreviewBox, relay: BoxRelay): () => void {
    const entry: Entry = { ...box, relay, open: 0 };
    this.boxes.push(entry);
    return () => {
      const at = this.boxes.indexOf(entry);
      if (at >= 0) this.boxes.splice(at, 1);
      relay.close();
    };
  }

  /** Security: the bot's own boxes for that conversation, or a shared process only in one person's home. */
  private of(botId: string, threadId: string, homeKey: string | null): Entry[] {
    const shared = (entry: Entry) => entry.threadId === null && homeKey !== null && homeKey.startsWith("member-") && entry.home === homeKey;
    return this.boxes.filter((entry) => entry.botId === botId && (entry.threadId === threadId || shared(entry))).reverse();
  }

  has(botId: string, threadId: string, homeKey: string | null): boolean {
    return this.of(botId, threadId, homeKey).length > 0;
  }

  /** A connection to `port` in the newest of those boxes that has it open, or null. */
  async connect(botId: string, threadId: string, homeKey: string | null, port: number): Promise<Socket | null> {
    if (!previewPort(port)) return null;
    for (const entry of this.of(botId, threadId, homeKey)) {
      if (entry.reserved.has(port) || entry.open >= MAX_PREVIEW_CONNECTIONS) continue;
      entry.open += 1;
      const done = () => { entry.open -= 1; };
      try {
        const socket = await entry.relay.connect(port, DIAL_MS);
        socket.once("close", done);
        socket.setTimeout(QUIET_MS, () => socket.destroy());
        return socket;
      } catch {
        done();
      }
    }
    return null;
  }

  /** A preview connection opened for the conversation while its browser is watched. A stretch ends PREVIEW_HOLD_MS after
   * it began, whatever connects meanwhile; a new one starts after that long with no connection. */
  hold(threadId: string, watched: () => boolean, now: number = Date.now()): void {
    const known = this.holds.get(threadId);
    const since = known && now - known.last < PREVIEW_HOLD_MS ? known.since : now;
    this.holds.set(threadId, { since, last: now, watched });
    for (const [other, hold] of this.holds) if (now - hold.last >= 2 * PREVIEW_HOLD_MS) this.holds.delete(other);
  }

  held(threadId: string, now: number = Date.now()): boolean {
    const hold = this.holds.get(threadId);
    return hold !== undefined && now - hold.since < PREVIEW_HOLD_MS && hold.watched();
  }
}

export const previewBoxes = new PreviewBoxes();

/** Whether this conversation's idle engine is kept for a preview someone is looking at (session-idle.ts). */
export function previewHeld(threadId: string | undefined, now: number = Date.now(), boxes: PreviewBoxes = previewBoxes): boolean {
  return threadId !== undefined && boxes.held(threadId, now);
}

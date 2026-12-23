// The address of a channel whose system calls it. Security invariant: whoever does not prove the channel's secret gets one
// answer, whether the channel exists or not, after the same steps, and nothing of the request is stored.
import { randomBytes } from "node:crypto";
import type { ServerResponse } from "node:http";

import type { FlowNode } from "../../shared/event-channel.ts";
import { header, type IngressDoor, json, readRawBytes } from "../webhook-ingress.ts";
import type { Intake } from "./connector.ts";
import type { Options } from "./registry/contract.ts";
import { channelLists } from "./registry/index.ts";
import { findEntry } from "./registry/schema.ts";
import type { EventChannels } from "./store.ts";

/** Channels whose refusals are remembered; past it the one quiet for longest is forgotten. */
const MAX_REFUSED = 1_000;
const ADDRESS = /^\/hooks\/(ch_[\w-]+)(?:\/([^/]+))?$/;

export interface ChannelIngress {
  /** Answers every request to /hooks/ch_…, and leaves the others. */
  door: IngressDoor;
  /** Requests refused at a channel's address since the server started: in memory only, for the thousand channels refused
   * last, so null also means nobody remembers. */
  refused(channel: string): { count: number; lastAt: number } | null;
}

const statusOf = (error: unknown): number => {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" ? status : 500;
};

function text(res: ServerResponse, value: string): void {
  res.writeHead(200, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" });
  res.end(value);
}

function decoded(segment: string | undefined): string | undefined {
  try { return segment === undefined ? undefined : decodeURIComponent(segment); } catch { return undefined; }
}

export function createChannelIngress(store: EventChannels, intake: Intake, { now = Date.now }: { now?: () => number } = {}): ChannelIngress {
  const refusals = new Map<string, { count: number; lastAt: number }>();
  /** What a channel that is not there is checked against. Its secret never leaves this process. */
  const nobody = { source: { id: "", type: "source", auth: { kind: "header-secret" } } as FlowNode, secret: randomBytes(32).toString("base64url") };

  function called(id: string): { source: FlowNode; secret: string | null } | null {
    const source = store.get(id)?.flow.nodes.find(({ type }) => type === "source");
    if (!source || findEntry(channelLists, "sources", source.mode as string)?.connector !== "webhook") return null;
    return { source, secret: store.secret(id, "secret") };
  }

  function refuse(res: ServerResponse, id: string, exists: boolean): void {
    if (exists) {
      const count = (refusals.get(id)?.count ?? 0) + 1;
      refusals.delete(id);
      refusals.set(id, { count, lastAt: now() });
      if (refusals.size > MAX_REFUSED) refusals.delete(refusals.keys().next().value!);
    }
    json(res, 401, { error: "Invalid webhook URL or secret" });
  }

  const door: IngressDoor = async (req, res, url) => {
    const [, id, segment] = ADDRESS.exec(url.pathname) ?? [];
    if (!id) return false;
    const answer = (status: number, error: string) => { json(res, status, { error }); return true; };
    if (req.method !== "GET" && req.method !== "POST") return answer(405, "Webhooks accept POST requests");
    let body: Buffer;
    try { body = await readRawBytes(req); } catch (error) {
      return statusOf(error) === 413 ? answer(413, "Webhook body is too large") : answer(400, "Could not read webhook body");
    }
    if (store.keyLost) return answer(503, "Try again later");
    try {
      const channel = called(id), { source, secret } = channel ?? nobody;
      const auth = source.auth as Options & { kind: string }, verify = (source.verify ?? { kind: "none" }) as Options & { kind: string };
      const held = findEntry(channelLists, "auth", auth.kind)!.proves({ header: (name) => header(req, name.toLowerCase()), pathSecret: decoded(segment), body, now: now() }, secret ?? nobody.secret, auth);
      const proven = held && channel !== null;
      const parsed = proven && req.method === "POST" ? findEntry(channelLists, "body", (source.body as string | undefined) ?? "json")!.parse(body.toString("utf8")) : null;
      const check = findEntry(channelLists, "verify", verify.kind)!.answer({
        method: req.method, query: url.searchParams, body: parsed?.value, proven, token: store.secret(id, "token") ?? undefined,
      }, verify);
      if (check && "echo" in check) { text(res, check.echo); return true; }
      if (check || !proven || req.method !== "POST") { refuse(res, id, channel !== null); return true; }
      if (!parsed) { intake.unreadable(id); return answer(400, "The body is not what this channel takes"); }
      intake.take(id, { header: (name) => header(req, name.toLowerCase()), body: parsed.value, headers: Object.keys(req.headers) });
      json(res, 202, { accepted: true });
      return true;
    } catch (error) {
      if (statusOf(error) === 409) return answer(409, "This channel is not on");
      // The error's name alone: its message could carry the event.
      console.error(`event channels: a request to ${id} failed (${error instanceof Error ? error.name : "error"})`);
      return answer(500, "Webhook receiver failed");
    }
  };

  return { door, refused: (id) => (store.get(id) ? refusals.get(id) ?? null : null) };
}

/** The receiver takes one door: these, tried in order. */
export function firstDoor(...doors: IngressDoor[]): IngressDoor {
  return async (req, res, url) => {
    for (const door of doors) if (await door(req, res, url)) return true;
    return false;
  };
}

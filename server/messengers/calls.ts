// The address at which the service of a channel calls this server (spec, section 4). Security invariants: whoever does not
// prove a call gets one answer, the same bytes whether the channel exists or not; nothing of it is read, counted or stored
// before that; and 200 is said only once all it brought is stored, for after it the service never says it again.
import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { isIP } from "node:net";

import { LOCAL_NAME } from "../mcp-public-url.ts";
import { isFixedBlock } from "../safe-fetch.ts";
import { header, type IngressDoor, json, MAX_CALL_BODY_BYTES, readRawBytes } from "../webhook-ingress.ts";
import type { MessengerDb } from "./db.ts";
import type { CallRequest, DriverContext, MessengerConnection, MessengerDriver, MessengerRef } from "./driver.ts";
import { createVault } from "./secrets.ts";

/** Bodies of this door that nobody proved yet, at once: a crowd here leaves the receiver's other places to the others. */
export const MAX_UNPROVEN = 8;
/** What is not stored by then is asked for again, while it goes on being stored. */
const STORED_WITHIN_MS = 15_000;
const RETRY_AFTER_S = "5";
/** The longest address a service is known to take. */
const MAX_ADDRESS = 200;
const PATH = /\/hooks\/mg_([\w-]+)$/, ADDRESS = /^\/hooks\/mg_([\w-]+)(?:\?|$)/;

type CallAddress = NonNullable<DriverContext["call"]>;

export interface CallsDeps {
  store: MessengerDb;
  channel(id: string): MessengerRef | null;
  kinds: readonly string[];
  driverOf(kind: string): MessengerDriver | null;
  /** Null while it is not on. */
  connectionOf(channel: string): MessengerConnection | null;
  /** The public receiver, and the address it is known by outside. */
  receiver(): { available: boolean; baseUrl: string };
}

/** Security: only the kind of an error is logged, since its text may carry what the call brought. */
const warn = (what: string, id: string, error: unknown) => console.error(`channels: ${what} (${id}): ${error instanceof Error ? error.name : typeof error}`);

/** Null for an address nobody outside could call. It is not tried: only what it says is looked at. */
function reachable(baseUrl: string): string | null {
  let url: URL;
  try { url = new URL(baseUrl); } catch { return null; }
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) return null;
  if (LOCAL_NAME.test(host) || (isIP(host) && isFixedBlock(host))) return null;
  return url.href.replace(/\/+$/, "");
}

/** Closes the connection too: what is left of a body nobody will read is not waited for. */
function refuse(res: ServerResponse, status: number, error: string, headers: Record<string, string> = {}): true {
  for (const [name, value] of Object.entries({ connection: "close", ...headers })) res.setHeader(name, value);
  json(res, status, { error });
  return true;
}
const unknown = (res: ServerResponse) => refuse(res, 401, "Invalid webhook URL or secret");
const again = (res: ServerResponse) => refuse(res, 503, "Try again later", { "retry-after": RETRY_AFTER_S });

/** The door while the module is shut. No channel can be told from another then, so each of this shape is asked to call
 * again, and nothing the service holds is given up. */
export const closedDoor: IngressDoor = async (req, res) => (ADDRESS.test(req.url ?? "") ? again(res) : false);

export function createCalls({ store, channel, kinds, driverOf, connectionOf, receiver }: CallsDeps, { waitMs = STORED_WITHIN_MS }: { waitMs?: number } = {}) {
  const vault = createVault(store);
  /** What a call is checked against where there is no secret. It never leaves this process. */
  const nobody = randomBytes(32);
  let unproven = 0;

  const tokenOf = (id: string) => store.refOf("call", id);
  /** How the calls to `id` are proven. One that is not there goes through the steps of one that is. */
  function called(id: string): { there: boolean; calls: MessengerDriver["calls"] } {
    const found = channel(id), own = found && driverOf(found.kind)?.calls;
    return own ? { there: true, calls: own } : { there: false, calls: kinds.map((kind) => driverOf(kind)?.calls).find(Boolean) };
  }

  /** True once all that the call brought is stored. */
  async function stored(id: string, body: Buffer): Promise<boolean> {
    const connection = connectionOf(id);
    if (!connection?.called) return false;
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<false>((done) => { timer = setTimeout(() => done(false), waitMs); });
    const kept = connection.called(body).then(() => true, (error: unknown) => { warn("a call could not be taken", id, error); return false; });
    try { return await Promise.race([kept, late]); } finally { clearTimeout(timer); }
  }

  /** The body, or null when it answered: it is not read before its headers say it is worth it. */
  async function bodyOf(req: IncomingMessage, res: ServerResponse): Promise<Buffer | null> {
    const size = header(req, "content-length");
    if (size === undefined || req.headers["transfer-encoding"] !== undefined) { refuse(res, 411, "Webhooks need a content length"); return null; }
    if (Number(size) > MAX_CALL_BODY_BYTES) { refuse(res, 413, "Webhook body is too large"); return null; }
    try { return await readRawBytes(req, MAX_CALL_BODY_BYTES); } catch { refuse(res, 400, "Could not read webhook body"); return null; }
  }

  // As it was asked for, and not as it reads once put right: the receiver gives a body its time by the same letters.
  const door: IngressDoor = async (req, res, url) => {
    const [, id] = ADDRESS.exec(req.url ?? "") ?? [];
    if (id === undefined) return false;
    const { method } = req;
    if (method !== "GET" && method !== "POST") return refuse(res, 405, "Webhooks accept POST requests", { allow: "GET, POST" });
    const { there, calls } = called(id), request: Omit<CallRequest, "body"> = { method, header: (name) => header(req, name.toLowerCase()), query: url.searchParams };
    if (!calls) return unknown(res);

    const proof = (body: Buffer) => {
      const secrets = vault.secretsOf(id);
      const said = calls.proves({ ...request, body }, { secret(name) { const kept = secrets.read(name); return kept?.length ? kept : nobody; }, token: tokenOf(id) });
      return there ? said : null;
    };
    let body: Buffer = Buffer.alloc(0), proven = false;
    try {
      if (!calls.mayRead(request)) return unknown(res);
      if (method === "GET") {
        const said = proof(body);
        if (said?.is !== "echo") return unknown(res);
        res.writeHead(200, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" });
        res.end(said.text);
        return true;
      }
      if (unproven >= MAX_UNPROVEN) return again(res);
      unproven += 1;
      try {
        const read = await bodyOf(req, res);
        if (!read) return true;
        body = read;
        proven = proof(body)?.is === "proven";
      } finally { unproven -= 1; }
    } catch (error) { warn("a call could not be checked", id, error); }
    if (!proven) return unknown(res);
    if (!await stored(id, body)) return again(res);
    json(res, 200, { received: true });
    return true;
  };

  return {
    door,
    /** Whether a service could call this server at all. */
    public(): boolean {
      const { available, baseUrl } = receiver();
      return available && reachable(baseUrl) !== null;
    },
    /** Where the service calls the channel. Null while it could not. Security: with the code, someone may point another
     * account's calls here, so it goes only to the service and to who administers the channel. */
    addressOf(id: string): CallAddress | null {
      const { available, baseUrl } = receiver(), base = available ? reachable(baseUrl) : null, url = `${base}/hooks/mg_${id}`;
      if (base === null || url.length > MAX_ADDRESS) return null;
      return {
        url, token: tokenOf(id),
        // An id is of one channel alone, so it is known by it under the address this server had before, too.
        ours(address) {
          const at = URL.canParse(address) ? PATH.exec(new URL(address).pathname)?.[1] : undefined;
          if (at === undefined) return null;
          return at === id ? "this" : channel(at) || address.startsWith(`${base}/`) ? "other" : null;
        },
      };
    },
  };
}
export type Calls = ReturnType<typeof createCalls>;

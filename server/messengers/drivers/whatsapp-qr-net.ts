// The one way out of the WhatsApp connection, for its WebSocket and its files: the library takes an agent for each of its
// requests and never the server's safeFetch, which covers no WebSocket.
// Security invariant: only WhatsApp's names, only over TLS that proves the name, and at each connection, a redirect's and
// a reconnection's too, the name is resolved here, every address is checked by the server's fixed blocks, and the
// connection goes to the checked addresses with no second lookup. The address of a file comes from whoever sent it.
import { Agent, type AgentOptions } from "node:https";
import type { Duplex } from "node:stream";
import { connect, type ConnectionOptions } from "node:tls";

import { FIXED_BLOCK_CODE, isFixedBlock, pinnedLookup, resolveName, type SafeFetchOptions } from "../../safe-fetch.ts";

/** The `code` of a request refused before anything was looked up. */
export const NOT_WHATSAPP_CODE = "DMZ_NOT_WHATSAPP";

const NAMES = /^(?:web\.whatsapp\.com|(?:[a-z0-9-]+\.)+whatsapp\.net)$/;
const PORT = 443;
/** Node ends a request that was given up only once this answers, so a lookup that is stuck would hold it. */
const LOOKUP_MS = 10_000;

export interface WhatsAppAgentOptions extends SafeFetchOptions {
  /** Opens the connection to the checked address: over TLS unless a test passes its own. */
  dial?(options: ConnectionOptions): Duplex;
}

/** Without the address: it is written by someone outside, and errors reach logs. */
const refused = (message: string, code: string) => Object.assign(new Error(message), { code });

function soon<T>(work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout;
  const late = new Promise<never>((_done, fail) => { timer = setTimeout(() => fail(refused("The name took too long to be found.", "ETIMEDOUT")), LOOKUP_MS); });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

export function createWhatsAppAgent({ resolve = resolveName, isBlocked = (address) => isFixedBlock(address), dial = connect }: WhatsAppAgentOptions = {}): Agent {
  let over = false;

  async function open(asked: ConnectionOptions): Promise<Duplex> {
    const host = String(asked.host ?? "").toLowerCase();
    if (!NAMES.test(host) || Number(asked.port) !== PORT || asked.path) throw refused("This address is not WhatsApp's.", NOT_WHATSAPP_CODE);
    const addresses = await soon(resolve(host));
    if (over) throw refused("This connection is over.", "ERR_CANCELED");
    if (!addresses.length) throw refused("The name could not be found.", "ENOTFOUND");
    if (addresses.some(({ address }) => isBlocked(address))) throw refused("The name leads to this machine, a private network or a reserved address.", FIXED_BLOCK_CODE);
    // Nothing of what the request asked for goes along but the protocol it speaks: it could name another place or lower the guard.
    return dial({ host, port: PORT, servername: host, rejectUnauthorized: true, lookup: pinnedLookup(addresses), ...(asked.ALPNProtocols ? { ALPNProtocols: asked.ALPNProtocols } : {}) });
  }

  class WhatsAppAgent extends Agent {
    override createConnection(options: AgentOptions, done: (error: Error | null, socket: Duplex) => void): undefined {
      open(options as ConnectionOptions).then((socket) => done(null, socket), (error: Error) => done(error, undefined as never));
    }
    override destroy(): void { over = true; super.destroy(); }
  }
  // No connection is kept to be used again: each is a new check.
  return new WhatsAppAgent({ keepAlive: false });
}

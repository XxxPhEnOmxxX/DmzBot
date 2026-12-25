// Where data_load may go: public addresses, judged as the server's other fetches judge them (safe-fetch.ts), and the
// exact internal ones an administrator released for data (../internal-addresses.ts).
// Security invariant: a file from http or https is downloaded here, by safeFetch, which checks and pins every hop, so
// DuckDB never opens a network connection for it. A database is opened by DuckDB itself, so its address must be written
// in a form that reads one way only, and every address its host has must be public, or released.
import { createWriteStream } from "node:fs";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { basename } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";

import type { AddressScheme } from "../../shared/internal-addresses.ts";
import { released } from "../internal-addresses.ts";
import { createSafeFetch, FIXED_BLOCK_CODE, isFixedBlock, type ResolvedAddress, type SafeFetchOptions } from "../safe-fetch.ts";
import { DATA_LIMITS } from "../../shared/data-surface.ts";
import { DataFailure, type DataExtension, type LoadFrom } from "./types.ts";

export interface LoadNetwork extends SafeFetchOptions {
  /** Security: whether this load may use a released internal address. Closed unless the caller says so: a conversation
   * answering a link or the API may not, since whoever asks may have no right to the source. */
  internal?: boolean;
  /** Told when an internal address is refused. */
  refused?(): void;
  /** Whether the agents may reach a destination; null refuses it. `released`: an address released for data needs no line
   * in the server's list. `unverifiable`: DuckDB picks the real host itself, so restricted access refuses it. */
  admit?(target: Destination, about?: { released?: boolean; unverifiable?: boolean }): Admitted | null;
  /** Told of a remote source whose addresses all passed, right before it is opened (host/work-events.ts). */
  opening?(source: string): void;
}

export interface Destination { host: string; port: number }
/** `reached` records the destination, once it was. */
export interface Admitted { reached(): void }

const refusal = (message: string): DataFailure => new DataFailure({ code: "source_unsupported", message: `data_load reaches public addresses only${message}` });

function internal(host: string, network: LoadNetwork | undefined): DataFailure {
  network?.refused?.();
  const way = !network?.internal ? "This conversation never reaches internal addresses."
    : "An administrator can release that exact address for data sources, and a load reaches it then. app_settings show_card released-addresses, with value scheme://host:port, puts that control in this chat.";
  return refusal(`, and ${host} is on this computer, its network or a cloud's own service. ${way}`);
}

const outside = (hint = ""): DataFailure => new DataFailure({ code: "source_unsupported", message: `That destination is outside the agents' allowed internet destinations, so data_load did not reach it. An administrator changes them: the server's internet access or this bot's own list.${hint}` });

function admit(network: LoadNetwork | undefined, target: Destination, about?: { released?: boolean; unverifiable?: boolean }, hint?: string): Admitted | undefined {
  if (!network?.admit) return undefined;
  const admitted = network.admit(target, about);
  if (!admitted) throw outside(hint);
  return admitted;
}

const portOf = (url: URL): number => Number(url.port) || (url.protocol === "https:" ? 443 : 80);
const bare = (host: string): string => host.replace(/^\[|\]$/gu, "");

const resolveName = (host: string): Promise<ResolvedAddress[]> => lookup(host, { all: true, verbatim: true }).catch(() => []);

/** Security: whether this load's caller may use the released address it names. */
const releasedForData = (network: LoadNetwork | undefined, scheme: AddressScheme, host: string, port: number, addresses: readonly ResolvedAddress[]): boolean =>
  network?.internal === true && released("data", { scheme, host, port }, addresses.map(({ address }) => address));

const releasedUrl = (network: LoadNetwork | undefined, url: URL, addresses: readonly ResolvedAddress[]): boolean => {
  const scheme = url.protocol === "https:" ? "https" : "http";
  return releasedForData(network, scheme, url.hostname, portOf(url), addresses);
};

/** Every address the host has, once all of them are public or `release` opens them. */
async function allowedAddresses(host: string, port: number, network: LoadNetwork | undefined, release: (addresses: readonly ResolvedAddress[]) => boolean): Promise<ResolvedAddress[]> {
  const name = bare(host);
  const literal = isIP(name);
  const addresses = literal ? [{ address: name, family: literal }] : await (network?.resolve ?? resolveName)(name);
  if (!addresses.length) {
    // Security: a destination outside the list answers the same whether or not it exists.
    admit(network, { host: name, port });
    throw new DataFailure({ code: "source_not_found", message: `${name} could not be found.` });
  }
  if (addresses.some(({ address }) => (network?.isBlocked ?? isFixedBlock)(address)) && !release(addresses)) throw internal(name, network);
  return addresses;
}

/** The parameters that change how a database connection talks, never where it goes or which server files it reads. */
const DATABASE_PARAMETERS = {
  postgres: ["sslmode", "connect_timeout", "application_name", "channel_binding", "gssencmode", "target_session_attrs", "options"],
  mysql: ["ssl-mode", "compression"],
};

/** Security: all a released MySQL address may say besides its server, each at most once and written exactly so, since
 * the extension decodes the values it reads. No ssl-mode=verify_identity: the connection names the IP, not the host. */
const RELEASED_MYSQL: Record<string, readonly string[]> = {
  "ssl-mode": ["disabled", "preferred", "required", "verify_ca"],
  compression: ["disabled", "preferred", "required"],
};

function checkReleasedMysql(query: string | undefined): void {
  const pairs = query?.split("&") ?? [];
  const seen = new Set<string>();
  for (const pair of pairs) {
    const [name, value] = pair.split("=") as [string, string];
    if (seen.has(name) || !RELEASED_MYSQL[name]?.includes(value)) {
      throw refusal(", and a released internal MySQL server is reached by its IP address, so its certificate's name cannot be checked. Use ssl-mode=disabled, preferred, required or ssl-mode=verify_ca, and compression=disabled, preferred or required, each once.");
    }
    seen.add(name);
  }
}

/** Security: DuckDB's extensions parse the address with their own readers, which differ from URL's on `#`, a second `@`
 * and the like. Only this grammar, which all of them read alike, goes through. */
const PART = "[^:@/?#=&\\s]*";
const DATABASE_URL = new RegExp(`^(postgres|postgresql|mysql)://(?:${PART}(?::${PART})?@)?([A-Za-z0-9._-]+|\\[[0-9A-Fa-f:.]+\\])(?::(\\d{1,5}))?(?:/${PART})?(?:\\?(${PART}=${PART}(?:&${PART}=${PART})*))?$`, "d");

/** The connection string DuckDB gets. Postgres takes the checked address beside the name, which TLS still verifies.
 * MySQL has no such field: a released internal server is named by the checked IP in the name's place. A public MySQL
 * keeps its name, for TLS identity checks, so a name that changes its answer before it connects is not caught. */
async function checkedDatabase(type: "postgres" | "mysql", connection: string, network?: LoadNetwork): Promise<{ connection: string; reached?(): void }> {
  const read = DATABASE_URL.exec(connection);
  if (!read || (read[1] === "mysql") !== (type === "mysql")) {
    const port = type === "mysql" ? 3306 : 5432;
    throw refusal(`, and checks a database's server before connecting, so write the connection as ${type}://user:password@host:${port}/database, with one host. A key=value connection string or a local socket is not taken. Percent-encode : @ / ? # = & and spaces inside the user, password or database.`);
  }
  const [, , host, port, query] = read;
  const allowed = DATABASE_PARAMETERS[type];
  if (query?.split("&").some((pair) => !allowed.includes(pair.split("=")[0]!))) throw refusal(`, and a database address takes only these parameters: ${allowed.join(", ")}.`);
  let opened = false;
  const release = (addresses: readonly ResolvedAddress[]) => (opened = releasedForData(network, type, host!, Number(port ?? (type === "mysql" ? 3306 : 5432)), addresses));
  const target = { host: bare(host!), port: Number(port ?? (type === "mysql" ? 3306 : 5432)) };
  const [first] = await allowedAddresses(host!, target.port, network, release);
  const admitted = admit(network, target, { released: opened });
  const to = (checked: string) => ({ connection: checked, ...(admitted ? { reached: admitted.reached } : {}) });
  if (type === "postgres") return to(`${connection}${query === undefined ? "?" : "&"}hostaddr=${first!.address}`);
  if (!opened) return to(connection);
  checkReleasedMysql(query);
  const [start, end] = read.indices![2]!;
  return to(`${connection.slice(0, start)}${first!.family === 6 ? `[${first!.address}]` : first!.address}${connection.slice(end)}`);
}

const AZURE_HOSTS = /\.(blob|dfs)\.core\.(windows\.net|chinacloudapi\.cn|usgovcloudapi\.net)$/iu;

/** The provider's own domain for an object storage address: approximate, since DuckDB picks the region and follows its
 * redirects itself. */
function storageHost(source: string): string {
  if (/^s3:/iu.test(source)) return "s3.amazonaws.com";
  if (/^gs:/iu.test(source)) return "storage.googleapis.com";
  if (/^r2:/iu.test(source)) return "r2.cloudflarestorage.com";
  if (/^hf:/iu.test(source)) return "huggingface.co";
  const account = /^(?:az|azure):\/\/([^/]*)/iu.exec(source)?.[1];
  return account && AZURE_HOSTS.test(account) ? account.toLowerCase() : "blob.core.windows.net";
}

/** Refuses a remote file's address before anything is opened. */
async function checkRemoteFile(source: string, network?: LoadNetwork): Promise<(() => void) | undefined> {
  if (/^https?:\/\//iu.test(source)) {
    if (!URL.canParse(source)) throw refusal(", and that address could not be read.");
    const url = new URL(source);
    await allowedAddresses(url.hostname, portOf(url), network, (addresses) => releasedUrl(network, url, addresses));
    return;
  }
  // Object storage goes to its provider's own endpoint; DuckDB lets a query string point it elsewhere.
  if (/^(?:s3|gs|r2):/iu.test(source) && source.includes("?")) throw refusal(", so a load cannot set its own storage endpoint: remove the ? and what follows it. To match several files, use *, not ?.");
  if (/\?.*=/u.test(source)) throw refusal(", so a load cannot set its own storage endpoint: remove the parameters after ?.");
  const azure = /^(?:az|azure):\/\/([^/]*)/iu.exec(source)?.[1];
  if (azure?.includes(".") && !AZURE_HOSTS.test(azure)) throw refusal(`, and ${azure} is not an Azure storage host. Load a file on another host by its https:// address.`);
  if (!/^(?:s3|gs|r2|az|azure|hf):/iu.test(source)) return;
  return admit(network, { host: storageHost(source), port: 443 }, { unverifiable: true }, " Object storage addresses cannot be checked while access is restricted: load the file by its https:// address.")?.reached;
}

/** Saves the file an http or https address answers with. */
async function downloadTo(source: string, path: string, signal: AbortSignal, network?: LoadNetwork): Promise<void> {
  const url = new URL(source);
  const headers = new Headers({ "accept-encoding": "identity" });
  if (url.username || url.password) {
    headers.set("authorization", `Basic ${Buffer.from(`${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`).toString("base64")}`);
    url.username = "";
    url.password = "";
  }
  // Every hop is judged; the one before is recorded once it sent the fetch on, the last once it answered.
  let hop: Admitted | undefined;
  const judge = (to: URL, addresses: readonly ResolvedAddress[]) => {
    hop?.reached();
    hop = admit(network, { host: bare(to.hostname), port: portOf(to) }, { released: addresses.some(({ address }) => (network?.isBlocked ?? isFixedBlock)(address)) && releasedUrl(network, to, addresses) });
  };
  const answer = await createSafeFetch(network)(url, { headers, signal, admit: judge, release: (to, addresses) => releasedUrl(network, to, addresses) }).catch((error: unknown) => {
    const cause = (error as { cause?: Error & { code?: string } }).cause;
    if (cause?.code === FIXED_BLOCK_CODE) throw internal("the address it redirects to", network);
    throw cause ? new DataFailure({ code: "source_not_found", message: `${source} could not be fetched: ${cause.message}` }) : error;
  });
  hop?.reached();
  if (!answer.ok || !answer.body) {
    await answer.body?.cancel();
    throw new DataFailure({ code: "source_not_found", message: `${source} answered HTTP ${answer.status}.` });
  }
  await pipeline(Readable.fromWeb(answer.body as ReadableStream), createWriteStream(path, { mode: 0o600 }), { signal });
}

/** A remote load's plans, every address checked before anything is opened; a database's connection is the checked one. */
export async function checkPlans<Plan extends { url?: string; attach?: { type: "postgres" | "mysql" | "sqlite"; connection: string }; reached?(): void }>(plans: Plan[], source: string, network?: LoadNetwork): Promise<Plan[]> {
  for (const plan of plans) {
    const { attach, url } = plan;
    if (attach) {
      const checked = await checkedDatabase(attach.type as "postgres" | "mysql", attach.connection, network);
      attach.connection = checked.connection;
      plan.reached = checked.reached;
    } else plan.reached = await checkRemoteFile(url ?? source, network);
  }
  network?.opening?.(source);
  return plans;
}

/** How an http or https plan loads: the server downloads the file into the stage, and DuckDB reads it there. */
export function downloadFrom(plan: { kind: string; extensions?: DataExtension[] }, url: string, signal: AbortSignal, network?: LoadNetwork): LoadFrom {
  const suffix = plan.kind === "gsheet" ? ".csv" : /(?:\.[A-Za-z0-9]{1,10}){0,2}$/.exec(basename(new URL(url).pathname))![0];
  // The download keeps the time a remote read had inside DuckDB's own statement.
  const save = (path: string) => downloadTo(url, path, AbortSignal.any([signal, AbortSignal.timeout(DATA_LIMITS.sqlTimeoutMs)]), network);
  return { kind: "download", suffix, save, extensions: plan.extensions?.filter((extension) => extension === "excel") };
}

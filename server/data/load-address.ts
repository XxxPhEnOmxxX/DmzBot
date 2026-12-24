// Where data_load may go: public addresses only, judged as the server's other fetches judge them (safe-fetch.ts).
// Security invariant: a file from http or https is downloaded here, by safeFetch, which checks and pins every hop, so
// DuckDB never opens a network connection for it. A database is opened by DuckDB itself, so its address must be written
// in a form that reads one way only, and every address its host has must be public.
import { createWriteStream } from "node:fs";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { basename } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";

import { createSafeFetch, FIXED_BLOCK_CODE, isFixedBlock, type ResolvedAddress, type SafeFetchOptions } from "../safe-fetch.ts";
import { DATA_LIMITS } from "../../shared/data-surface.ts";
import { DataFailure, type DataExtension, type LoadFrom } from "./types.ts";

/** For tests: how a name resolves and which addresses are closed. */
export type LoadNetwork = SafeFetchOptions;

const refusal = (message: string): DataFailure => new DataFailure({ code: "source_unsupported", message: `data_load reaches public addresses only${message}` });
const internal = (host: string) => refusal(`, and ${host} is on this computer, its network or a cloud's own service. Internal servers cannot be loaded until an administrator can release them, which is not available yet.`);

const resolveName = (host: string): Promise<ResolvedAddress[]> => lookup(host, { all: true, verbatim: true }).catch(() => []);

/** Every address the host has, once all of them are public. */
async function publicAddresses(host: string, network: LoadNetwork | undefined): Promise<ResolvedAddress[]> {
  const name = host.replace(/^\[|\]$/gu, "");
  const literal = isIP(name);
  const addresses = literal ? [{ address: name, family: literal }] : await (network?.resolve ?? resolveName)(name);
  if (!addresses.length) throw new DataFailure({ code: "source_not_found", message: `${name} could not be found.` });
  if (addresses.some(({ address }) => (network?.isBlocked ?? isFixedBlock)(address))) throw internal(name);
  return addresses;
}

/** The parameters that change how a database connection talks, never where it goes or which server files it reads. */
const DATABASE_PARAMETERS = {
  postgres: ["sslmode", "connect_timeout", "application_name", "channel_binding", "gssencmode", "target_session_attrs", "options"],
  mysql: ["ssl-mode", "compression", "connect-timeout"],
};

/** Security: DuckDB's extensions parse the address with their own readers, which differ from URL's on `#`, a second `@`
 * and the like. Only this grammar, which all of them read alike, goes through. */
const PART = "[^:@/?#=&\\s]*";
const DATABASE_URL = new RegExp(`^(postgres|postgresql|mysql)://(?:${PART}(?::${PART})?@)?([A-Za-z0-9._-]+|\\[[0-9A-Fa-f:.]+\\])(?::\\d{1,5})?(?:/${PART})?(?:\\?(${PART}=${PART}(?:&${PART}=${PART})*))?$`);

/** The connection string DuckDB gets. Postgres takes the checked address beside the name, which TLS still verifies.
 * MySQL has no such field, and putting the address in the name's place would break TLS identity checks, so its name is
 * resolved again when it connects: a name that changes its answer in between is not caught. */
async function checkedDatabase(type: "postgres" | "mysql", connection: string, network?: LoadNetwork): Promise<string> {
  const read = DATABASE_URL.exec(connection);
  if (!read || (read[1] === "mysql") !== (type === "mysql")) {
    const port = type === "mysql" ? 3306 : 5432;
    throw refusal(`, and checks a database's server before connecting, so write the connection as ${type}://user:password@host:${port}/database, with one host. A key=value connection string or a local socket is not taken. Percent-encode : @ / ? # = & and spaces inside the user, password or database.`);
  }
  const [, , host, query] = read;
  const allowed = DATABASE_PARAMETERS[type];
  if (query?.split("&").some((pair) => !allowed.includes(pair.split("=")[0]!))) throw refusal(`, and a database address takes only these parameters: ${allowed.join(", ")}.`);
  const [first] = await publicAddresses(host!, network);
  return type === "postgres" ? `${connection}${query === undefined ? "?" : "&"}hostaddr=${first!.address}` : connection;
}

const AZURE_HOSTS = /\.(blob|dfs)\.core\.(windows\.net|chinacloudapi\.cn|usgovcloudapi\.net)$/iu;

/** Refuses a remote file's address before anything is opened. */
async function checkRemoteFile(source: string, network?: LoadNetwork): Promise<void> {
  if (/^https?:\/\//iu.test(source)) {
    if (!URL.canParse(source)) throw refusal(", and that address could not be read.");
    await publicAddresses(new URL(source).hostname, network);
    return;
  }
  // Object storage goes to its provider's own endpoint; DuckDB lets a query string point it elsewhere.
  if (/\?.*=/u.test(source)) throw refusal(", so a load cannot set its own storage endpoint: remove the parameters after ?.");
  const azure = /^(?:az|azure):\/\/([^/]*)/iu.exec(source)?.[1];
  if (azure?.includes(".") && !AZURE_HOSTS.test(azure)) throw refusal(`, and ${azure} is not an Azure storage host. Load a file on another host by its https:// address.`);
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
  const answer = await createSafeFetch(network)(url, { headers, signal }).catch((error: unknown) => {
    const cause = (error as { cause?: Error & { code?: string } }).cause;
    if (cause?.code === FIXED_BLOCK_CODE) throw internal("the address it redirects to");
    throw cause ? new DataFailure({ code: "source_not_found", message: `${source} could not be fetched: ${cause.message}` }) : error;
  });
  if (!answer.ok || !answer.body) {
    await answer.body?.cancel();
    throw new DataFailure({ code: "source_not_found", message: `${source} answered HTTP ${answer.status}.` });
  }
  await pipeline(Readable.fromWeb(answer.body as ReadableStream), createWriteStream(path, { mode: 0o600 }), { signal });
}

/** A remote load's plans, every address checked before anything is opened; a database's connection is the checked one. */
export async function checkPlans<Plan extends { url?: string; attach?: { type: "postgres" | "mysql" | "sqlite"; connection: string } }>(plans: Plan[], source: string, network?: LoadNetwork): Promise<Plan[]> {
  for (const { attach, url } of plans) {
    if (attach) attach.connection = await checkedDatabase(attach.type as "postgres" | "mysql", attach.connection, network);
    else await checkRemoteFile(url ?? source, network);
  }
  return plans;
}

/** How an http or https plan loads: the server downloads the file into the stage, and DuckDB reads it there. */
export function downloadFrom(plan: { kind: string; extensions?: DataExtension[] }, url: string, signal: AbortSignal, network?: LoadNetwork): LoadFrom {
  const suffix = plan.kind === "gsheet" ? ".csv" : /(?:\.[A-Za-z0-9]{1,10}){0,2}$/.exec(basename(new URL(url).pathname))![0];
  // The download keeps the time a remote read had inside DuckDB's own statement.
  const save = (path: string) => downloadTo(url, path, AbortSignal.any([signal, AbortSignal.timeout(DATA_LIMITS.sqlTimeoutMs)]), network);
  return { kind: "download", suffix, save, extensions: plan.extensions?.filter((extension) => extension === "excel") };
}

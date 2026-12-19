// Server: --url, --port, DMZBOT_URL or DMZ_PORT, else the desktop ports. A credential never travels while a server
// is being looked for; it is a script token, from DMZBOT_TOKEN or --token-file only (a command line leaks).
import { readFileSync } from "node:fs";

import { EXIT, flag, HeadlessError, usageError, type Flags } from "./args.ts";
import { BOT_SHELL_HINT } from "./bot-shell.ts";

type McpModule = typeof import("../../scripts/mcp-server.ts");
export type ToolCaller = McpModule["handleToolCall"];
export type Requester = McpModule["request"];
export type ToolHooks = Parameters<ToolCaller>[4];

export interface ClientDeps {
  env: NodeJS.ProcessEnv;
  /** control-dmz: a verb that changes something never runs on a server it merely found. */
  requireExplicitForMutations?: boolean;
  callTool?: ToolCaller;
  request?: Requester;
  /** `team apply|export --as`: the operator credential, held in memory by this process and sent only to this container's own
   * port. It never comes from argv, the environment or a file, and it is taken out of every error message. */
  operatorCredential?: string;
}

const DISCOVERY_PORTS = [8799, 18799, 28799];

let mcpModule: Promise<McpModule> | undefined;

export async function loadMcp(): Promise<McpModule> {
  mcpModule ??= import("../../scripts/mcp-server.ts");
  try {
    return await mcpModule;
  } catch (error) {
    mcpModule = undefined;
    throw usageError(`DMZBOT_URL is not usable: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Who the requests go as: a token given for this command, the operator credential, or none. */
export type ClientIdentity = { kind: "token" } | { kind: "operator" } | { kind: "none" };

/** Where a person gets what this command line signs in with. */
export const GET_A_TOKEN = "create a script token in the web app (Settings, Your account (Sua conta), under Script tokens (Tokens de script), shown with Advanced mode on), then set DMZBOT_TOKEN or pass --token-file FILE";

export interface HeadlessClient {
  baseUrl: string;
  explicit: boolean;
  identity: ClientIdentity;
  json<T = any>(path: string, init?: RequestInit): Promise<T>;
  /** `stream` lifts the request timeout. */
  raw(path: string, init?: RequestInit & { stream?: boolean }): Promise<Response>;
  tool(name: string, args: Record<string, unknown>, hooks?: ToolHooks, signal?: AbortSignal): Promise<any>;
}

/** Never printed. */
export function readToken(flags: Flags, env: NodeJS.ProcessEnv): string | undefined {
  const file = flag(flags, "token-file");
  if (file !== undefined) {
    let token: string;
    try {
      token = readFileSync(file, "utf8").trim();
    } catch (error) {
      throw usageError(`--token-file ${file} could not be read (${(error as NodeJS.ErrnoException).code ?? "error"})`);
    }
    if (!token) throw usageError(`--token-file ${file} is empty`);
    return token;
  }
  return env.DMZBOT_TOKEN?.trim() || undefined;
}

export function namedServer(flags: Flags, env: NodeJS.ProcessEnv): { url: string } | { port: string } | undefined {
  const url = flag(flags, "url")?.trim();
  if (url) return { url };
  const port = flag(flags, "port")?.trim();
  if (port) return { port };
  if (env.DMZBOT_URL?.trim()) return { url: env.DMZBOT_URL.trim() };
  return env.DMZ_PORT?.trim() ? { port: env.DMZ_PORT.trim() } : undefined;
}

/** The port the server listens on inside its container: DMZ_PORT, else the compose default. */
export function containerPort(env: NodeJS.ProcessEnv): number {
  const port = Number(env.DMZ_PORT?.trim() || "8799");
  if (!Number.isInteger(port) || port < 1 || port > 65_535) throw usageError("DMZ_PORT must be 1-65535");
  return port;
}

/** Never lets the credential out in a message. */
const scrubbed = (credential: string) => (error: unknown): never => {
  if (error instanceof Error && error.message.includes(credential)) error.message = error.message.split(credential).join("«credential»");
  throw error;
};

export async function openClient(flags: Flags, deps: ClientDeps, mutating: boolean): Promise<HeadlessClient> {
  const mcp = await loadMcp();
  if (deps.operatorCredential) {
    const credential = deps.operatorCredential;
    const baseUrl = `http://127.0.0.1:${containerPort(deps.env)}`;
    const request = deps.request ?? mcp.request;
    const withCredential = (init: RequestInit = {}): RequestInit => {
      const headers = new Headers(init.headers);
      headers.set("Authorization", `Bearer ${credential}`);
      return { ...init, headers };
    };
    const fetcher = (path: string, init: RequestInit = {}) => Promise.resolve(request(path, withCredential(init), baseUrl)).catch(scrubbed(credential));
    const callTool = deps.callTool ?? mcp.handleToolCall;
    return {
      baseUrl, explicit: true, identity: { kind: "operator" },
      json: (path, init) => fetcher(path, init),
      async raw(path, init = {}) {
        const { stream, ...rest } = init;
        const timeout = stream ? undefined : AbortSignal.timeout(60_000);
        const signal = rest.signal && timeout ? AbortSignal.any([rest.signal, timeout]) : rest.signal ?? timeout;
        return fetch(`${baseUrl}${path}`, { ...withCredential(rest), ...(signal ? { signal } : {}) }).catch(scrubbed(credential));
      },
      tool: (name, args, hooks, signal) => Promise.resolve(callTool(name, args, fetcher, signal, hooks)).catch(scrubbed(credential)),
    };
  }
  const token = readToken(flags, deps.env);
  const identity: ClientIdentity = token ? { kind: "token" } : { kind: "none" };
  const named = namedServer(flags, deps.env);
  let baseUrl: string;
  if (named && "url" in named) {
    try {
      baseUrl = mcp.validateBaseUrl(named.url);
    } catch (error) {
      throw usageError(error instanceof Error ? error.message : String(error));
    }
  } else if (named) {
    const port = Number(named.port);
    if (!Number.isInteger(port) || port < 1 || port > 65_535) throw usageError("--port must be 1-65535");
    baseUrl = `http://127.0.0.1:${port}`;
  } else {
    if (mutating && deps.requireExplicitForMutations) {
      throw usageError("mutating commands require an explicit DmzBot instance", "start `control-dmz launch`, then pass its URL with --url");
    }
    if (token) {
      throw usageError("a token needs a named server, so it is never sent while looking for one",
        "pass --url (or --port), or set DMZBOT_URL or DMZ_PORT");
    }
    try {
      baseUrl = await mcp.probeBaseUrls(DISCOVERY_PORTS.map((port) => `http://127.0.0.1:${port}`));
    } catch {
      throw new HeadlessError(`no DmzBot server answered on 127.0.0.1 ports ${DISCOVERY_PORTS.join(", ")}`, EXIT.unreachable,
        "start one with `dmzbot serve`, or name one with --url or DMZBOT_URL");
    }
  }
  const request = deps.request ?? mcp.request;
  const callTool = deps.callTool ?? mcp.handleToolCall;
  const withAuth = (init: RequestInit = {}): RequestInit => {
    if (!token) return init;
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${token}`);
    return { ...init, headers };
  };
  const fetcher = (path: string, init: RequestInit = {}) => request(path, withAuth(init), baseUrl);
  return {
    baseUrl,
    explicit: named !== undefined,
    identity,
    json: (path, init) => fetcher(path, init),
    async raw(path, init = {}) {
      const { stream, ...rest } = init;
      const timeout = stream ? undefined : AbortSignal.timeout(60_000);
      const signal = rest.signal && timeout ? AbortSignal.any([rest.signal, timeout]) : rest.signal ?? timeout;
      return fetch(`${baseUrl}${path}`, { ...withAuth(rest), ...(signal ? { signal } : {}) });
    },
    tool: (name, args, hooks, signal) => callTool(name, args, fetcher, signal, hooks),
  };
}

export function serverWords(message: string): string {
  const body = /^DmzBot API error \(\d+\): ([\s\S]*)$/.exec(message)?.[1];
  if (body === undefined) return message;
  try {
    const said = (JSON.parse(body) as { error?: unknown }).error;
    return typeof said === "string" && said.trim() ? said.trim() : message;
  } catch {
    return message;
  }
}

/** What the command knew when the server refused it, for a hint that leads somewhere. */
export interface RefusalContext {
  botShell?: boolean;
  identity?: ClientIdentity;
}

function tokenHint(context: RefusalContext): string {
  if (context.botShell) return BOT_SHELL_HINT;
  if (context.identity?.kind === "token") return `the token may have ended or lack the permission: ${GET_A_TOKEN}`;
  return GET_A_TOKEN;
}

export async function explain(error: unknown, baseUrl?: string, context: RefusalContext = {}): Promise<HeadlessError> {
  if (error instanceof HeadlessError) return error;
  const mcp = await loadMcp().catch(() => undefined);
  const raw = error instanceof Error ? error.message : String(error);
  const message = serverWords(raw);
  if (mcp && error instanceof mcp.ToolInputError) return usageError(message);
  const status = typeof (error as { status?: unknown })?.status === "number" ? (error as { status: number }).status : undefined;
  if (status === 401 && context.identity?.kind === "operator") {
    return new HeadlessError("this server did not accept this command's credential", EXIT.needsLogin, "run the command again inside the server container: the credential lasts 10 minutes and works once");
  }
  if (status === 403 && context.identity?.kind === "operator") {
    return new HeadlessError(`the server refused this person's request: ${message.replace(/^forbidden: /, "")}`, EXIT.notAllowed);
  }
  if (status === 401) {
    const said = context.identity?.kind === "token" ? "this server did not accept the token given" : "this server needs a token";
    return new HeadlessError(said, EXIT.needsLogin, tokenHint(context));
  }
  if (status === 403) {
    const said = message === raw && /paired session token/.test(raw) ? "a change from a program on this computer needs a token" : message;
    const unsigned = !context.botShell && (context.identity === undefined || context.identity.kind === "none");
    return new HeadlessError(`not allowed: ${said.replace(/^forbidden: /, "")}`, unsigned ? EXIT.needsLogin : EXIT.notAllowed, tokenHint(context));
  }
  if (status === 404 && /^no such (bot|channel|conversation|task|message)\b/i.test(message)) {
    return new HeadlessError(message, EXIT.notFound, "dmzbot bots and dmzbot channels list the ids");
  }
  if (status === 409) return new HeadlessError(message, EXIT.conflict, "it is busy: stop it first (dmzbot stop BOT), or try again when it finishes");
  if (/cannot report a conversation's job/.test(message)) return new HeadlessError(message, EXIT.unreachable, "update DmzBot on the server");
  const cause = (error as { cause?: { code?: unknown } })?.cause?.code;
  if ((error instanceof TypeError && /fetch failed/i.test(message)) || cause === "ECONNREFUSED" || cause === "ENOTFOUND"
    || (error instanceof Error && (error.name === "TimeoutError" || /timed out|aborted due to timeout/i.test(message)))) {
    return new HeadlessError(`cannot reach DmzBot${baseUrl ? ` at ${baseUrl}` : ""}`, EXIT.unreachable,
      "check the server is running and the address is right (dmzbot doctor)");
  }
  if (error instanceof Error && error.name === "AbortError") return new HeadlessError("stopped", EXIT.interrupted);
  return new HeadlessError(message, EXIT.failed);
}

export async function readJob(client: HeadlessClient, threadId: string, query: Record<string, string> = {}): Promise<Record<string, any>> {
  try {
    return await client.json(`/api/threads/${encodeURIComponent(threadId)}/job?${new URLSearchParams(query).toString()}`);
  } catch (error) {
    const status = (error as { status?: number }).status;
    const message = error instanceof Error ? error.message : String(error);
    if (status === 404 && !/no such conversation/.test(message)) {
      throw new HeadlessError("this DmzBot server cannot report a conversation's job", EXIT.unreachable, "update DmzBot on the server");
    }
    throw error;
  }
}

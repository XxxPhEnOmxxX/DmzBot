// Signs Claude in without a terminal (change 2027-01-01-08): the server runs the unmodified `claude setup-token` and hands
// back the one-year token it prints, for the vault. That command only talks to a terminal, so it runs under util-linux's
// `script`; the person opens its link and pastes the code Claude shows.
// Security: it runs outside the bot box in a throwaway home with a clean environment. Its output is read only for the link
// and the token, and is never logged, kept or sent on; neither the code nor the token is ever an argument.
import type { ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ProviderAuthenticationStatus } from "../contracts.ts";
import { withSignInReason, type SignInOutcome } from "../../shared/sign-in-outcome.ts";
import { killCliTree, outsideBoxOptions, resolveCli, spawnCli } from "../procs.ts";
import { userErrorThrown } from "../user-errors.ts";
import { claudeLoginCode, claudeSignInLink } from "./claude-login-auth.ts";

const MAX_OUTPUT = 262_144;
/** Wide enough that neither the link nor the token is ever wrapped. */
const COLUMNS = 4_000;
const TOKEN = /(sk-ant-oat\d{2}-[A-Za-z0-9_-]{20,4096})(?![A-Za-z0-9_-])./s;
const REFUSED = /OAuth\s*error|invalid\s*(authorization\s*)?code|expired|denied|rejected/i;
// oxlint-disable-next-line no-control-regex -- terminal escapes end a link
const LINK = /https:\/\/[^\s\u0007\u001b]+(?=[\s\u0007\u001b])/g;
/** What the command needs of the server's environment: its programs, its language and its way out. */
const KEPT_ENV = ["PATH", "LANG", "LC_ALL", "TZ", "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "no_proxy", "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE"];

const problem = (key: Parameters<typeof userErrorThrown>[0], reason: SignInOutcome, status = 409) =>
  Object.assign(withSignInReason(userErrorThrown(key), reason), { status });
const GONE = () => problem("serverError.claudeToken.gone", "interrupted");

export function setupTokenLink(output: string): string | null {
  for (const [found] of output.matchAll(LINK)) {
    const link = claudeSignInLink(found);
    if (link && new URL(link).pathname.endsWith("/oauth/authorize")) return link;
  }
  return null;
}

/** The token, once something follows it: a chunk that ends inside it is never taken for the whole. */
export const printedToken = (output: string): string | null => TOKEN.exec(output)?.[1] ?? null;

const quoted = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;

interface Flow {
  id: string;
  owner: string;
  home: string;
  child: ChildProcess | null;
  link: string | null;
  expiresAt: string;
  output: string;
  codeSent: boolean;
  ended: Error | null;
  started: { resolve(): void; reject(error: Error): void };
  token?: { resolve(token: string): void; reject(error: Error): void };
  timers: Set<NodeJS.Timeout>;
}

export interface SetupTokenTimes { start?: number; life?: number; finish?: number }

/** One sign-in at a time per instance, seen and finished only by the session that began it. */
export class ClaudeSetupToken {
  private readonly flows = new Map<string, Flow>();
  private readonly times: Required<SetupTokenTimes>;

  constructor(times: SetupTokenTimes = {}) {
    this.times = { start: 30_000, life: 15 * 60_000, finish: 60_000, ...times };
  }

  async start(instanceId: string, owner: string, cli: string): Promise<ProviderAuthenticationStatus> {
    if (process.platform !== "linux") throw problem("serverError.claudeToken.unavailable", "failed");
    const before = this.flows.get(instanceId);
    if (before && !before.ended && before.owner !== owner) throw problem("serverError.claudeToken.busy", "failed");
    if (before) this.end(instanceId, before, GONE());
    const flow: Flow = {
      id: randomUUID(), owner, home: mkdtempSync(join(tmpdir(), "dmz-claude-token-")), child: null, link: null,
      expiresAt: new Date(Date.now() + this.times.life).toISOString(), output: "", codeSent: false, ended: null,
      started: { resolve: () => {}, reject: () => {} }, timers: new Set(),
    };
    this.flows.set(instanceId, flow);
    const ready = new Promise<void>((resolve, reject) => { flow.started = { resolve, reject }; });
    this.after(flow, this.times.start, () => { if (!flow.link) this.end(instanceId, flow, problem("serverError.claudeToken.noLink", "timed_out")); });
    this.after(flow, this.times.life, () => this.end(instanceId, flow, problem("serverError.claudeToken.expired", "expired")));
    this.run(instanceId, flow, cli);
    await ready;
    return this.view(flow);
  }

  status(instanceId: string, owner: string, flowId: string): ProviderAuthenticationStatus {
    return this.view(this.mine(instanceId, owner, flowId));
  }

  /** Hands the pasted code over and answers with the token, which the caller saves; nothing of it stays here. */
  async complete(instanceId: string, owner: string, flowId: string, pasted: string): Promise<string> {
    const flow = this.mine(instanceId, owner, flowId);
    const stdin = flow.child?.stdin;
    if (flow.codeSent || !flow.link || !stdin?.writable) throw GONE();
    const code = claudeLoginCode(pasted);
    if (!code) throw problem("serverError.claudeToken.wrongCode", "wrong_code", 400);
    flow.codeSent = true;
    flow.output = "";
    const printed = new Promise<string>((resolve, reject) => { flow.token = { resolve, reject }; });
    this.after(flow, this.times.finish, () => this.end(instanceId, flow, problem("serverError.claudeToken.noToken", "timed_out")));
    stdin.write(code);
    // Enter goes on its own: with the code, the command takes both as one paste.
    this.after(flow, 300, () => { if (stdin.writable) stdin.write("\r"); });
    return printed;
  }

  cancel(instanceId: string, owner: string, flowId: string): void {
    const flow = this.flows.get(instanceId);
    if (flow?.owner === owner && flow.id === flowId) this.end(instanceId, flow, problem("serverError.claudeToken.gone", "cancelled"));
  }

  private mine(instanceId: string, owner: string, flowId: string): Flow {
    const flow = this.flows.get(instanceId);
    if (!flow || flow.ended || flow.owner !== owner || flow.id !== flowId) throw GONE();
    return flow;
  }

  private view(flow: Flow): ProviderAuthenticationStatus {
    return { phase: "waiting", flowId: flow.id, authorizationUrl: flow.link, expiresAt: flow.expiresAt };
  }

  private after(flow: Flow, ms: number, run: () => void): void {
    const timer = setTimeout(run, ms);
    timer.unref();
    flow.timers.add(timer);
  }

  private run(instanceId: string, flow: Flow, cli: string): void {
    const failed = (error: unknown) => {
      const missing = (error as NodeJS.ErrnoException | undefined)?.code === "ENOENT";
      this.end(instanceId, flow, missing ? problem("serverError.claudeToken.notInstalled", "not_installed") : problem("serverError.claudeToken.notStarted", "failed"));
    };
    let child: ChildProcess;
    try {
      const resolved = resolveCli(cli, ["setup-token"]);
      // `script` hides the program it runs from the guard on folders a bot can write, so the program is asked about here.
      const { env } = outsideBoxOptions(resolved.command, { env: { ...process.env, ...resolved.env } });
      const clean: NodeJS.ProcessEnv = { HOME: flow.home, CLAUDE_CONFIG_DIR: flow.home, TERM: "xterm-256color", SHELL: "/bin/sh", BROWSER: "true", DISABLE_AUTOUPDATER: "1", ...resolved.env };
      for (const name of KEPT_ENV) if (env?.[name] !== undefined) clean[name] = env[name];
      const command = [resolved.command, ...resolved.args].map(quoted).join(" ");
      child = spawnCli("script", ["-qefc", `stty cols ${COLUMNS} rows 50; exec ${command}`, "/dev/null"], { cwd: flow.home, env: clean, stdio: ["pipe", "pipe", "pipe"] });
    } catch (error) {
      return failed(error);
    }
    flow.child = child;
    child.stdin?.on("error", () => {});
    child.stderr?.on("data", () => {});
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => this.read(instanceId, flow, chunk));
    child.once("error", failed);
    child.once("close", (code) => {
      if (flow.ended) return;
      this.read(instanceId, flow, "\n");
      if (flow.ended) return;
      if (code === 127) return this.end(instanceId, flow, problem("serverError.claudeToken.notInstalled", "not_installed"));
      this.end(instanceId, flow, flow.codeSent ? problem("serverError.claudeToken.noToken", "exited") : problem("serverError.claudeToken.notStarted", "exited"));
    });
  }

  private read(instanceId: string, flow: Flow, chunk: string): void {
    if (flow.ended) return;
    if (flow.link && !flow.codeSent) return;
    flow.output = (flow.output + chunk).slice(-MAX_OUTPUT);
    if (!flow.link) {
      flow.link = setupTokenLink(flow.output);
      if (!flow.link) return;
      flow.output = "";
      flow.started.resolve();
      return;
    }
    const token = printedToken(flow.output);
    if (token) {
      flow.token?.resolve(token);
      this.end(instanceId, flow, GONE());
    } else if (REFUSED.test(flow.output)) this.end(instanceId, flow, problem("serverError.claudeToken.refused", "refused"));
  }

  private end(instanceId: string, flow: Flow, error: Error): void {
    if (flow.ended) return;
    flow.ended = error;
    flow.output = "";
    for (const timer of flow.timers) clearTimeout(timer);
    flow.started.reject(error);
    flow.token?.reject(error);
    if (this.flows.get(instanceId) === flow) this.flows.delete(instanceId);
    const clean = () => rmSync(flow.home, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    const { child } = flow;
    if (!child) return clean();
    void killCliTree(child, 1_500).catch(() => false).then(clean).catch(() => {});
  }
}

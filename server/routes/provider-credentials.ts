// A provider's declaration and key (change 2026-12-14-27), for whoever holds providers.manage: written, never read back.
// A Claude subscription's token is kept the same way, bound to Anthropic with no declaration to make (claude-token.ts).
// A change of destination removes the saved key, and every change goes to the Audit without it.
import { isIP } from "node:net";
import { z } from "zod";

import { addressClass } from "../../shared/egress-addresses.mjs";
import type { ProviderCredentialStatus, ProviderDeclaration } from "../../shared/provider-credential.ts";
import { BOX_BROKER_PORT, BOX_EGRESS_PORT } from "../bot-box/box.ts";
import { persistableInstanceConfigs, type AppConfig } from "../config.ts";
import { declarationProblem, declaredProvider, hasOwnAddress, usableDeclaration } from "../credential-declaration.ts";
import type { ClaudeSetupToken } from "../drivers/claude-setup-token.ts";
import { CLAUDE_TOKEN_DESTINATION, takesClaudeToken } from "../drivers/claude-token.ts";
import { signInReasonOf } from "../../shared/sign-in-outcome.ts";
import { userError, userErrorFields } from "../user-errors.ts";
import type { InstanceConfigMap } from "../contracts.ts";
import { released, targetOf } from "../internal-addresses.ts";
import type { AuditEntry } from "../identity/audit.ts";
import { destinationOf, type ProviderCredentialStore } from "../provider-credential-store.ts";
import { may, type RequestAuth } from "../request-auth.ts";
import { PASS, type RouteContext } from "./table.ts";

export interface ProviderCredentialDeps {
  store: ProviderCredentialStore;
  record(entry: AuditEntry): void;
  /** The server's own port, which no internal address may name on this machine. */
  port: number;
  /** How an internal address' name is looked up. */
  resolve(host: string): Promise<ReadonlyArray<{ address: string }>>;
  /** Whether bots run inside the sandbox, and the sign-in file there that would stop one. */
  sandbox?: { boxed(): boolean; loginFile(driver: string): string | undefined };
  /** Claude's sign-in that makes the token on this server, for who would rather not open a terminal. */
  setupToken?: ClaudeSetupToken;
  /** Told of a key saved or removed, of a destination declared with no key lost, and of an instance removed. */
  refusals?: { credentialChanged(instanceId: string): void; declared(instanceId: string): void; forgotten(instanceId: string): void };
}

export interface ProviderCredentialHost {
  cfg: AppConfig;
  busy: { get(): boolean; set(busy: boolean): void };
  inUse(instanceId: string): boolean;
  persist(instanceId: string, instances: InstanceConfigMap): Promise<void>;
  changed(): void;
}

const declarationBody = z.object({
  keyEnv: z.string().trim().min(1).max(100), header: z.string().trim().min(1).max(100),
  baseUrlEnv: z.string().trim().min(1).max(100).optional(), baseUrl: z.string().trim().min(1).max(2000), internal: z.boolean().optional(),
  models: z.array(z.string().trim().min(1).max(200)).max(100).optional(),
}).strict();
/** Printable, with no space: what a header can carry, and no line break to add another. */
const credentialBody = z.object({ secret: z.string().trim().regex(/^[\x21-\x7e]{1,8192}$/) }).strict();

const JSON_ONLY = { error: "content-type must be application/json" };
const ROUTE = /^\/api\/instances\/([\w.-]+)\/(declaration|credential)$/;

/** Each instance that takes a declaration, with it and the state of its key. Only for who manages providers: the member's
 * list drops both (instances.ts memberInstances). */
export function withProviderCredentials(described: unknown, configs: InstanceConfigMap, store: ProviderCredentialStore, sandbox?: ProviderCredentialDeps["sandbox"]): unknown {
  if (!Array.isArray(described)) return described;
  return described.map((instance: Record<string, unknown>) => {
    const id = String(instance.instanceId), declared = declaredProvider(configs[id]);
    if (!declared) {
      const held = configs[id] && takesClaudeToken(configs[id]);
      if (!held) return instance;
      const off = sandbox && !sandbox.boxed();
      const loginFile = off ? undefined : sandbox?.loginFile(configs[id]!.driver);
      const credential: ProviderCredentialStatus = { state: store.state(id, CLAUDE_TOKEN_DESTINATION), ...(off ? { sandboxOff: true } : {}), ...(loginFile ? { loginFile } : {}) };
      return { ...instance, credential };
    }
    const credential: ProviderCredentialStatus = { state: store.state(id, declared.declaration) };
    return { ...instance, credential, ...(declared.declaration ? { declaration: declared.declaration } : {}) };
  });
}

/** An address as the Audit keeps it: its query and fragment may carry a secret. */
const audited = (baseUrl: string) => {
  const url = new URL(baseUrl);
  return `${url.origin}${url.pathname}`;
};

/** An instance that is removed takes its key with it, and its internal address' release is recorded as withdrawn. */
export function forgetProviderCredentials(deps: ProviderCredentialDeps | undefined, auth: RequestAuth, instanceId: string, entry: InstanceConfigMap[string]): void {
  if (!deps) return;
  deps.store.remove(instanceId);
  deps.refusals?.forgotten(instanceId);
  const declaration = declaredProvider(entry)?.declaration;
  if (declaration?.internal) deps.record({ actor: actorOf(auth) ?? "system", event: "agents.internal-endpoint-removed", details: { resource: instanceId, address: audited(declaration.baseUrl) } });
}

/** Why an internal address may not be declared: never cloud metadata, link-local or a reserved address, on this
 * machine never the server's port or the box's own, and only once released on the providers list (ADR 0025). */
async function internalRefusal(baseUrl: string, deps: ProviderCredentialDeps): Promise<{ error: string } | null> {
  const url = new URL(baseUrl);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host) ? [{ address: host }] : await deps.resolve(host).catch(() => []);
  if (!addresses.length) return { error: "That address was not found." };
  const port = Number(url.port) || (url.protocol === "https:" ? 443 : 80);
  const reserved = [deps.port, BOX_BROKER_PORT, BOX_EGRESS_PORT];
  for (const { address } of addresses) {
    const kind = addressClass(address);
    if (kind === "metadata" || kind === "link-local" || kind === "reserved") return { error: "That address can never be released." };
    if ((kind === "loopback" || kind === "this-machine") && reserved.includes(port)) return { error: "That port belongs to this server." };
  }
  return released("provider", targetOf(url), addresses.map(({ address }) => address)) ? null : userError("serverError.addresses.providerNotReleased");
}

const SIGN_IN_ROUTE = /^\/api\/instances\/([\w.-]+)\/credential\/(start|complete|cancel|status)$/;

/** Signing Claude in from the page (2027-01-01-08): the link, then the code, and the token goes straight to the vault.
 * Nothing answers with the code or the token, and only the session that began a sign-in sees or finishes it. */
async function claudeTokenSignIn(ctx: RouteContext, deps: ProviderCredentialDeps, host: ProviderCredentialHost): Promise<typeof PASS | void> {
  const { req, res, method, path, url, auth, json, readBody } = ctx;
  const route = SIGN_IN_ROUTE.exec(path);
  if (!route || !deps.setupToken || method !== (route[2] === "status" ? "GET" : "POST")) return PASS;
  const actor = actorOf(auth);
  if (!actor || auth.kind !== "session") return json(res, 403, userError("serverError.identity.permission", { permission: "providers.manage" }));
  if (method === "POST" && route[2] !== "start" && !String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
    return json(res, 415, JSON_ONLY);
  }
  res.setHeader("cache-control", "no-store");
  const [, instanceId, action] = route as unknown as [string, string, "start" | "complete" | "cancel" | "status"];
  const owner = auth.session.id, flows = deps.setupToken;
  const entry = () => {
    const instances = persistableInstanceConfigs(host.cfg), found = Object.hasOwn(instances, instanceId) ? instances[instanceId] : undefined;
    return found && !declaredProvider(found) && takesClaudeToken(found) ? found : null;
  };
  const taken = entry();
  if (!taken) return json(res, 404, userError("serverError.claudeToken.gone"));
  if (deps.sandbox && !deps.sandbox.boxed()) return json(res, 409, userError("serverError.provider.tokenNeedsSandbox"));
  try {
    if (action === "status") return json(res, 200, { auth: flows.status(instanceId, owner, url.searchParams.get("flowId") ?? "") });
    if (action === "start") {
      const cli = (taken.config as { cli?: unknown } | undefined)?.cli;
      return json(res, 200, { auth: await flows.start(instanceId, owner, typeof cli === "string" && cli ? cli : "claude") });
    }
    const body = await readBody(req, 8192), flowId = typeof body?.flowId === "string" ? body.flowId : "";
    if (action === "cancel") {
      flows.cancel(instanceId, owner, flowId);
      return json(res, 200, { ok: true });
    }
    const secret = await flows.complete(instanceId, owner, flowId, typeof body?.code === "string" ? body.code : "");
    // The engine may have been removed or moved to a key while Claude answered.
    if (!entry()) return json(res, 404, userError("serverError.claudeToken.gone"));
    deps.store.set(instanceId, secret, CLAUDE_TOKEN_DESTINATION);
    deps.record({ actor, event: "agents.provider-key-saved", details: { resource: instanceId } });
    deps.refusals?.credentialChanged(instanceId);
    host.changed();
    return json(res, 200, { ok: true });
  } catch (error) {
    const fields = userErrorFields(error), reason = signInReasonOf(error);
    if (!fields.errorKey) throw error;
    return json(res, (error as { status?: number }).status ?? 409, { error: (error as Error).message, ...fields, ...(reason ? { reason } : {}) });
  }
}

export async function providerCredentialRoute(ctx: RouteContext, deps: ProviderCredentialDeps | undefined, host: ProviderCredentialHost): Promise<typeof PASS | void> {
  const { req, res, method, path, auth, json, readBody } = ctx;
  if (deps && SIGN_IN_ROUTE.test(path)) return claudeTokenSignIn(ctx, deps, host);
  const route = ROUTE.exec(path);
  if (!deps || !route || (method !== "PUT" && method !== "DELETE")) return PASS;
  const actor = actorOf(auth);
  if (!actor) return json(res, 403, { error: "Only a signed-in person who manages providers can change this." });
  if (method === "PUT" && !String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
    return json(res, 415, JSON_ONLY);
  }
  res.setHeader("cache-control", "no-store");
  const [, instanceId, what] = route as unknown as [string, string, "declaration" | "credential"];
  const body = method === "PUT" ? await readBody(req, 16384) : null;
  const record = (event: AuditEntry["event"], details: Record<string, string> = {}) => deps.record({ actor, event, details: { resource: instanceId, ...details } });
  const instances = persistableInstanceConfigs(host.cfg);
  const entry = Object.hasOwn(instances, instanceId) ? instances[instanceId] : undefined;
  if (!entry) return json(res, 404, { error: "unknown instance" });
  const declared = declaredProvider(entry);
  const token = !declared && what === "credential" && takesClaudeToken(entry);
  if (!declared && !token) return json(res, 400, hasOwnAddress(entry) ? userError("serverError.provider.codexOwnAddress") : { error: "This engine does not take a declared provider." });

  if (what === "credential") {
    if (method === "DELETE") {
      if (deps.store.remove(instanceId)) {
        record("agents.provider-key-removed");
        deps.refusals?.credentialChanged(instanceId);
        host.changed();
      }
      return json(res, 200, { state: "missing" });
    }
    const parsed = credentialBody.safeParse(body);
    if (!parsed.success) return json(res, 400, { error: "Enter the key on one line, without spaces." });
    if (token && deps.sandbox && !deps.sandbox.boxed()) return json(res, 409, userError("serverError.provider.tokenNeedsSandbox"));
    const destination = token ? CLAUDE_TOKEN_DESTINATION : declared!.declaration;
    if (!destination) return json(res, 409, { error: "Declare the provider's address before saving its key." });
    deps.store.set(instanceId, parsed.data.secret, destination);
    record("agents.provider-key-saved");
    deps.refusals?.credentialChanged(instanceId);
    host.changed();
    return json(res, 200, { state: "configured" });
  }

  let next: ProviderDeclaration | undefined;
  if (method === "PUT") {
    const parsed = declarationBody.safeParse(body);
    next = parsed.success ? usableDeclaration(entry.driver, parsed.data) ?? undefined : undefined;
    const problem = parsed.success ? declarationProblem(entry.driver, parsed.data) : null;
    if (problem) return json(res, 400, userError(problem));
    if (!next) return json(res, 400, { error: "Check the key's variable, the header and the address." });
    const refusal = next.internal ? await internalRefusal(next.baseUrl, deps) : null;
    if (refusal) return json(res, 400, { ...refusal });
  }
  if (host.busy.get()) return json(res, 409, { error: "provider settings are already being updated" });
  if (host.inUse(instanceId)) return json(res, 409, { error: "Wait for bots using this engine to finish before changing its settings." });
  host.busy.set(true);
  try {
    // Read again inside the busy section: an address lookup waited in between.
    const current = persistableInstanceConfigs(host.cfg);
    const target = current[instanceId]!;
    const before = declaredProvider(target)?.declaration;
    const config: Record<string, unknown> = { ...(target.config as Record<string, unknown> | undefined) };
    if (next) config.declaration = next;
    else delete config.declaration;
    // The key goes first: a failure after it leaves no key, never a key for a destination it was not given to.
    const removed = (!next || !before || destinationOf(before) !== destinationOf(next)) && deps.store.remove(instanceId);
    await host.persist(instanceId, { ...current, [instanceId]: { ...target, config: config as never } });
    record(next ? "agents.provider-declared" : "agents.provider-removed");
    const internalBefore = before?.internal ? audited(before.baseUrl) : null, internalNow = next?.internal ? audited(next.baseUrl) : null;
    if (internalBefore && internalBefore !== internalNow) record("agents.internal-endpoint-removed", { address: internalBefore });
    if (internalNow && internalNow !== internalBefore) record("agents.internal-endpoint-declared", { address: internalNow });
    if (removed) deps.refusals?.credentialChanged(instanceId);
    else deps.refusals?.declared(instanceId);
    host.changed();
    return json(res, 200, { ...(next ? { declaration: next } : {}), credential: { state: deps.store.state(instanceId, next) }, credentialRemoved: removed });
  } finally {
    host.busy.set(false);
  }
}

/** A person, signed in: an API token configures no destination of a key. */
function actorOf(auth: RequestAuth): string | null {
  return auth.kind === "session" && !auth.session.token && may(auth, "providers.manage") ? auth.session.userId ?? null : null;
}

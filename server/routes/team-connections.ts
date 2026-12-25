import { userError, userErrorFields } from "../user-errors.ts";
// A Team Cloud's connections, the team's or each person's.
//   PUT /api/team/connection-scopes { kind: "app" | "mcp", id, scope: "team" | "person" }   an admin: who connects it
//   GET /api/team/my-connections                                                           the person's own, and what is theirs to connect
//   POST /api/team/my-connections/apps/:slug/connect            → { url }   their own sign-in to the app (a new tab)
//   DELETE /api/team/my-connections/apps/:slug
//   POST /api/team/my-connections/mcp/:name/sign-in             → { auth }  their own sign-in to the server (a new tab)
//   POST /api/team/my-connections/mcp/:name/sign-in/:flow { callbackUrl }  → { auth }  the redirect they pasted back
//   PUT /api/team/my-connections/mcp/:name/key { value, url? }              their own key, never read back
//   DELETE /api/team/my-connections/mcp/:name
// The Admin's Cloud page calls these with a session it opened for the person asking (a User's is a client session).
// Every one acts on the session's own person only, and none answers with a key, a token or a path of an address.
import type { AdminActionRow } from "../admin-activity.ts";
import { canonicalToolkitSlug } from "../composio-project.ts";
import type { AppConfig } from "../config.ts";
import { PERSONAL_APPS, type TeamConnectionsHost } from "../host/team-connections-host.ts";
import { httpsOrigin, McpOAuthError, McpSignInError, mcpCallbackOrigin } from "../mcp-oauth.ts";
import { isRemoteMcpServer, mcpServerNotFound, parseStoredMcpServer } from "../mcp-registry.ts";
import { personKey } from "../person-key.ts";
import { provesSameOrigin, requestOrigin, type RequestAuth, signedInBrowser } from "../request-auth.ts";
import { APP_SLUG, appLabel, MCP_NAME, personKeyHeader } from "../team-connections.ts";
import { sessionMember } from "./team-phone.ts";
import type { IncomingMessage } from "node:http";
import { PASS, type RouteHandler } from "./table.ts";
import type * as Composio from "../composio.ts";

export const CONNECTION_SCOPES_PATH = "/api/team/connection-scopes";
export const MY_CONNECTIONS_PATH = "/api/team/my-connections";

export interface TeamConnectionRouteDeps {
  host: TeamConnectionsHost;
  cfg: () => AppConfig;
  composio: Pick<typeof Composio, "configured" | "connectedServices" | "authorizeService" | "removeService">;
  /** This server's own https address, where a member's MCP sign-in comes back. */
  publicOrigin: string | null;
  /** The team's rules: an app or server they don't allow can't be connected by anyone. */
  policy?: { appRefusal(slug: string): string | undefined; mcpRefusal(name: string, url?: string): string | undefined };
  /** An admin's change, for the team's admin activity. */
  record?(auth: RequestAuth, row: Omit<AdminActionRow, "at" | "actor">): void;
}

const host = (url: string) => { try { return new URL(url).host; } catch { return null; } };

/** The member a request is from: a session's own person, never the loopback or a device. */
export function sessionPerson(auth: RequestAuth): { person: string; email: string } | null {
  if (auth.kind !== "session") return null;
  // A person of identity.db (server mode), else a member of a team's Cloud.
  const { identityPerson, userId, email } = auth.session;
  const member = identityPerson && userId && email ? { email } : sessionMember(auth.session)?.member;
  return member ? { person: personKey(auth.session), email: member.email } : null;
}

export const callbackBrowser = (req: IncomingMessage) => ({
  person: () => { const session = signedInBrowser(req)?.record; return session?.identityPerson ? personKey(session) : null; },
  manages: () => signedInBrowser(req)?.principal?.permissions.has("connectors.manage") === true,
  language: req.headers["accept-language"],
});

export const UNAVAILABLE = (rules: TeamConnectionsHost["rules"]) =>
  ({ status: 409, body: { ...userError(rules?.checking?.() ? "serverError.connections.checking" : "serverError.connections.unavailable"), code: "connections_unavailable" } });

export type OwnAppDeps = Pick<TeamConnectionRouteDeps, "host" | "policy"> & { composio: Pick<typeof Composio, "authorizeService"> };

/** Starts a person's own sign-in to an app that is theirs to connect: `{ url }` for a new tab. */
export async function connectOwnApp(deps: OwnAppDeps, who: { person: string; email: string }, slug: string, alias?: string | null): Promise<{ status: number; body: unknown }> {
  if (deps.host.rules && !deps.host.rules.available()) return UNAVAILABLE(deps.host.rules);
  const refused = deps.policy?.appRefusal(slug);
  if (refused) return { status: 403, body: { error: refused, code: "managed_policy" } };
  if (deps.host.ownAppsNeedKey()) return { status: 409, body: { ...userError("serverError.team.ownAppsNeedKey", { team: deps.host.team?.name ?? "" }), code: "own_apps_need_key" } };
  try {
    const access = await deps.host.people.ensureAppsAccess(who.person, who.email);
    if (!access) return { status: 503, body: { error: "Connected apps aren't available on this Cloud right now. Try again in a minute." } };
    const [asThem, installation] = deps.host.via(access);
    const started = await deps.composio.authorizeService(asThem, slug, alias ?? null, installation);
    deps.host.people.appConnecting(who.person, slug);
    return { status: 200, body: started };
  } catch (error) {
    const status = (error as { status?: number }).status;
    return { status: typeof status === "number" && status >= 400 && status < 500 ? status : 502, body: { error: error instanceof Error ? error.message : "The app's sign-in couldn't start." } };
  }
}

export function createTeamConnectionRoutes(deps: TeamConnectionRouteDeps): RouteHandler {
  const team = deps.host.team;
  const server = (name: string) => {
    const raw = deps.cfg().mcpServers?.[name];
    const parsed = raw === undefined ? null : parseStoredMcpServer(name, raw);
    return parsed?.ok ? parsed.server : null;
  };
  return async ({ req, res, path, method, auth, json, readBody }) => {
    if (path !== CONNECTION_SCOPES_PATH && path !== MY_CONNECTIONS_PATH && !path.startsWith(`${MY_CONNECTIONS_PATH}/`)) return PASS;
    if (!team) return json(res, 404, { error: "Only a team's Cloud has connections for each person." });

    if (path === CONNECTION_SCOPES_PATH) {
      if (method !== "PUT") return json(res, 405, { error: "method not allowed" });
      const body = await readBody(req);
      const kind = body?.kind, raw = typeof body?.id === "string" ? body.id.trim().toLowerCase() : "", scope = body?.scope;
      const id = kind === "app" && raw ? canonicalToolkitSlug(raw) : raw;
      if ((kind !== "app" && kind !== "mcp") || (scope !== "team" && scope !== "person") || !(kind === "app" ? APP_SLUG : MCP_NAME).test(id)) {
        return json(res, 400, { error: "Name an app or an MCP server, and who connects it: the team or each person." });
      }
      if (kind === "mcp") {
        const found = server(id);
        if (!found) return json(res, 404, { error: mcpServerNotFound(id) });
        if (scope === "person" && deps.host.rules) {
          // Taking a server from the company while nobody can hold a connection would leave everyone without it.
          if (!deps.host.rules.available()) { const off = UNAVAILABLE(deps.host.rules); return json(res, off.status, off.body); }
          const refusal = deps.host.personalRefusal(id, found);
          if (refusal) return json(res, 409, { ...userError(refusal) });
        } else if (scope === "person" && !isRemoteMcpServer(found)) return json(res, 409, { error: "Only a server reached by its address can be connected by each person." });
      }
      if (deps.host.rules && kind === "app" && scope === "team" && PERSONAL_APPS.includes(id)) {
        return json(res, 409, { error: `${appLabel(id)} reads a person's mail or calendar, so each person connects their own.` });
      }
      const before = deps.host.scopes.scope(kind, id);
      if (before !== scope || !deps.host.scopes.recorded(kind, id)) deps.host.scopes.set(kind, id, scope);
      if (before !== scope) {
        // Given for each person's own account: asked anew should the server be each person's again.
        if (kind === "mcp" && scope === "team") deps.host.people.dropToolGrants(id);
        deps.record?.(auth, { category: kind === "mcp" ? "mcp" : "config", action: `${kind}.update`, target: { kind, id },
          changed: [scope === "person" ? "each person connects their own" : "connected for the whole team"] });
      }
      return json(res, 200, { scopes: { apps: deps.host.scopes.person("app"), mcp: deps.host.scopes.person("mcp") } });
    }

    // Everything below is the person's own: a session the Admin opened for a member, never the loopback or a device.
    const who = sessionPerson(auth);
    if (!who || auth.kind !== "session") return json(res, 403, { error: `Sign in to ${team.name} to connect your own apps.` });
    const { person, email } = who;
    const rules = deps.host.rules;
    // On a server a sign-in comes back to its public address: without one, the browser would go to the person's own computer.
    const noAddress = Boolean(rules) && httpsOrigin(deps.publicOrigin) === null;

    if (path === MY_CONNECTIONS_PATH) {
      if (method !== "GET") return json(res, 405, { error: "method not allowed" });
      const apps = deps.host.personApps();
      const access = deps.host.people.appsAccess(person);
      const states = access && apps.length ? await deps.composio.connectedServices(...deps.host.via(access)).catch(() => null) : null;
      const again = apps.length > 0 && deps.host.people.appsElsewhere(person);
      return json(res, 200, {
        team: { id: team.id, name: team.name },
        link: deps.host.link(),
        email,
        ...(rules ? { available: rules.available(), ...(!rules.available() && rules.checking?.() ? { checking: true } : {}), bots: rules.bots(person).map((bot) => {
          const owner = rules.botOwner(bot.id);
          return { id: bot.id, name: bot.name, own: owner === person, allowed: deps.host.people.allows(person, bot.id, owner), sharedFolder: bot.sharedFolder };
        }) } : {}),
        ...(deps.host.ownAppsNeedKey() ? { ownApps: "needs-key" as const } : {}),
        apps: apps.map((slug) => {
          const state = states?.[slug];
          return { slug, name: appLabel(slug), connected: state?.connected === true,
            ...(again && state?.connected !== true ? { reconnect: true as const } : {}),
            accounts: (state?.accounts ?? []).map((account) => ({ id: account.id, alias: account.alias?.trim() || null, status: account.status })) };
        }),
        mcp: deps.host.personMcp().flatMap((name) => {
          const stored = server(name);
          if (!stored || !isRemoteMcpServer(stored)) return [];
          const at = deps.host.ownTargets(name, stored.url);
          const signedIn = at.signIn !== null && deps.host.people.oauth(person).authState(name, at.signIn) === "signed-in";
          const key = deps.host.people.key(person, name, at.key) !== null;
          const offers = at.signIn !== null && (stored.oauth || !Object.keys(stored.headers).length) ? "sign-in" : "key";
          return [{ name, host: host(at.signIn ?? at.key), connected: signedIn || key, how: signedIn ? "sign-in" : key ? "key" : null, offers,
            // A server with a second address for keys takes either.
            ...(offers === "sign-in" && at.key !== at.signIn ? { key: true as const } : {}), ...(noAddress ? { signIn: "no-public-address" as const } : {}) }];
        }),
      });
    }

    const grant = /^\/api\/team\/my-connections\/bots\/([^/]+)$/.exec(path);
    if (grant && rules) {
      if (method !== "PUT") return json(res, 405, { error: "method not allowed" });
      let botId: string;
      try { botId = decodeURIComponent(grant[1]!); } catch { return json(res, 404, { error: "not found" }); }
      if (!rules.canChat(person, botId)) return json(res, 404, { error: "not found" });
      const body = await readBody(req, 1024);
      if (typeof body?.allowed !== "boolean") return json(res, 400, { error: "Say whether your connections serve this bot." });
      deps.host.people.setBot(person, botId, rules.botOwner(botId), body.allowed);
      return json(res, 200, { ok: true });
    }

    const app = /^\/api\/team\/my-connections\/apps\/([^/]+)(\/connect)?$/.exec(path);
    if (app) {
      let slug: string;
      try { slug = decodeURIComponent(app[1]!).toLowerCase(); } catch { return json(res, 404, { error: "not found" }); }
      if (!APP_SLUG.test(slug) || !deps.host.personApps().includes(slug)) {
        return json(res, 409, { error: `${appLabel(slug)} is ${team.name}'s, connected once for everyone by an admin.` });
      }
      if (app[2] && method === "POST") {
        const answer = await connectOwnApp(deps, { person, email }, slug);
        return json(res, answer.status, answer.body);
      }
      if (!app[2] && method === "DELETE") {
        const access = deps.host.people.appsAccess(person, "removal");
        if (access) { const [asThem, installation] = deps.host.via(access); await deps.composio.removeService(asThem, slug, installation); }
        return json(res, 200, { ok: true });
      }
      return json(res, 405, { error: "method not allowed" });
    }

    const mcp = /^\/api\/team\/my-connections\/mcp\/([a-z][a-z0-9_-]{0,31})(\/sign-in(?:\/([0-9a-f-]{36}))?|\/key)?$/.exec(path);
    if (mcp) {
      const name = mcp[1]!, flowId = mcp[3], action = flowId ? "/paste" : mcp[2], stored = server(name);
      if (!stored || !deps.host.personMcp().includes(name) || !isRemoteMcpServer(stored)) {
        return json(res, 409, { error: `${name} is ${team.name}'s, connected once for everyone by an admin.` });
      }
      deps.host.people.remember(person, email);
      const at = deps.host.ownTargets(name, stored.url);
      if (action && method !== "DELETE") {
        const refused = deps.policy?.mcpRefusal(name, stored.url);
        if (refused) return json(res, 403, { error: refused, code: "managed_policy" });
      }
      if (action === "/paste" && method === "POST") {
        const body = await readBody(req, 20_480);
        if (typeof body?.callbackUrl !== "string") return json(res, 400, { error: "A complete callbackUrl is required." });
        try {
          res.setHeader("Cache-Control", "no-store");
          return json(res, 200, { auth: await deps.host.people.oauth(person).completeCallback(name, flowId!, body.callbackUrl, auth.session.id) });
        } catch (error) {
          if (error instanceof McpSignInError) return json(res, error.status, { error: error.message });
          if (error instanceof McpOAuthError) return json(res, 400, { error: error.message, code: error.code, ...userErrorFields(error) });
          throw error;
        }
      }
      if (action === "/sign-in" && method === "POST") {
        if (at.signIn === null) return json(res, 400, { error: "This server doesn't offer a sign-in. Add your own key instead.", code: "not-oauth" });
        if (noAddress) return json(res, 409, { ...userError("serverError.connections.noPublicAddress") });
        const origin = mcpCallbackOrigin(provesSameOrigin(req) ? requestOrigin(req) : null, [deps.publicOrigin]);
        try {
          res.setHeader("Cache-Control", "no-store");
          return json(res, 200, { auth: await deps.host.people.oauth(person).start(name, at.signIn, undefined, auth.session.id, { remote: origin !== null, origin, person }) });
        } catch (error) {
          if (error instanceof McpOAuthError && error.code === "not-oauth") return json(res, 400, { error: "This server doesn't offer a sign-in. Add your own key instead.", code: error.code });
          if (error instanceof McpOAuthError) return json(res, 400, { error: error.message, code: error.code, ...userErrorFields(error) });
          if (error instanceof McpSignInError) return json(res, error.status, { error: error.message });
          return json(res, 502, { error: error instanceof Error ? error.message : "Sign-in could not start." });
        }
      }
      if (action === "/key" && method === "PUT") {
        const body = await readBody(req, 4096);
        const value = typeof body?.value === "string" ? body.value.trim() : "";
        if (value.length < 8 || value.length > 512 || !/^[\x21-\x7e]+(?: [\x21-\x7e]+)?$/.test(value)) return json(res, 400, { error: "Paste the key alone." });
        if (body?.url !== undefined && (typeof body.url !== "string" || !body.url)) return json(res, 400, { ...userError("serverError.mcp.addressAsText") });
        const current = server(name);
        if (!current || !isRemoteMcpServer(current) || (body?.url !== undefined && deps.host.ownTargets(name, current.url).key !== body.url)) return json(res, 409, { ...userError("serverError.mcp.addressChanged") });
        const headerKeys = Object.keys(current.headers);
        deps.host.people.putKey(person, email, name, { url: deps.host.ownTargets(name, current.url).key, ...personKeyHeader(headerKeys, value) });
        return json(res, 200, { ok: true });
      }
      if (!action && method === "DELETE") {
        await deps.host.people.oauth(person).signOut(name, at.signIn ?? stored.url);
        deps.host.people.deleteKey(person, name);
        deps.host.people.dropToolGrants(name, person);
        return json(res, 200, { ok: true });
      }
      return json(res, 405, { error: "method not allowed" });
    }
    return json(res, 404, { error: "not found" });
  };
}

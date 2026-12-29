// Server mode's identity, as server/index.ts wires it: the database, the services, what runs before the request gate and
// behind it, and the sessions the rest of the server asks about. The only identity there is.
import type { RequestAuth } from "../request-auth.ts";
import type { AuditEvent } from "../../shared/identity/types.ts";
import type { IncomingMessage, ServerResponse } from "node:http";
import { hostname } from "node:os";

import type { Permission } from "../../shared/identity/permissions.ts";
import type { SensitiveAction } from "../../shared/identity/sensitive-actions.ts";
import type { SessionEndReason } from "../../shared/session-end.ts";
import { loadConfig } from "../config.ts";
import { json } from "../harness/http.ts";
import { isProxied, parseCookies, useIdentityGate } from "../request-auth.ts";
import { enterRequest } from "../request-context.ts";
import { createAdminIdentityRoutes } from "../routes/identity-admin.ts";
import { createMyIdentityRoutes } from "../routes/identity-me.ts";
import { createPublicIdentityRoutes } from "../routes/identity-public.ts";
import type { RouteHandler } from "../routes/pass.ts";
import type { SessionDirectory } from "./session-record.ts";
import { createAccount } from "./account.ts";
import { createAdministration } from "./administration.ts";
import { createArrivals, type Arrivals } from "./arrivals.ts";
import type { Client, IdentityContext } from "./attempts.ts";
import { agentLinkStore } from "./agent-links.ts";
import { createBotOperators } from "./bot-operators.ts";
import { createUnitWork } from "./unit-work.ts";
import { createResourceGrants } from "./resource-grants.ts";
import { createManages } from "./manages.ts";
import { createOrg } from "./org.ts";
import { createChanges } from "../studio/changes.ts";
import { createLayout } from "../studio/layout.ts";
import { openIdentityDb } from "./db.ts";
import { createEmailChange } from "./email-change.ts";
import { applyIdentityHeaders, foreignChange } from "./http-guard.ts";
import { createMailQueue } from "./mail.ts";
import { createOnboarding } from "./onboarding.ts";
import { authorityOf, holds } from "./delegation.ts";
import { createPeopleDirectory } from "./people-directory.ts";
import { createMessengerPeople, type MessengerPeopleDeps } from "./messenger-people.ts";
import { createMessengerGroups } from "./messenger-groups.ts";
import { createMessengerTriggers } from "./messenger-triggers.ts";
import { createMessengers } from "./messengers.ts";
import { getPerson } from "./people.ts";
import { publicIdentityPost } from "./route-permissions.ts";
import { createReauth, requireSensitive } from "./reauth.ts";
import { createRecovery } from "./recovery.ts";
import { createScriptTokens } from "./script-tokens.ts";
import { refused } from "./replies.ts";
import { IDENTITY_DEVICE_COOKIE, IDENTITY_SESSION_COOKIE } from "./server-mode.ts";
import { createIdentityGate, isSessionLive } from "./sessions.ts";
import { createSignIn } from "./sign-in.ts";
import { createMailer } from "./smtp-config.ts";
import { clientAddress } from "./throttle.ts";
import { adminUnlock, createUnlock } from "./unlock.ts";

/** How often the streams of sessions ended elsewhere (another process, an expiry) are looked for. */
const SWEEP_MS = 1_000;

function createServices(context: IdentityContext, env: NodeJS.ProcessEnv, arrivals: Arrivals) {
  const { db } = context;
  return {
    signIn: createSignIn(context),
    onboarding: createOnboarding(context, env, arrivals),
    recovery: createRecovery(context),
    unlock: { ...createUnlock(context), byAdmin: (adminId: string, personId: string, client: Client) => adminUnlock(db, adminId, personId, client) },
    emailChange: createEmailChange(context),
    account: createAccount(context),
    reauth: createReauth(context),
    scriptTokens: createScriptTokens(context),
    administration: createAdministration(context, env),
    sensitive: (sessionId: string, action: SensitiveAction) => requireSensitive(db, sessionId, action),
    person: (id: string) => getPerson(db, id),
    /** The one question the routes ask: does this person hold the permission now? */
    may: (personId: string, permission: Permission): boolean => holds(authorityOf(db, personId), permission),
  };
}
export type IdentityServices = ReturnType<typeof createServices>;

export interface ServerIdentityOptions {
  dataDir: string;
  env: NodeJS.ProcessEnv;
  environmentId: string;
  /** Tells connected apps to read identity state again; no personal data goes with it. */
  notify: (reason: string) => void;
  /** An audit event as this reader may see it: who sees a bot's setup is not the identity's to know. */
  auditShown?: (auth: RequestAuth) => (event: AuditEvent) => AuditEvent;
}

export type ServerIdentity = ReturnType<typeof createServerIdentity>;

export function createServerIdentity(options: ServerIdentityOptions) {
  const { dataDir, env, environmentId, notify } = options;
  const publicUrl = env.DMZ_PUBLIC_URL!.trim();
  const db = openIdentityDb(dataDir);
  const serverName = () => loadConfig().computerName?.trim() || env.DMZ_SERVER_NAME?.trim() || hostname();
  const context: IdentityContext = { db, publicUrl, serverName, language: () => loadConfig().language, mail: createMailQueue({ mailer: createMailer(env) }) };
  const org = createOrg(db), messengers = createMessengers(db, org.read), messengerGroups = createMessengerGroups(db, messengers), arrivals = createArrivals(db, { org, messengers });
  const services = createServices(context, env, arrivals);

  // Sessions whose streams or checks are worth watching, and who wants to hear that one ended.
  const watched = new Set<string>();
  const ended = new Set<(sessionId: string, reason: SessionEndReason) => void>();
  const gate = createIdentityGate(db);
  const live = (id: string) => isSessionLive(db, id) || Boolean(db.prepare(
    `SELECT 1 FROM script_tokens t JOIN people p ON p.id = t.person_id
    WHERE t.id = ? AND t.revoked_at IS NULL AND t.expires_at > ? AND p.state = 'active'`).get(id, Date.now()) ?? db.prepare(
    `SELECT 1 FROM operator_credentials o JOIN people p ON p.id = o.person_id
    WHERE o.id = ? AND o.ended_at IS NULL AND o.expires_at > ? AND p.state = 'active'`).get(id, Date.now()));
  const watch = <T>(id: string | undefined, value: T): T => {
    if (id) watched.add(id);
    return value;
  };
  const sweep = () => {
    for (const id of watched) {
      if (live(id)) continue;
      watched.delete(id);
      const reason = (db.prepare("SELECT end_reason AS reason FROM sessions WHERE id = ?").get(id)?.reason ?? "session_revoked") as SessionEndReason;
      for (const listener of ended) listener(id, reason);
    }
  };
  const timer = setInterval(sweep, SWEEP_MS);
  timer.unref();
  useIdentityGate({
    ...gate,
    session(token) {
      const found = gate.session(token);
      return watch(found?.record.id, found);
    },
    scriptToken(token) {
      const found = gate.scriptToken(token);
      return watch(found?.id, found);
    },
    operatorCredential(token) {
      const found = gate.operatorCredential(token);
      return watch(found?.id, found);
    },
    ticket(ticket) {
      const found = gate.ticket!(ticket);
      return watch(found?.id, found);
    },
  });

  const changed = (reason: string) => {
    sweep();
    notify(reason);
  };
  const clientOf = (req: IncomingMessage): Client => ({
    origin: clientAddress(req, { proxySocket: Boolean(env.DMZ_TUNNEL_SOCKET) }),
    userAgent: req.headers["user-agent"],
    deviceToken: parseCookies(req.headers.cookie).get(IDENTITY_DEVICE_COOKIE),
  });
  let cameIn: (personId: string) => void = () => {};
  const publicRoutes = createPublicIdentityRoutes(services, changed, (personId) => cameIn(personId));
  const routes: RouteHandler[] = [
    createMyIdentityRoutes(services, (ctx) => clientOf(ctx.req), changed, environmentId),
    createAdminIdentityRoutes(services, (ctx) => clientOf(ctx.req), changed, options.auditShown),
  ];

  return {
    routes,
    /** The name its sign-in page shows. */
    serverName,

    /** Who has an account here, for the other contexts. */
    people: createPeopleDirectory(db),
    /** The groups and who manages them (ADR 0014). */
    org,
    manages: createManages(db, org.read),
    /** Whom each group's blocked work goes to (ADR 0036). */
    unitWork: createUnitWork(db, org),
    /** The links between agents (ADR 0023). */
    agentLinks: agentLinkStore(db),
    /** Which bots may use each resource of the company (ADR 0025). One instance: its subscribers hear only of its writes. */
    resourceGrants: createResourceGrants(db),
    /** The channels of the messengers, and which bots serve each (ADR 0035). */
    messengers,
    /** The groups they were let into, and how they take part in each (2026-12-27-96). */
    messengerGroups,
    /** What wakes a bot from a channel with nobody calling it (2026-12-27-99). */
    messengerTriggers: createMessengerTriggers(db, messengers, messengerGroups),
    /** What was asked for each person as they were invited (2026-12-27-90). */
    arrivals,
    /** Who hears that an invited person came in, once they were answered (host/arrival-host.ts). */
    onArrived(listener: (personId: string) => void): void { cameIn = listener; },
    /** Whose each messenger account is. It needs what only the channels have: their seal, and what each service calls people. */
    messengerPeople: (deps: MessengerPeopleDeps) => createMessengerPeople(context, deps, (personId) => arrivals.of(personId)?.channels.map(({ id }) => id) ?? []),
    sensitive: services.sensitive,
    /** Where the Studio's nodes were arranged, and the changes made to the structure (2026-12-27-85). */
    studio: { layout: createLayout(db), changes: createChanges(db) },
    /** Who may look and act across a bot's work lines (ADR 0034). */
    botOperators: createBotOperators(db),

    /** A person's own name, as their own screen changes it (account.rename, audited as person.renamed), asked through a bot
     * by that person in their own private conversation (2026-12-18-07). */
    rename(personId: string, name: string): void {
      services.account.rename(personId, name, { origin: "unknown" });
      changed("people");
    },

    /** Told with the people of a profile whenever its permissions or code rule change. */
    onPermissionsChanged: services.administration.onPermissionsChanged,
    onPersonChanged: services.administration.onPersonChanged,
    recordAudit: services.administration.recordAudit,

    /** The session directory starts as an empty shell (createSessionShell); here identity.db answers the server's questions about sessions. */
    takeOverSessions(registry: SessionDirectory): void {
      registry.isLive = (id) => {
        const found = live(id);
        return watch(found ? id : undefined, found);
      };
      registry.issueStreamTicket = (id) => gate.issueTicket(id);
      registry.onSessionRevoked = (listener) => {
        ended.add(listener);
        return () => ended.delete(listener);
      };
    },

    /** The headers, the check on where a change comes from, and the routes that need no session. True when answered. */
    async beforeGate(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
      const path = url.pathname;
      const method = req.method ?? "GET";
      enterRequest(method, path);
      applyIdentityHeaders(res, path);
      if (foreignChange(req, path, publicUrl)) {
        req.resume();
        return refused(res, { status: "origin" });
      }
      const post = method === "POST" ? publicIdentityPost(path) : null;
      if (post) {
        await publicRoutes(req, res, post, clientOf(req));
        return true;
      }
      // Through the proxy, a stranger learns that the server is up and what it speaks, not what it runs. This
      // machine's own tools still read the app, and the pid by which `dmzbot serve` knows its own server; never the version.
      // A signed-in person goes on through the gate: the screen needs to know what the server can do (routes/status.ts).
      if (method === "GET" && path === "/api/health") {
        const cookie = parseCookies(req.headers.cookie).get(IDENTITY_SESSION_COOKIE);
        const signedIn = cookie ? gate.session(cookie) : null;
        // A password change due leaves the gate closed to this route, so it answers as to a stranger.
        if (signedIn && !signedIn.mustChangePassword) return false;
        json(res, 200, isProxied(req) ? { ok: true } : { app: "dmzbot", pid: process.pid });
        return true;
      }
      if (method === "GET" && isProxied(req)) {
        if (path === "/.well-known/dmzbot/environment") {
          json(res, 200, { environmentId, label: serverName(), capabilities: { identity: true } });
          return true;
        }
      }
      return false;
    },

    close(): void {
      clearInterval(timer);
      useIdentityGate(undefined);
      db.close();
    },
  };
}

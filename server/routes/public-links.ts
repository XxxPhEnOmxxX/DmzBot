// The people's side of the public links (ADR 0026): the page's person asks, confirms and changes their link; whoever
// manages the server turns links on, sets their validity, sees them all and takes one down. Every write takes a person's
// own browser session: a script token, the operator's credential and a turn never confirm anything. A bot asks through its
// own tool (which a person then confirms), and an automation through its mandate; neither comes through here.
//
// Security: a link's address is answered only to its person and to who manages the server. It is never broadcast, logged
// or written to the audit.
import { z } from "zod";
import type { PublicLinksAdmin, PublicLinkValidity } from "../../shared/published-page.ts";
import type { AuditEntry } from "../identity/audit.ts";
import { DEFAULT_VALIDITY, usableValidity, type PublicLinkEvent, type PublicLinkRefusal, type PublicLinkRules, type PublicLinks } from "../pages/public-links.ts";
import type { PublishedPageRecord } from "../pages/store.ts";
import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { userError, type UserErrorKey } from "../user-errors.ts";
import { PASS, type RouteHandler } from "./table.ts";

/** What the organization keeps about public links, in config.json: only this module's route writes it. */
export interface PublicLinksSettings {
  enabled: boolean;
  days?: number[];
  defaultDays?: number | null;
  maxDays?: number | null;
}

export interface PublicLinkHostDeps {
  settings(): PublicLinksSettings | undefined;
  save(settings: PublicLinksSettings): void;
  people: {
    /** null for anyone unknown, not active or without a profile. */
    permissionsOf(key: string): ReadonlySet<string> | null;
    byKey(key: string): { id: string; name: string } | null;
  };
  record(entry: AuditEntry): void;
  botName(botId: string): string | undefined;
}

export interface PublicLinkPages {
  publicLinks: PublicLinks;
  store: { get(pageId: string): PublishedPageRecord | null };
}

const PERSON_ROUTE = /^\/api\/public-links\/([a-z0-9]{20,63})(?:\/(confirm|expiry|rotate|preview))?$/;
const ADMIN = "/api/server/public-links", SETTINGS = "/api/server/public-links/settings";
const TAKE_DOWN = /^\/api\/server\/public-links\/([a-z0-9]{20,63})$/;

const days = z.number().int().nullable();
const requestBody = z.object({ days: days.optional(), live: z.boolean().optional() }).strict();
const confirmBody = z.object({ requestId: z.string().max(40) }).strict();
const expiryBody = z.object({ days }).strict();
const settingsBody = z.object({ enabled: z.boolean().optional(), days: z.array(z.number()).optional(), defaultDays: days.optional(), maxDays: days.optional() }).strict();

const REFUSALS: Record<PublicLinkRefusal, readonly [number, UserErrorKey]> = {
  off: [409, "serverError.publicLink.off"],
  "not-found": [404, "serverError.publicLink.notFound"],
  "not-allowed": [403, "serverError.publicLink.notAllowed"],
  days: [400, "serverError.publicLink.days"],
  limit: [413, "serverError.publicLink.limit"],
  "nothing-pending": [409, "serverError.publicLink.nothingPending"],
};

/** A person at their own browser, or null. */
export const browserPerson = (auth: RequestAuth) =>
  auth.kind === "session" && auth.principal?.credential === "browser" ? { key: personKey(auth.session), id: auth.principal.personId } : null;

export function createPublicLinkHost(deps: PublicLinkHostDeps) {
  const validity = (): PublicLinkValidity => {
    const held = deps.settings();
    const rules = {
      days: held?.days ?? DEFAULT_VALIDITY.days,
      defaultDays: held?.defaultDays === undefined ? DEFAULT_VALIDITY.defaultDays : held.defaultDays,
      maxDays: held?.maxDays ?? null,
    };
    // A file edited by hand into something that can't be honoured falls back to the product's rules.
    return usableValidity(rules) ? rules : DEFAULT_VALIDITY;
  };
  const personId = (key: string) => (key && deps.people.byKey(key)?.id) || "system";
  const record = (event: PublicLinkEvent) => deps.record({
    actor: event.action === "expired" ? "system" : personId(event.person),
    event: `publiclink.${event.action}`,
    details: { bot: deps.botName(event.botId) ?? "", botId: event.botId, page: event.title },
  });
  const rules: PublicLinkRules = {
    enabled: () => deps.settings()?.enabled === true,
    mayPublish: (person) => deps.people.permissionsOf(person)?.has("publish.create") === true,
    validity,
    events: record,
  };

  const admin = (links: PublicLinks): PublicLinksAdmin => ({
    enabled: deps.settings()?.enabled === true,
    validity: validity(),
    links: links.list().filter((link) => link.path).map(({ pending: _pending, person: _person, approvedBy, ...link }) => ({
      ...link, approvedBy, botName: deps.botName(link.botId) ?? "", approvedByName: (approvedBy && deps.people.byKey(approvedBy)?.name) || "",
    })),
  });

  return {
    rules,
    /** The switch alone, as this person's (page_links); the screen sets it with the validity rules. */
    switchLinks(on: boolean, personId: string): void {
      const held = deps.settings();
      if (on === (held?.enabled === true)) return;
      deps.save({ ...held, enabled: on });
      deps.record({ actor: personId, event: on ? "publiclink.switched-on" : "publiclink.switched-off" });
    },
    routes(pages: PublicLinkPages): RouteHandler {
      const links = pages.publicLinks;
      return async ({ req, res, path, method, auth, json, readBody }) => {
        const refuse = (reason: PublicLinkRefusal) => void json(res, REFUSALS[reason][0], userError(REFUSALS[reason][1]));
        const browserOnly = () => void json(res, 403, userError("serverError.publicLink.browserOnly"));
        const answer = (result: { ok: true } | { ok: false; reason: PublicLinkRefusal }) => (result.ok ? void json(res, 200, result) : refuse(result.reason));
        const body = async <T>(schema: z.ZodType<T>) => schema.safeParse(await readBody(req, 4_096) ?? {});

        if (path === ADMIN && method === "GET") return void json(res, 200, admin(links));
        if (path === SETTINGS && method === "PUT") {
          const who = browserPerson(auth);
          if (!who) return browserOnly();
          const parsed = await body(settingsBody);
          const held = deps.settings();
          const next: PublicLinksSettings | null = parsed.success ? { enabled: held?.enabled === true, ...held, ...parsed.data } : null;
          const rulesNow = validity();
          const nextRules = next && {
            days: next.days ?? rulesNow.days,
            defaultDays: next.defaultDays === undefined ? rulesNow.defaultDays : next.defaultDays,
            maxDays: next.maxDays === undefined ? rulesNow.maxDays : next.maxDays,
          };
          if (!next || !nextRules || !usableValidity(nextRules)) return void json(res, 400, userError("serverError.publicLink.settings"));
          deps.save({ enabled: next.enabled, ...nextRules });
          if (next.enabled !== (held?.enabled === true)) deps.record({ actor: who.id, event: next.enabled ? "publiclink.switched-on" : "publiclink.switched-off" });
          if (JSON.stringify(nextRules) !== JSON.stringify(rulesNow)) {
            deps.record({ actor: who.id, event: "publiclink.validity-changed",
              details: { days: nextRules.days.join(","), defaultDays: nextRules.defaultDays, maxDays: nextRules.maxDays } });
          }
          return void json(res, 200, admin(links));
        }
        const taken = method === "DELETE" ? TAKE_DOWN.exec(path) : null;
        if (taken) {
          const who = browserPerson(auth);
          if (!who) return browserOnly();
          if (!links.status(taken[1]!)) return refuse("not-found");
          links.revoke(taken[1]!, who.key);
          return void json(res, 200, { ok: true });
        }

        const match = PERSON_ROUTE.exec(path);
        if (!match) return PASS;
        const [, pageId, verb] = match as unknown as [string, string, string | undefined];
        const page = pages.store.get(pageId);
        // Security: everyone but the page's own person reads this as a page that does not exist.
        if (auth.kind !== "session" || page?.visibility !== "owner" || page.person !== personKey(auth.session)) return refuse("not-found");
        if (method === "GET" && !verb) return void json(res, 200, { enabled: rules.enabled!(), validity: validity(), link: links.status(pageId) });
        const who = browserPerson(auth);
        if (!who) return browserOnly();
        if (method === "DELETE" && !verb) {
          links.revoke(pageId, who.key);
          return void json(res, 200, { ok: true });
        }
        if (method === "POST" && !verb) {
          const parsed = await body(requestBody);
          return parsed.success ? answer(links.request(pageId, who.key, parsed.data)) : refuse("days");
        }
        if (method === "POST" && verb === "preview") return answer(links.preview(pageId, who.key));
        if (method === "POST" && verb === "confirm") {
          const parsed = await body(confirmBody);
          return parsed.success ? answer(links.approve(pageId, who.key, parsed.data.requestId)) : refuse("nothing-pending");
        }
        if (method === "PUT" && verb === "expiry") {
          const parsed = await body(expiryBody);
          return parsed.success ? answer(links.setExpiry(pageId, who.key, parsed.data.days)) : refuse("days");
        }
        if (method === "POST" && verb === "rotate") return answer(links.rotate(pageId, who.key));
        return PASS;
      };
    },
  };
}

// The internal calls behind publish_page and unpublish_page, the person's Unpublish on a page's chat card, and the
// preview's Publish of a page a bot showed in the chat.
//
// The internal handler runs inside index.ts's /api/internal/ block, after the capability bearer is checked: the bot and
// its conversation come from the capability, never the body, and only the bot's own folders are read.
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type { PublishedPageCard } from "../../shared/published-page.ts";
import type { PublishablePage } from "../chat-apps.ts";
import type { json as sendJson } from "../harness/http.ts";
import type { PageBundle } from "../pages/bundle.ts";
import type { OwnerPageViewer } from "../pages/owner-links.ts";
import type { PublicLinkRefusal, PublicLinks } from "../pages/public-links.ts";
import { type PageMandate, watchlessPublish } from "../pages/mandate-publish.ts";
import { type PagePublisher, withPublicLink } from "../pages/publisher.ts";
import { personKey } from "../person-key.ts";
import { may } from "../request-auth.ts";
import { refusalBody, userError } from "../user-errors.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface PagesInternalContext {
  method: string;
  path: string;
  res: ServerResponse;
  json: typeof sendJson;
  botId: string;
  threadId: string;
  /** Who asked for this turn (ADR 0012), from the capability; absent when nobody did. */
  actor?: string;
  /** True while nobody is there to answer this turn (ADR 0021): a routine, an event, a link from another agent. */
  unattended: () => boolean;
  generation: string;
  /** index.ts's readInternalBody: re-checks the capability after the read. */
  readBody: () => Promise<unknown>;
  /** Throws once the turn that owns the capability has ended (Stop, or the turn settled). */
  requireActive: () => void;
  /** Aborts once the turn that owns the capability ends or the tool call's request is gone. */
  signal: AbortSignal;
  /** The bot's own folders for this turn. */
  folders: () => Promise<{ roots: readonly string[] }>;
  /** Puts a card in the conversation the tool was called from; null when that conversation is gone. A live card comes
   * with the files published, so it can show the page itself. */
  post: (text: string, card: PublishedPageCard, bundle?: PageBundle) => string | null;
}

const PUBLISH = "/api/internal/pages/publish", UNPUBLISH = "/api/internal/pages/unpublish";
const UNPUBLISH_ROUTE = /^\/api\/published-pages\/([a-z0-9]{20,63})\/unpublish$/;
const OWNER_PAGE_ROUTE = /^\/api\/published-pages\/([a-z0-9]{20,63})(\/.*)?$/;
const APP_PUBLISH_ROUTE = /^\/api\/threads\/([\w-]+)\/messages\/([\w-]+)\/app\/publish$/;
const visibility = z.enum(["public", "owner"]).optional();
/** The screen asks for a link through its own route (routes/public-links.ts), never by publishing with "public". */
const NO_PUBLIC_LINK = "A public link is asked for on the page's own controls. Pages are published for you alone.";
const NO_ONE_TO_CONFIRM = "A public link takes a person's confirmation, and nobody is in this turn to give it, so nothing was published. To publish for the person only, call again without visibility.";
const LINK_REFUSALS: Record<PublicLinkRefusal, string> = {
  off: "public links are switched off on this server; whoever manages the server can turn them on.",
  "not-allowed": "the person doesn't have the permission to publish pages.",
  days: "that number of days is not offered here; leave days out to use the server's default.",
  limit: "the page is over the size a public link holds.",
  "not-found": "the page could not be found as this person's.",
  "nothing-pending": "the request could not be saved.",
};
const NOBODY_ASKED = "Nobody is behind this turn, so there is no one to publish a page for.";
const appPublishBody = z.object({ rev: z.number().int().min(0).max(1_000_000).optional(), visibility }).strict();
const pageId = z.string().max(63).optional();
const publishBody = z.object({ path: z.string().max(4096), title: z.string().max(1000), page_id: pageId, live: z.boolean().optional(), visibility, days: z.number().int().optional() });
const unpublishBody = z.object({ page_id: pageId, path: z.string().max(4096).optional() });

export function createPagesInternalRoutes(publisher: PagePublisher, links?: PublicLinks, mandate?: PageMandate, page: (pageId: string) => { botId: string; source: string } | null = () => null) {
  return async (ctx: PagesInternalContext): Promise<typeof PASS | void> => {
    if (ctx.method !== "POST" || (ctx.path !== PUBLISH && ctx.path !== UNPUBLISH)) return PASS;
    const raw = await ctx.readBody();
    const person = ctx.actor;
    if (!person) return void ctx.json(ctx.res, 403, { error: NOBODY_ASKED });
    const { roots } = await ctx.folders();
    ctx.requireActive();
    const call = { assertActive: ctx.requireActive, signal: ctx.signal };
    let outcome, note = "";
    if (ctx.path === PUBLISH) {
      const body = publishBody.safeParse(raw ?? {});
      if (!body.success) return void ctx.json(ctx.res, 400, { error: "publish_page takes path, title and optionally page_id (text), live (true or false), visibility (owner or public) and days (whole number, with public)." });
      const asksLink = body.data.visibility === "public";
      // Security: with nobody there, only the automation's mandate makes a page public; without it, nothing changes at all.
      const alone = ctx.unattended();
      const watchless = alone && links && mandate ? await watchlessPublish({ mandate, links, page }, {
        turn: { botId: ctx.botId, threadId: ctx.threadId, generation: ctx.generation }, person, path: body.data.path, roots, title: body.data.title,
        asksPublic: asksLink, ...(body.data.days !== undefined ? { days: body.data.days } : {}), ...(body.data.page_id ? { pageId: body.data.page_id } : {}),
      }) : undefined;
      if (watchless?.refused) return void ctx.json(ctx.res, 403, { error: watchless.refused });
      if (asksLink && (!links || (alone && !watchless))) return void ctx.json(ctx.res, 403, { error: NO_ONE_TO_CONFIRM });
      ctx.requireActive();
      const askLink = asksLink && !alone ? (pageId: string) => {
        const asked = links!.request(pageId, person, body.data.days !== undefined ? { days: body.data.days } : {});
        note = asked.ok
          ? "A public link is waiting for the person to confirm it on the card in the chat, which shows the files and how long it stays. Nothing is public until they do, and only they can copy its address."
          : `No public link was asked for: ${LINK_REFUSALS[asked.reason]}`;
        return asked.ok ? asked.requestId : undefined;
      } : undefined;
      outcome = await publisher.publish({ botId: ctx.botId, threadId: ctx.threadId, path: body.data.path, title: body.data.title,
        ...(body.data.page_id ? { pageId: body.data.page_id } : {}), ...(body.data.live !== undefined ? { live: body.data.live } : {}),
        person, ...(askLink ? { askLink } : {}), renewPublic: !alone,
        roots, post: ctx.post, call });
      if (outcome.status === 200 && watchless && outcome.card?.pageId) note = watchless.after(outcome.card.pageId);
    } else {
      const body = unpublishBody.safeParse(raw ?? {});
      if (!body.success) return void ctx.json(ctx.res, 400, { error: "unpublish_page takes page_id, or the path the page was published from." });
      outcome = await publisher.unpublish({ ...(body.data.page_id ? { pageId: body.data.page_id } : {}),
        ...(body.data.path ? { path: body.data.path } : {}), botId: ctx.botId, roots, scope: { botId: ctx.botId, person }, call });
    }
    // Asked after the mandate's part above, which may have just made the link.
    const open = outcome.status === 200 && outcome.card?.pageId && links?.status(outcome.card.pageId)?.path;
    const text = open ? withPublicLink(outcome.text) : outcome.text;
    ctx.json(ctx.res, outcome.status, outcome.status === 200 ? { ok: true, text: note ? `${text}\n${note}` : text } : { error: text });
  };
}

export interface AppPages {
  /** The direct conversation's bot; null for a room or a conversation that is gone. */
  botOf(threadId: string): { id: string } | null;
  page(threadId: string, messageId: string, rev?: number): PublishablePage;
  /** The link the page's card already shows, so publishing again updates it. */
  published(threadId: string, messageId: string): string | null;
  /** The card gains the link: its message id, or null when the page is gone. */
  show(threadId: string, messageId: string, card: PublishedPageCard): string | null;
}

/** A chat page keeps one link however often it is published again: a folder page shares its folder's with publish_page. */
export const appPageSource = (threadId: string, messageId: string) => `app:${threadId}/${messageId}`;

export interface OwnerPages {
  /** Answers one file of the page at its stable link for this viewer (pages/owner-links.ts). */
  servePage(req: IncomingMessage, res: ServerResponse, method: string, pageId: string, rest: string | undefined, search: string, viewer: OwnerPageViewer): void;
  /** The stable link with a one-time code that opens it once in a browser (pages/owner-links.ts). */
  openUrl(pageId: string, viewer: OwnerPageViewer): string;
  /** True for a page this server keeps for the owner alone (`owner-pages.json`); never for a public page. */
  ownerOnly(pageId: string): boolean;
  /** Who published it, and the only one it answers to. */
  publishedBy(pageId: string): string | undefined;
  /** True while the session that opened the page is still signed in; absent trusts the token's own lifetime. */
  sessionLive?(sessionId: string): boolean;
}

/** GET /api/published-pages/<pageId>/: an owner-only page's stable link, for a viewer the owner's own sign-in vouches for
 * (a browser holding the page's cookie is answered ahead of the gate). POST /api/published-pages/<pageId>/open: a one-time
 * link that opens it in a browser. POST /api/published-pages/<pageId>/unpublish: the card's Unpublish. POST
 * .../messages/<id>/app/publish: a page card's Share. All admin-scope routes, so only the owner's own app. */
export function createPublishedPageRoutes(publisher: PagePublisher, apps?: AppPages, ownerPages?: OwnerPages): RouteHandler {
  return async ({ req, res, url, path, method, auth, json, readBody }) => {
    const match = UNPUBLISH_ROUTE.exec(path);
    if (match && method === "POST") {
      if (auth.kind !== "session") return void json(res, 404, { error: "Not found." });
      const outcome = await publisher.unpublish({ pageId: match[1], scope: { person: personKey(auth.session) } });
      return void json(res, outcome.status, outcome.status === 200 ? { ok: true, card: outcome.card } : { error: outcome.text });
    }
    const page = ownerPages ? OWNER_PAGE_ROUTE.exec(path) : null;
    const open = page && method === "POST" && page[2] === "/open";
    if (ownerPages && page && (open || method === "GET" || method === "HEAD") && ownerPages.ownerOnly(page[1]!)) {
      // Security: everyone but the person who published it reads this as a page that does not exist.
      if (auth.kind !== "session" || !may(auth, "publish.create") || ownerPages.publishedBy(page[1]!) !== personKey(auth.session)) return void json(res, 404, { error: "Not found." });
      // A grant lasts only while the session that asked for it is signed in.
      const viewer: OwnerPageViewer = { key: `session:${auth.session.id}`, allowed: () => ownerPages.sessionLive?.(auth.session.id) ?? true };
      if (open) return void json(res, 200, { url: ownerPages.openUrl(page[1]!, viewer) });
      return ownerPages.servePage(req, res, method, page[1]!, page[2], url.search, viewer);
    }
    const appPage = apps ? APP_PUBLISH_ROUTE.exec(path) : null;
    if (!apps || !appPage || method !== "POST") return PASS;
    const [, threadId, messageId] = appPage as unknown as [string, string, string];
    const bot = apps.botOf(threadId);
    if (!bot) return void json(res, 404, userError("serverError.page.roomOrClosed"));
    const body = appPublishBody.safeParse(await readBody(req, 4_096) ?? {});
    if (!body.success) return void json(res, 400, { error: "Publish takes an optional rev, the version to publish, and visibility (owner)." });
    if (body.data.visibility === "public") return void json(res, 400, { error: NO_PUBLIC_LINK });
    if (auth.kind !== "session") return void json(res, 404, { error: "Not found." });
    const built = apps.page(threadId, messageId, body.data.rev);
    if (!built.ok) return void json(res, built.status, refusalBody(built));
    const pageId = apps.published(threadId, messageId);
    const outcome = await publisher.publishFiles({
      botId: bot.id, threadId, source: built.folder ?? appPageSource(threadId, messageId), title: built.title, files: built.files,
      ...(pageId ? { pageId } : {}), person: personKey(auth.session), renewPublic: true,
      post: (_text, card) => (card.state === "live" ? apps.show(threadId, messageId, card) : null),
    });
    json(res, outcome.status, outcome.status === 200 ? { ok: true, card: outcome.card } : { error: outcome.text });
  };
}

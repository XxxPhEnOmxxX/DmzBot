import { randomBytes } from "node:crypto";
import { PAGE_ID, type PublishedPageCard } from "../../shared/published-page.ts";
import { redactSecretsInText } from "../../shared/redact.ts";
import { PageBundleError, pageSignature, pageSource, readPageBundle, skippedNote, stillReadable, type PageBundle } from "./bundle.ts";
import { liveFiles } from "./live.ts";
import type { PublishedPageFiles } from "./owner-files.ts";
import type { PublicLinks } from "./public-links.ts";
import type { PagesStore } from "./store.ts";

/** What a publish or unpublish comes to: the sentence for the bot (or the person's card), and whether it failed. */
export interface PageOutcome { status: number; text: string; card?: PublishedPageCard }

/** Who is asking about a page already published: a page answers only to its own person, and to its own bot when a bot asks. */
export interface PageScope { person?: string; botId?: string }

/** A bot's tool call: nothing changes once its turn has ended or its request is gone. */
export interface PagesCall {
  assertActive?: () => void;
  signal?: AbortSignal;
}

export interface PublishInput {
  /** Whom the page is published for (ADR 0012's actor, or the signed-in person). */
  person?: string;
  botId: string;
  threadId: string;
  path: string;
  title: string;
  /** An existing page to update; without it, a page this bot already published from the same file or folder is updated. */
  pageId?: string;
  /** The bot's own folders: nothing outside them is read. */
  roots: readonly string[];
  /** Puts a card in the conversation the tool was called from; its message id, or null when the conversation is gone. A live
   * card comes with the files published, so it can show the page itself. */
  post: (text: string, card: PublishedPageCard, bundle?: PageBundle) => string | null;
  call?: PagesCall;
  /** Publish it again by itself whenever its folder changes; kept as it was for a page published before when omitted. */
  live?: boolean;
  /** Asks for the page's public link once it is saved; the request's id, or undefined when it was refused. */
  askLink?: (pageId: string) => string | undefined;
  /** Whether this publish renews a public link that updates: only one a person is behind (their turn, or the screen).
   * Left out, it does not, so a routine and the live folder's own republish change the page and not the public copy. */
  renewPublic?: boolean;
}

const reaches = (record: { botId: string; person?: string }, scope: PageScope) =>
  record.person === scope.person && (scope.botId === undefined || record.botId === scope.botId);
const NOT_THEIRS: PageOutcome = { status: 404, text: "There is no page of yours with that id." };

const TITLE_MAX = 200;
const TITLE_REQUIRED: PageOutcome = { status: 400, text: "title is required: a short name for the page." };
const pageTitle = (raw: string) => redactSecretsInText(raw.trim()).slice(0, TITLE_MAX);

/** The message text every client shows, the card's own words for one that doesn't draw it. */
export function cardText(card: PublishedPageCard): string {
  if (card.state === "unpublished") return `Unpublished “${card.title}”. Its link no longer opens.`;
  return `“${card.title}” is published for you: ${card.url}. Only you can open it.${card.linkRequest ? " A public link is waiting for your confirmation." : ""}`;
}

const OWNER_ONLY = "Only you can open it, on a device signed in to this server; anyone else who asks finds nothing. It is not on the public web.";

/** What the bot reads about a page that has a public link too: it tells the person what it reads here. */
export const withPublicLink = (text: string) => text.replace(" for you only:", ":")
  .replace(OWNER_ONLY, "That address opens only for you, signed in to this server. The page also has a public link, which anyone who has it opens without an account.");

/** A publish, with the folder's fingerprint when a live republish took it before reading the files. */
type LivePublish = Pick<PublishInput, "botId" | "threadId" | "title" | "pageId" | "post" | "call" | "live" | "person" | "askLink" | "renewPublic"> & { signature?: string | null; refresh?: true };

/** A page is kept on this server and opened under its person's sign-in; someone without an account reads it only through
 * its public link (public-links.ts). */
const newPageId = () => randomBytes(16).toString("hex");

/** A live page is published again at most this often, however often its folder changes. */
const LIVE_MIN_MS = 60_000;
/** A live page whose folder can't be published as it is (no index.html, over a limit) waits this long before another try. */
const LIVE_BROKEN_MS = 10 * 60_000;

/** The call's turn has ended (Stop, or it settled): nothing local changes. A card's own buttons have no call and always run. */
function stopped(call: PagesCall | undefined): PageOutcome | null {
  call?.assertActive?.();
  return call?.signal?.aborted ? { status: 503, text: "The request was stopped before the page changed. Ask again when you want it published." } : null;
}

export function createPagePublisher(deps: {
  store: PagesStore;
  /** The pages' files, kept on this server. */
  files: PublishedPageFiles;
  /** The address this server answers at, which a page's link names; a path alone when there is none. */
  pageOrigin?: () => string | null;
  /** Re-draws a card already in a conversation (an unpublished page's). */
  patch: (threadId: string, messageId: string, text: string, card: PublishedPageCard) => void;
  /** The folders the bot may read in the conversation of the page's latest card; null once the bot is gone. */
  liveRoots?(botId: string, threadId: string): readonly string[] | null;
  /** True while the workspace is being backed up, restored or moved: live pages wait. */
  paused?(): boolean;
  /** The pages' public links: an approved "live" one follows each publish a person is behind, and unpublishing a page kills its link. */
  links?: Pick<PublicLinks, "refresh" | "revoke">;
}) {
  const { store } = deps;

  // One publish at a time per bot and source, so two at once can't both find no page and each create one; an update also
  // queues on its page. An unpublish waits for both, so an update's late answer can't bring back its record. Always the
  // source's queue before the page's.
  const queues = new Map<string, Promise<unknown>>();
  const pageKey = (pageId: string) => `page:${pageId}`;
  const serially = <T>(key: string, work: () => Promise<T>): Promise<T> => {
    const previous = queues.get(key) ?? Promise.resolve();
    const run = previous.then(work, work);
    const settled = run.catch(() => undefined);
    queues.set(key, settled);
    void settled.then(() => { if (queues.get(key) === settled) queues.delete(key); });
    return run;
  };

  const markUnpublished = (pageId: string, by?: string): PublishedPageCard | null => {
    deps.links?.revoke(pageId, by);
    const record = store.forget(pageId);
    if (!record) return null;
    const card: PublishedPageCard = { state: "unpublished", title: record.title, pageId, url: record.url,
      ...(record.visibility ? { visibility: record.visibility } : {}) };
    for (const shown of record.cards) {
      try { deps.patch(shown.threadId, shown.messageId, cardText(card), card); } catch { /* A conversation deleted since keeps nothing to re-draw. */ }
    }
    return card;
  };

  const pages = {
    async publish(input: PublishInput): Promise<PageOutcome> {
      if (!pageTitle(input.title)) return TITLE_REQUIRED;
      if (input.pageId !== undefined && !PAGE_ID.test(input.pageId)) return { status: 400, text: "page_id must be the id of a page you published, from its link." };
      let bundle, signature: string | null = null;
      try {
        // A live page's fingerprint is taken before its files are read, so a change made during the read is published next.
        const source = await pageSource(input.path, input.roots);
        const remembered = input.pageId ? store.get(input.pageId) : store.fromSource(input.botId, source, input.person);
        if (input.live ?? remembered?.live === true) signature = await pageSignature(source);
        bundle = await readPageBundle(input.path, input.roots);
      } catch (error) {
        if (error instanceof PageBundleError) return { status: error.status, text: error.message };
        throw error;
      }
      return publishBundle({ ...input, signature }, bundle);
    },

    /** A page built here rather than read from a folder (a chat page the person publishes from the preview); `source`
     * keeps its link across publishes. */
    async publishFiles(input: Pick<PublishInput, "botId" | "threadId" | "title" | "pageId" | "post" | "person" | "renewPublic"> & { source: string; files: PageBundle["files"] }): Promise<PageOutcome> {
      // The card's link may be another person's, or of a page since taken down: this one then gets a link of its own.
      const held = input.pageId ? store.get(input.pageId) : null;
      const { pageId, ...fresh } = input;
      return publishBundle(held && reaches(held, input) ? { ...fresh, pageId } : fresh, { source: input.source, files: input.files, bytes: input.files.reduce((sum, file) => sum + file.data.byteLength, 0), skipped: [] });
    },

  };

  // A live republish names its page, so it takes only the page's queue.
  function publishBundle(input: LivePublish, bundle: PageBundle): Promise<PageOutcome> {
    const onPage = () => {
      const target = input.pageId ?? store.fromSource(input.botId, bundle.source, input.person)?.pageId;
      return target ? serially(pageKey(target), () => publishNow(input, bundle, target)) : publishNow(input, bundle);
    };
    return input.pageId ? onPage() : serially(JSON.stringify([input.botId, bundle.source, input.person]), onPage);
  }

  async function publishNow(input: LivePublish, bundle: PageBundle, target?: string): Promise<PageOutcome> {
    const title = pageTitle(input.title);
    if (!title) return TITLE_REQUIRED;
    // A republish that waited its turn behind an unpublish, or a publish that turned live off, is no longer wanted.
    if (input.refresh && !(input.pageId && store.get(input.pageId)?.live)) return { status: 409, text: "The page is no longer live." };
    // An id the caller names must be of a page there is: nothing is saved under an id someone chose.
    if (input.pageId && !store.get(input.pageId)) return NOT_THEIRS;
    const remembered = target ? store.get(target) : null;
    // A live republish is the server's own: it keeps the page's person and names no other.
    if (remembered && !input.refresh && !reaches(remembered, input)) return NOT_THEIRS;
    const live = input.live ?? remembered?.live === true;
    const signature = live ? input.signature ?? null : null;
    const files = live ? liveFiles(bundle.files) : bundle.files;
    const pageId = remembered?.pageId ?? newPageId();
    const url = `${(deps.pageOrigin?.() ?? "").replace(/\/+$/, "")}/api/published-pages/${pageId}/`;
    const halted = stopped(input.call);
    if (halted) return halted;
    try {
      deps.files.save(pageId, files);
    } catch {
      return { status: 500, text: "The page couldn't be saved on this server. Check that its data folder has room, then ask again." };
    }
    const card: PublishedPageCard = { state: "live", title, pageId, url, visibility: "owner" };
    const record = { pageId, url, title, botId: remembered?.botId ?? input.botId, source: bundle.source, person: input.person, visibility: "owner" as const, live, signature };
    if (input.askLink) {
      // The link is asked of a page the server already keeps.
      store.published({ ...record, card: null });
      const linkRequest = input.askLink(pageId);
      if (linkRequest) card.linkRequest = linkRequest;
    }
    // A page waiting for its link's confirmation is shown by the link's own card, not drawn inline.
    const messageId = input.post(cardText(card), card, card.linkRequest ? undefined : bundle);
    store.published({ ...record, card: messageId ? { threadId: input.threadId, messageId } : null });
    if (input.renewPublic) deps.links?.refresh(pageId);
    const lines = [
      remembered ? `Updated “${title}” at the same link: ${url}` : `Published “${title}” for you only: ${url}`,
      OWNER_ONLY,
      "A card with the link, Copy link and Unpublish is in the chat. Publishing the same file or folder again updates this same link.",
      ...(live ? ["It is live: when a file in its folder changes, it is published again by itself (at most once a minute)."] : []),
      skippedNote(bundle.skipped),
    ];
    return { status: 200, text: lines.filter(Boolean).join("\n"), card };
  }

  async function unpublishNow(pageId: string, call: PagesCall | undefined, scope?: PageScope, by = scope?.person): Promise<PageOutcome> {
    const record = store.get(pageId);
    // Files with no record are still this server's to remove, though nobody's to claim.
    if (scope ? !record || !reaches(record, scope) : !record && !deps.files.has(pageId)) return NOT_THEIRS;
    const halted = stopped(call);
    if (halted) return halted;
    deps.files.remove(pageId);
    const card = markUnpublished(pageId, by) ?? { state: "unpublished" as const, title: pageId, pageId, visibility: "owner" as const };
    return { status: 200, text: `Unpublished${record ? ` “${record.title}”` : ""}. Its link no longer opens.`, card };
  }

  // When each live page may next be tried: one that fails to publish waits as long as one that changed, and one whose
  // folder can't be published as it is waits longer.
  const nextTry = new Map<string, number>();
  let refreshing = false;

  return {
    ...pages,

    /** Publishes each live page whose folder changed again, to the same link; how many were published. */
    async refreshLive(now = Date.now()): Promise<number> {
      if (refreshing || deps.paused?.()) return 0;
      refreshing = true;
      let changed = 0;
      try {
        for (const record of store.list().filter((each) => each.live)) {
          if (now < Math.max(record.updatedAt + LIVE_MIN_MS, nextTry.get(record.pageId) ?? 0)) continue;
          // The bot is gone or no longer has the folder: the page stays at its link as it is, and stops being republished.
          const threadId = record.cards.at(-1)?.threadId;
          if (deps.liveRoots && !(await stillReadable(record.source, threadId ? deps.liveRoots(record.botId, threadId) : null))) {
            store.published({ ...record, card: null, live: false }, record.updatedAt);
            continue;
          }
          const signature = await pageSignature(record.source);
          if (signature === null || signature === record.signature) continue;
          nextTry.set(record.pageId, now + LIVE_MIN_MS);
          let bundle;
          try {
            bundle = await readPageBundle(record.source, [record.source], undefined, { exactRoots: true });
          } catch (error) {
            if (!(error instanceof PageBundleError)) throw error;
            nextTry.set(record.pageId, now + LIVE_BROKEN_MS);
            continue;
          }
          if (bundle.source !== record.source) continue;
          // A backup or move began while the folder was read: nothing is sent; the folder is read again after it.
          if (deps.paused?.()) { nextTry.delete(record.pageId); break; }
          const outcome = await publishBundle({ botId: record.botId, threadId: "", title: record.title, pageId: record.pageId, post: () => null, live: true, signature, refresh: true }, bundle);
          if (outcome.status === 200) changed++;
        }
      } catch (error) {
        console.error("pages: live page refresh failed", error);
      } finally {
        refreshing = false;
      }
      return changed;
    },

    /** Takes a page down, by its id or the file or folder it came from (with the bot's folders). `scope` is whoever asks;
     * absent, the caller has decided for itself who may (the Published apps page). */
    async unpublish(input: { pageId?: string; path?: string; botId?: string; roots?: readonly string[]; scope?: PageScope; call?: PagesCall;
      /** Who clicked, when the caller decided for itself who may. */
      by?: string }): Promise<PageOutcome> {
      const pageId = input.pageId;
      if (pageId !== undefined && !PAGE_ID.test(pageId)) return { status: 400, text: "page_id must be the id of a page you published, from its link." };
      const takeDown = (id: string) => serially(pageKey(id), () => unpublishNow(id, input.call, input.scope, input.by ?? input.scope?.person));
      if (!pageId && input.path && input.botId && input.roots) {
        const botId = input.botId;
        const notFound: PageOutcome = { status: 404, text: `No page was published from ${input.path}. Pass the page_id from its link instead.` };
        let source: string;
        try {
          source = await pageSource(input.path, input.roots);
        } catch (error) {
          if (!(error instanceof PageBundleError)) throw error;
          return notFound;
        }
        const person = input.scope?.person;
        return serially(JSON.stringify([botId, source, person]), async () => {
          const record = store.fromSource(botId, source, person);
          return record ? takeDown(record.pageId) : notFound;
        });
      }
      if (!pageId) return { status: 400, text: "Pass the page_id of the page to unpublish, or the path it was published from." };
      const record = store.get(pageId);
      return record ? serially(JSON.stringify([record.botId, record.source, record.person]), () => takeDown(pageId)) : takeDown(pageId);
    },
  };
}
export type PagePublisher = ReturnType<typeof createPagePublisher>;

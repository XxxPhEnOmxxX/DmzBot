// A page's public link on this server (ADR 0026): a second, read-only door to a page that stays its person's.
//
// - Nothing is public until the page's own person, allowed to publish, confirms a request, with the organization's switch
//   on. There is no other way in: a turn with nobody behind it has no person to confirm with.
// - The link serves a frozen copy of the files, taken when the link was asked for, so what is confirmed is what was shown.
//   A "live" link follows the page's later publishes that a person is behind, while its approver keeps the permission.
// - The address is 128 random bits. It is kept in public-links.json (server alone) and handed to the screen; it is never
//   written to a log, an event or an error.
// - The door (`serve`, /p/<address>/) is read-only and ahead of the sign-in gate: it reads no cookie, sets none, runs the
//   page sandboxed and able to load only its own files, and answers one same "Not found." to everything else.
// - Before confirming, the person may open the frozen copy at a preview address of the same door: 128 bits, kept in memory
//   only, gone in ten minutes or as soon as that request is confirmed, replaced or dropped, and closed with the switch off.
//
// Copies are bounded by a page's own limits (shared/published-page.ts: PAGE_MAX_BYTES, PAGE_MAX_FILES), plus the few KiB
// a live page's reload check adds to index.html (live.ts).
import { randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, extname, join } from "node:path";
import { webOrigin } from "../../shared/app-frame/csp.ts";
import { PAGE_FILE_TYPES, PAGE_ID, PAGE_MAX_BYTES, PAGE_MAX_FILES, PUBLIC_LINK_DAYS, PUBLIC_LINK_DEFAULT_DAYS, type PublicLinkState, type PublicLinkValidity, type PublicLinkView } from "../../shared/published-page.ts";
import { writeFileAtomic } from "../atomic.ts";
import { pageFilePath } from "../page-files.ts";
import { requestOrigin } from "../request-auth.ts";
import type { PageFile } from "./bundle.ts";
import { PublishedPageFiles } from "./owner-files.ts";
import type { PublishedPageRecord } from "./store.ts";

const DAY_MS = 24 * 60 * 60_000;
const LIVE_CHECK_BYTES = 4 * 1024;
const PREVIEW_MS = 10 * 60_000;
const TOKEN = /^[A-Za-z0-9_-]{22}$/;
/** PublishedPageFiles takes a path as a URL spells it, percent-decoding it; a file's own name is encoded on the way in. */
const asUrl = (name: string) => name.split("/").map(encodeURIComponent).join("/");

export const PUBLIC_LINK_PREFIX = "/p/";

/** What every answer of the door carries, found or not. Nothing names the server, and no cookie is read or set. */
const DOOR_HEADERS = {
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "x-robots-tag": "noindex, nofollow",
} as const;

/** The page's policy: its own files under `folder` and inline code, nothing else: no CDN, no API of this server, no form,
 * no frame. The sandbox keeps it in an opaque origin, away from the app's cookies and storage. */
function doorCsp(folder: string): string {
  return [
    "default-src 'none'",
    `script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' ${folder}`,
    `style-src 'unsafe-inline' ${folder}`,
    `font-src data: ${folder}`,
    `img-src data: blob: ${folder}`,
    `media-src data: blob: ${folder}`,
    `connect-src ${folder}`,
    `worker-src blob: ${folder}`,
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "manifest-src 'none'",
    "frame-ancestors 'none'",
    "sandbox allow-scripts allow-downloads",
  ].join("; ");
}

function refuseDoor(res: ServerResponse, status: 404 | 405): true {
  res.writeHead(status, { ...DOOR_HEADERS, "content-type": "text/plain; charset=utf-8", "content-security-policy": "default-src 'none'; frame-ancestors 'none'; sandbox",
    ...(status === 405 ? { allow: "GET, HEAD" } : {}) });
  res.end(status === 405 ? "Read only." : "Not found.");
  return true;
}

export interface PublicLinkEvent {
  action: "created" | "updated" | "rotated" | "expiry-changed" | "revoked" | "expired";
  pageId: string;
  botId: string;
  title: string;
  /** Whose act it was; for what happens on its own, whoever approved the link; "" when nobody's (the bot was deleted). */
  person: string;
}

const MAX_DAYS = 3650, MAX_CHOICES = 8;
const wholeDays = (days: number) => Number.isInteger(days) && days >= 1 && days <= MAX_DAYS;
/** True when a link may be given `days` (null: none) under these rules. A ceiling rules out a link with no date. */
const fits = (days: number | null, rules: PublicLinkValidity) =>
  days === null ? rules.maxDays === null : rules.days.includes(days) && (rules.maxDays === null || days <= rules.maxDays);

/** The organization's validity settings, when every choice and the default can be honoured. */
export function usableValidity(rules: PublicLinkValidity): boolean {
  return rules.days.length >= 1 && rules.days.length <= MAX_CHOICES && (rules.maxDays === null || wholeDays(rules.maxDays))
    && rules.days.every((days) => wholeDays(days) && fits(days, rules)) && fits(rules.defaultDays, rules);
}

export const DEFAULT_VALIDITY: PublicLinkValidity = { days: [...PUBLIC_LINK_DAYS], defaultDays: PUBLIC_LINK_DEFAULT_DAYS, maxDays: null };

/** The organization's side of the links. Absent means closed. */
export interface PublicLinkRules {
  enabled?(): boolean;
  /** True while this person may publish pages (`publish.create`) and their account is active. */
  mayPublish?(person: string): boolean;
  /** The days offered, the default and the ceiling. A change never moves a link already approved: it holds the next
   * request, confirmation or change of date. */
  validity?(): PublicLinkValidity;
  events?(event: PublicLinkEvent): void;
  now?(): number;
}

export type PublicLinkRefusal = "off" | "not-found" | "not-allowed" | "days" | "limit" | "nothing-pending";
type Refused = { ok: false; reason: PublicLinkRefusal };

interface Copy {
  title: string;
  live: boolean;
  files: string[];
}
interface Pending extends Copy {
  id: string;
  days: number | null;
}
interface Approved extends Copy {
  token: string;
  expiresAt: number | null;
  approvedBy: string;
  visits: number;
  lastVisitAt?: number;
  /** Its expiry was already reported. */
  expiryReported?: true;
}
/** A page whose link was taken down: no automation makes it again, only a person. */
interface Closed { botId: string; person: string; source: string }
interface Entry {
  pageId: string;
  botId: string;
  person: string;
  pending?: Pending;
  link?: Approved;
}

/** A stored entry the server can serve from: its page id names a folder and its address has the right shape. */
const usable = (entry: Entry | null): entry is Entry =>
  typeof entry?.pageId === "string" && PAGE_ID.test(entry.pageId) && (entry.link === undefined || (TOKEN.test(entry.link.token) && Array.isArray(entry.link.files)));

export function createPublicLinks(deps: {
  dataDir: string;
  /** The page as this server records it, or null once it is gone. */
  page(pageId: string): Pick<PublishedPageRecord, "botId" | "person" | "visibility" | "title" | "source"> | null;
  /** The owner-only pages' files, which a link's copy is taken from. */
  files: Pick<PublishedPageFiles, "list" | "read">;
} & PublicLinkRules) {
  const now = deps.now ?? Date.now;
  const enabled = () => deps.enabled?.() === true;
  const allowed = (person: string) => deps.mayPublish?.(person) === true;
  const approvedCopies = new PublishedPageFiles(join(deps.dataDir, "public-pages"));
  const pendingCopies = new PublishedPageFiles(join(deps.dataDir, "public-pages-pending"));
  const file = join(deps.dataDir, "public-links.json");
  let entries: Entry[] = [];
  let closed: Closed[] = [];
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as { version?: unknown; links?: unknown };
    if (parsed.version === 1 && Array.isArray(parsed.links)) entries = (parsed.links as Array<Entry | null>).filter(usable);
    const down = (parsed as { closed?: unknown }).closed;
    if (parsed.version === 1 && Array.isArray(down)) closed = (down as Array<Closed | null>).filter((one): one is Closed => typeof one?.source === "string");
  } catch { /* none yet, or unreadable: no link answers */ }

  const save = () => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileAtomic(file, JSON.stringify({ version: 1, links: entries, ...(closed.length ? { closed } : {}) }), { mode: 0o600 });
  };
  const entryOf = (pageId: string) => entries.find((each) => each.pageId === pageId);
  const emit = (action: PublicLinkEvent["action"], entry: Entry, person: string) => {
    try { deps.events?.({ action, pageId: entry.pageId, botId: entry.botId, title: (entry.link ?? entry.pending)!.title, person }); } catch (error) { console.error("pages: public link event failed", error); }
  };
  /** The page, only while it is still this person's owner-only page. */
  const theirs = (pageId: string, person: string | undefined) => {
    const page = deps.page(pageId);
    return person && page?.visibility === "owner" && page.person === person ? page : null;
  };
  const expired = (link: Approved) => link.expiresAt !== null && link.expiresAt <= now();
  const expiryFor = (days: number | null) => (days === null ? null : now() + days * DAY_MS);
  const validity = () => deps.validity?.() ?? DEFAULT_VALIDITY;
  const validDays = (days: number | null) => fits(days, validity());
  const newToken = () => randomBytes(16).toString("base64url");
  /** Preview address -> the pending request it shows. */
  const previews = new Map<string, { pageId: string; requestId: string; until: number }>();
  /** The frozen copy a preview address opens, or null. */
  const previewOf = (token: string): { pageId: string; read(path: string): Buffer | null } | null => {
    const shown = previews.get(token);
    if (!shown || !enabled() || now() >= shown.until) return null;
    const entry = entryOf(shown.pageId), pending = entry?.pending;
    if (!entry || pending?.id !== shown.requestId || !theirs(shown.pageId, entry.person)) return null;
    return {
      pageId: shown.pageId,
      read: (path) => {
        const name = pageFilePath(path);
        return name !== null && pending.files.includes(name) ? pendingCopies.read(shown.pageId, asUrl(name)) : null;
      },
    };
  };

  /** The page's files now, or null when they are more than a page holds. */
  const snapshot = (pageId: string): PageFile[] | null => {
    const paths = deps.files.list(pageId);
    if (!paths.length || paths.length > PAGE_MAX_FILES) return null;
    const files: PageFile[] = [];
    let bytes = 0;
    for (const path of paths) {
      const data = deps.files.read(pageId, asUrl(path));
      if (!data) return null;
      bytes += data.byteLength;
      if (bytes > PAGE_MAX_BYTES + LIVE_CHECK_BYTES) return null;
      files.push({ path, data });
    }
    return files;
  };
  const stored = (copies: PublishedPageFiles, pageId: string, paths: readonly string[]) =>
    paths.map((path) => ({ path, data: copies.read(pageId, asUrl(path)) }));
  const keep = (copies: PublishedPageFiles, pageId: string, files: readonly PageFile[]) =>
    copies.save(pageId, files.map(({ path, data }) => ({ path: asUrl(path), data })));

  const viewOf = (entry: Entry): PublicLinkView => {
    const { link, pending } = entry;
    const state: PublicLinkState = !link ? "pending" : expired(link) ? "expired" : !enabled() ? "off" : "public";
    return {
      pageId: entry.pageId, botId: entry.botId, person: entry.person, title: (link ?? pending)!.title, state,
      ...(link ? { path: `/p/${link.token}/`, expiresAt: link.expiresAt, live: link.live, approvedBy: link.approvedBy, visits: link.visits,
        ...(link.lastVisitAt ? { lastVisitAt: link.lastVisitAt } : {}) } : {}),
      ...(pending ? { pending: { requestId: pending.id, days: pending.days, live: pending.live, files: pending.files } } : {}),
    };
  };

  const sameSource = (one: Closed, other: Closed) => one.botId === other.botId && one.person === other.person && one.source === other.source;
  const sourceOf = (pageId: string): Closed | null => {
    const page = deps.page(pageId);
    return page?.person ? { botId: page.botId, person: page.person, source: page.source } : null;
  };

  const drop = (entry: Entry, person: string) => {
    const down = entry.link ? sourceOf(entry.pageId) : null;
    if (down && !closed.some((one) => sameSource(one, down))) closed = [...closed, down].slice(-1_000);
    entries = entries.filter((each) => each !== entry);
    save();
    approvedCopies.remove(entry.pageId);
    pendingCopies.remove(entry.pageId);
    if (entry.link) emit("revoked", entry, person);
  };

  const owned = (pageId: string, person: string | undefined): { ok: true; entry: Entry; link: Approved; person: string } | Refused => {
    const entry = entryOf(pageId);
    return entry?.link && person && theirs(pageId, person) && entry.person === person
      ? { ok: true, entry, link: entry.link, person } : { ok: false, reason: "not-found" };
  };

  /** A live link whose approver may still publish takes the page's files as they are now. Its date stays. */
  const follow = (pageId: string): void => {
    const entry = entryOf(pageId), link = entry?.link;
    if (!entry || !link?.live || expired(link) || !enabled()) return;
    const page = theirs(pageId, entry.person);
    if (!page) return;
    if (!allowed(link.approvedBy)) {
      // For good: following again takes a new confirmation.
      link.live = false;
      save();
      return;
    }
    const files = snapshot(pageId);
    if (!files) return;
    const paths = files.map((each) => each.path);
    const same = paths.join("\0") === link.files.join("\0") && stored(approvedCopies, pageId, paths).every((each, at) => each.data?.equals(files[at]!.data));
    if (same) return;
    keep(approvedCopies, pageId, files);
    link.files = paths;
    link.title = page.title;
    save();
    emit("updated", entry, link.approvedBy);
  };

  const links = {
    /** Freezes the page's files and asks its person to confirm them. Publishes nothing. */
    request(pageId: string, person: string | undefined, options: { days?: number | null; live?: boolean }): { ok: true; requestId: string; files: Array<{ path: string; bytes: number }> } | Refused {
      if (!enabled()) return { ok: false, reason: "off" };
      const page = theirs(pageId, person);
      if (!page) return { ok: false, reason: "not-found" };
      if (!allowed(person!)) return { ok: false, reason: "not-allowed" };
      const days = options.days === undefined ? validity().defaultDays : options.days;
      if (!validDays(days)) return { ok: false, reason: "days" };
      const files = snapshot(pageId);
      if (!files) return { ok: false, reason: "limit" };
      keep(pendingCopies, pageId, files);
      const requestId = randomBytes(9).toString("base64url");
      const entry = entryOf(pageId) ?? { pageId, botId: page.botId, person: person! };
      entry.pending = { id: requestId, days, live: options.live === true, title: page.title, files: files.map((each) => each.path) };
      entries = [...entries.filter((each) => each.pageId !== pageId), entry];
      save();
      return { ok: true, requestId, files: files.map((each) => ({ path: each.path, bytes: each.data.byteLength })) };
    },

    /** The person's own confirmation of the request they were shown: the copy it froze goes up, at the link's address. */
    approve(pageId: string, person: string | undefined, requestId: string): { ok: true; link: PublicLinkView } | Refused {
      if (!enabled()) return { ok: false, reason: "off" };
      const entry = entryOf(pageId);
      if (!theirs(pageId, person) || !entry || entry.person !== person) return { ok: false, reason: "not-found" };
      if (!allowed(person!)) return { ok: false, reason: "not-allowed" };
      const pending = entry.pending;
      if (!pending || pending.id !== requestId) return { ok: false, reason: "nothing-pending" };
      if (!validDays(pending.days)) return { ok: false, reason: "days" };
      const files = stored(pendingCopies, pageId, pending.files);
      if (files.some((each) => !each.data)) return { ok: false, reason: "nothing-pending" };
      keep(approvedCopies, pageId, files as PageFile[]);
      const before = entry.link;
      entry.link = { title: pending.title, live: pending.live, files: pending.files, token: before?.token ?? newToken(), expiresAt: expiryFor(pending.days),
        approvedBy: person!, visits: before?.visits ?? 0, ...(before?.lastVisitAt ? { lastVisitAt: before.lastVisitAt } : {}) };
      delete entry.pending;
      // A person confirmed it again, so what was once taken down is open.
      const down = sourceOf(pageId);
      if (down) closed = closed.filter((one) => !sameSource(one, down));
      save();
      pendingCopies.remove(pageId);
      emit(before ? "updated" : "created", entry, person!);
      return { ok: true, link: viewOf(entry) };
    },

    /** An address where the person sees the copy waiting for their confirmation. Publishes nothing and reports nothing. */
    preview(pageId: string, person: string | undefined): { ok: true; path: string } | Refused {
      if (!enabled()) return { ok: false, reason: "off" };
      const entry = entryOf(pageId);
      if (!theirs(pageId, person) || (entry && entry.person !== person)) return { ok: false, reason: "not-found" };
      if (!allowed(person!)) return { ok: false, reason: "not-allowed" };
      if (!entry?.pending) return { ok: false, reason: "nothing-pending" };
      // One address a page: asking again closes the one before.
      for (const [token, shown] of previews) if (shown.pageId === pageId || now() >= shown.until) previews.delete(token);
      const token = newToken();
      previews.set(token, { pageId, requestId: entry.pending.id, until: now() + PREVIEW_MS });
      return { ok: true, path: `${PUBLIC_LINK_PREFIX}${token}/` };
    },

    /** The page was published again: a live link takes the new files. Never fails the publish that called it. */
    refresh(pageId: string): void {
      try {
        follow(pageId);
      } catch (error) {
        console.error("pages: public link refresh failed", error);
      }
    },

    /** Why a mandate could not make or renew a link for this long; null when it could. */
    mandateRefusal(person: string, days: number | null): PublicLinkRefusal | null {
      return !enabled() ? "off" : !allowed(person) ? "not-allowed" : !validDays(days) ? "days" : null;
    },

    /** An automation's mandate publishes or renews its page's link: the files as they are now, with no card. `create`
     * false only renews. A link taken down or past its date is never made again, and a link lasting longer than the
     * mandate allows is left as it is. `source` is what the mandate named: a page another source has since taken over is
     * not shown. */
    byMandate(pageId: string, grant: { person: string; days: number | null; create: boolean; source: string }): { ok: true } | Refused | { ok: false; reason: "closed" } {
      const { person, days } = grant;
      const refused = links.mandateRefusal(person, days);
      if (refused) return { ok: false, reason: refused };
      const page = theirs(pageId, person), entry = entryOf(pageId), link = entry?.link;
      if (!page || (entry && entry.person !== person)) return { ok: false, reason: "not-found" };
      if (link && (expired(link) || (days !== null && (link.expiresAt === null || link.expiresAt > expiryFor(days)!)))) return { ok: false, reason: "closed" };
      const source = sourceOf(pageId);
      if (source?.source !== grant.source) return { ok: false, reason: "not-found" };
      if (!link && (!grant.create || closed.some((one) => source && sameSource(one, source)))) return { ok: false, reason: "closed" };
      const files = snapshot(pageId);
      if (!files) return { ok: false, reason: "limit" };
      keep(approvedCopies, pageId, files);
      const kept: Entry = entry ?? { pageId, botId: page.botId, person };
      // Never `live`: only the next run the mandate covers renews it.
      kept.link = { live: false, token: newToken(), expiresAt: expiryFor(days), approvedBy: person, visits: 0, ...link, title: page.title, files: files.map((each) => each.path) };
      if (!entry) entries = [...entries, kept];
      save();
      emit(link ? "updated" : "created", kept, person);
      return { ok: true };
    },

    /** Drops a request nobody will confirm, and its frozen copy. */
    discard(pageId: string, requestId: string): void {
      const entry = entryOf(pageId);
      if (!entry || entry.pending?.id !== requestId) return;
      delete entry.pending;
      if (!entry.link) entries = entries.filter((each) => each !== entry);
      save();
      pendingCopies.remove(pageId);
    },

    /** The person changes how long it stays, counted from now. Lengthening takes the switch and the permission. */
    setExpiry(pageId: string, person: string | undefined, days: number | null): { ok: true; link: PublicLinkView } | Refused {
      const found = owned(pageId, person);
      if (!found.ok) return found;
      if (!validDays(days)) return { ok: false, reason: "days" };
      const next = expiryFor(days);
      const widens = found.link.expiresAt !== null && (next === null || next > found.link.expiresAt);
      if (widens && !enabled()) return { ok: false, reason: "off" };
      if (widens && !allowed(found.person)) return { ok: false, reason: "not-allowed" };
      found.link.expiresAt = next;
      delete found.link.expiryReported;
      save();
      emit("expiry-changed", found.entry, found.person);
      return { ok: true, link: viewOf(found.entry) };
    },

    /** A new address for the same copy; the old one stops answering. */
    rotate(pageId: string, person: string | undefined): { ok: true; link: PublicLinkView } | Refused {
      const found = owned(pageId, person);
      if (!found.ok) return found;
      found.link.token = newToken();
      save();
      emit("rotated", found.entry, found.person);
      return { ok: true, link: viewOf(found.entry) };
    },

    /** Takes the link and any request down. It only narrows: who may ask for it is the caller's to decide. */
    revoke(pageId: string, by?: string): void {
      const entry = entryOf(pageId);
      if (entry) drop(entry, by ?? entry.person);
    },

    forgetBot(botId: string): void {
      for (const entry of entries.filter((each) => each.botId === botId)) drop(entry, "");
    },

    /** The copy a visitor's address opens, or null. Every kept address is compared, so the time taken tells nothing of which
     * exist. `read` answers only the files that were confirmed, by their exact path. */
    resolve(token: string): { pageId: string; title: string; read(path: string): Buffer | null } | null {
      if (!TOKEN.test(token) || !enabled()) return null;
      const asked = Buffer.from(token);
      let found: Entry | undefined;
      for (const entry of entries) {
        if (entry.link && timingSafeEqual(Buffer.from(entry.link.token), asked)) found = entry;
      }
      const link = found?.link;
      if (!found || !link || expired(link) || !theirs(found.pageId, found.person)) return null;
      const { pageId } = found;
      return {
        pageId, title: link.title,
        read: (path) => {
          const name = pageFilePath(path);
          return name !== null && link.files.includes(name) ? approvedCopies.read(pageId, asUrl(name)) : null;
        },
      };
    },

    visit(pageId: string): void {
      const link = entryOf(pageId)?.link;
      if (!link) return;
      link.visits += 1;
      link.lastVisitAt = now();
      save();
    },

    enabled: () => enabled(),
    validity: (): PublicLinkValidity => validity(),

    status(pageId: string): PublicLinkView | null {
      const entry = entryOf(pageId);
      return entry ? viewOf(entry) : null;
    },

    list(): PublicLinkView[] {
      return entries.map(viewOf);
    },

    /** Reports each link that has passed its date, once. */
    sweepExpired(): number {
      const passed = entries.filter((entry) => entry.link && expired(entry.link) && !entry.link.expiryReported);
      if (!passed.length) return 0;
      for (const entry of passed) entry.link!.expiryReported = true;
      save();
      for (const entry of passed) emit("expired", entry, entry.link!.approvedBy);
      return passed.length;
    },

    /** The anonymous door, ahead of the sign-in gate. False for a request that is not under it. */
    serve(req: IncomingMessage, res: ServerResponse, path: string, method: string): boolean {
      if (path !== "/p" && !path.startsWith(PUBLIC_LINK_PREFIX)) return false;
      if (method !== "GET" && method !== "HEAD") return refuseDoor(res, 405);
      try {
        const rest = path.slice(PUBLIC_LINK_PREFIX.length), slash = rest.indexOf("/");
        const token = slash === -1 ? rest : rest.slice(0, slash);
        const linked = links.resolve(token);
        const found = linked ?? previewOf(token);
        if (!found) return refuseDoor(res, 404);
        if (slash === -1) {
          const at = req.url?.indexOf("?") ?? -1;
          res.writeHead(308, { ...DOOR_HEADERS, location: `${token}/${at >= 0 ? req.url!.slice(at) : ""}` });
          res.end();
          return true;
        }
        const asked = rest.slice(slash + 1);
        const file = asked === "" || asked.endsWith("/") ? `${asked}index.html` : asked;
        const body = found.read(file);
        if (!body) return refuseDoor(res, 404);
        const origin = webOrigin(requestOrigin(req)) ?? "http://127.0.0.1";
        res.writeHead(200, {
          ...DOOR_HEADERS,
          "content-type": PAGE_FILE_TYPES[extname(file).slice(1).toLowerCase()] ?? "application/octet-stream",
          "content-length": String(body.byteLength),
          "content-security-policy": doorCsp(`${origin}${PUBLIC_LINK_PREFIX}${token}/`),
          // The sandboxed page is an opaque origin: it reads its own data across origins, with no credentials.
          "access-control-allow-origin": "*",
        });
        res.end(method === "HEAD" ? undefined : body);
        // Someone opening the page, not its own live check (a fetch).
        if (linked && method === "GET" && file === "index.html" && req.headers["sec-fetch-dest"] !== "empty") links.visit(found.pageId);
        return true;
      } catch (error) {
        console.error("pages: public link request failed", error);
        return res.headersSent ? true : refuseDoor(res, 404);
      }
    },
  };
  return links;
}
export type PublicLinks = ReturnType<typeof createPublicLinks>;

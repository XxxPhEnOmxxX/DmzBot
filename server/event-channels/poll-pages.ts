// How a system that answers in pages is asked for the rest of its list.
import { PollFailed } from "./poll-failed.ts";
import type { AnswerPage, Options, PagesEntry } from "./registry/contract.ts";

export const MAX_POLL_PAGES = 10;
const MAX_TOKEN = 2_000;

/** What the next call has that the first one lacks. `url` is always at the origin of the call. */
export interface NextPage { url?: string; page?: string | number }
export type AskPage = (next: NextPage) => Promise<AnswerPage>;

const none = (value: unknown) => value === null || value === undefined || value === "" || value === false;

/** Security: a next page is only ever at the origin of the call, which is the one its secret is for. */
function sameOrigin(next: unknown, base: string): NextPage {
  if (typeof next !== "string" || !URL.canParse(next, base)) throw new PollFailed("page-elsewhere");
  const url = new URL(next, base);
  if (url.origin !== new URL(base).origin || url.username || url.password) throw new PollFailed("page-elsewhere");
  return { url: url.href };
}

function sentBack(token: unknown): NextPage {
  if ((typeof token !== "string" && typeof token !== "number") || String(token).length > MAX_TOKEN) throw new PollFailed("page-elsewhere");
  return { page: token };
}

/** The bodies of the pages, in order. Throws PollFailed when there are too many, one comes again, or the next is elsewhere. */
export async function* pagesOf({ entry, options }: { entry: PagesEntry; options: Options }, call: { url: string; items: string }, ask: AskPage): AsyncGenerator<unknown> {
  const seen = new Set<string>();
  let next: NextPage | null = entry.first ? { page: entry.first(options) } : {};
  for (let count = 1; next; count++) {
    if (count > MAX_POLL_PAGES) throw new PollFailed("too-many-pages");
    seen.add(JSON.stringify(next));
    const page = await ask(next);
    yield page.body;
    const more = entry.next(page, options, { items: call.items, count });
    next = "url" in more ? (none(more.url) ? null : sameOrigin(more.url, call.url)) : none(more.page) ? null : sentBack(more.page);
    if (next && seen.has(JSON.stringify(next))) throw new PollFailed("same-page");
  }
}

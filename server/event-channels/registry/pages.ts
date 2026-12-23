import { z } from "zod";

import { rawAt } from "../source-fields.ts";
import type { PagesEntry } from "./contract.ts";
import { valuePath } from "./schema.ts";

const at = { options: () => ({ at: valuePath }), form: [{ name: "at", control: "path" }], approval: { at: "connect" } } satisfies Partial<PagesEntry>;

function linkedNext(header: string | undefined): string | null {
  for (const [, url, params] of (header ?? "").slice(0, 16_384).matchAll(/<([^<>]*)>([^<]*)/g)) if (/;\s*rel\s*=\s*(?:"(?:[^"]*\s)?next(?:\s[^"]*)?"|next\b)/i.test(params!)) return url!;
  return null;
}

/** How a system says there is more of its list. poll-pages.ts follows them. */
export const pages: readonly PagesEntry[] = [
  {
    name: "link", since: "0.2.0", options: () => ({}), form: [], approval: {},
    guide: { line: "The answer's Link header has the next page.", detail: "Follows the address marked rel=\"next\" until there is none. Only an address at the same origin as the call is followed." },
    examples: { valid: {}, invalid: { at: "next" } },
    next: ({ header }) => ({ url: linkedNext(header("link")) }),
  },
  {
    ...at, name: "url", since: "0.2.0",
    guide: { line: "The answer has the next page's address.", detail: "Follows the address at `at` until it is empty or missing. Only an address at the same origin as the call is followed." },
    examples: { valid: { at: "paging.next" }, invalid: {} },
    next: (page, { at: path }) => ({ url: rawAt(page, path as string) }),
  },
  {
    ...at, name: "token", since: "0.2.0",
    guide: { line: "The answer has a code to ask for the next page with.", detail: "The code at `at` goes in place of \"@page\" in `args`, which the first call leaves out. Ends when it is empty or missing." },
    examples: { valid: { at: "nextCursor" }, invalid: { at: "" } },
    next: (page, { at: path }) => ({ page: rawAt(page, path as string) }),
  },
  {
    name: "number", since: "0.2.0", options: () => ({ first: z.number().int().min(0).max(1).optional() }), form: [{ name: "first", control: "number", optional: true }], approval: { first: "connect" },
    guide: { line: "Pages are numbered.", detail: "The number goes in place of \"@page\" in `args`, from `first` (1 when left out) until a page comes empty." },
    examples: { valid: { first: 0 }, invalid: { first: -1 } },
    first: ({ first }) => (first as number | undefined) ?? 1,
    next: (page, options, { items, count }) => {
      const list = rawAt(page, items);
      return { page: Array.isArray(list) && list.length > 0 ? ((options.first as number | undefined) ?? 1) + count : null };
    },
  },
];

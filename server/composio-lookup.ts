// Which tools of a connected app only look something up (spec 2026-12-27-97, section 2 and U2). Read from the app's tool
// catalogue, which a Session's tools/list does not carry, with the project's own key and nothing else in the request.
// Security invariant: without the catalogue a tool is a lookup only if its name says so, never because nothing is known.
import { isReadOnlyTool } from "../shared/outbound.ts";
import { apiBase, projectFingerprint, projectHeaders } from "./composio-project.ts";
import { projectApiKey } from "./composio-session.ts";
import { connectedServiceSlugs } from "./composio.ts";
import type { AppConfig } from "./config.ts";
import { serviceSlugFor, serviceSlugForCandidates } from "./connector-verdict.ts";

/** The tools that run whatever they are given, in any app. */
export const RUNS_ANYTHING: ReadonlySet<string> = new Set(["COMPOSIO_PROXY_EXECUTE", "COMPOSIO_REMOTE_WORKBENCH", "COMPOSIO_REMOTE_BASH_TOOL"]);

/** Words that say a tool writes, wherever they are in its name: FIND_REPLACE and GET_OR_CREATE start like a read. */
const WRITE_WORDS: ReadonlySet<string> = new Set(("ADD APPEND ARCHIVE ASSIGN CLEAR COPY CREATE DELETE DUPLICATE EDIT EXECUTE FORWARD IMPORT INSERT MARK MERGE MODIFY MOVE PATCH POST PUT " +
  "REMOVE RENAME REPLACE REPLY RUN SAVE SEND SET SHARE SYNC TRASH UPDATE UPLOAD UPSERT WRITE").split(" "));

/** The one rule of what counts as a lookup: what the catalogue marks read-only; with no such mark, only a name that says
 * it reads and says nothing of writing, in a tool the catalogue does not mark as creating or updating. */
export function isLookupTool(slug: string, tags: readonly string[] = []): boolean {
  if (RUNS_ANYTHING.has(slug) || tags.includes("destructiveHint")) return false;
  if (tags.includes("readOnlyHint")) return true;
  if (tags.includes("createHint") || tags.includes("updateHint")) return false;
  return isReadOnlyTool(slug) && !slug.split("_").slice(1).some((word) => WRITE_WORDS.has(word));
}

export const appOfTool = (slug: string, apps: readonly string[] = []): string => serviceSlugForCandidates(slug, apps) ?? serviceSlugFor(slug) ?? "";

interface CatalogTool { slug: string; name?: string; tags: string[] }

const KEPT_MS = 5 * 60_000, FAILED_MS = 30_000, PAGES = 10, WAIT_MS = 10_000;
const kept = new Map<string, { at: number; tools: CatalogTool[] | null }>();
const text = (value: unknown): string | undefined => (typeof value === "string" && value ? value : undefined);

/** An app's catalogue; null when it could not be read. */
async function catalogOf(cfg: AppConfig, app: string): Promise<CatalogTool[] | null> {
  const key = projectApiKey(cfg);
  if (!key || !app) return null;
  const id = `${apiBase()}\0${projectFingerprint(key)}\0${app}`, known = kept.get(id);
  if (known && Date.now() - known.at < (known.tools ? KEPT_MS : FAILED_MS)) return known.tools;
  const keep = (tools: CatalogTool[] | null) => { kept.set(id, { at: Date.now(), tools }); return tools; };
  try {
    const tools: CatalogTool[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < PAGES; page += 1) {
      const query = new URLSearchParams({ toolkit_slug: app, limit: "1000", ...(cursor ? { cursor } : {}) });
      const res = await fetch(`${apiBase()}/tools?${query}`, { headers: projectHeaders(key), signal: AbortSignal.timeout(WAIT_MS) });
      if (!res.ok) return keep(null);
      const body = (await res.json()) as { items?: unknown; next_cursor?: unknown };
      if (!Array.isArray(body.items)) return keep(null);
      for (const item of body.items as Array<{ slug?: unknown; name?: unknown; tags?: unknown } | null>) {
        const slug = text(item?.slug), name = text(item?.name);
        if (slug) tools.push({ slug, ...(name ? { name } : {}), tags: Array.isArray(item!.tags) ? item!.tags.filter((tag) => typeof tag === "string") : [] });
      }
      cursor = text(body.next_cursor);
      if (!cursor) break;
    }
    return keep(tools);
  } catch {
    return keep(null);
  }
}

/** Whether calling this tool only looks something up. */
export async function isLookupCall(cfg: AppConfig, slug: string): Promise<boolean> {
  const app = appOfTool(slug, await connectedServiceSlugs(cfg).catch(() => []));
  return isLookupTool(slug, (await catalogOf(cfg, app))?.find((tool) => tool.slug === slug)?.tags);
}

/** The lookup tools of each connected app, for what may be named as an automation's source. `complete` is false when an
 * app's catalogue could not be read: its tools are then unknown. */
export async function listLookupTools(cfg: AppConfig): Promise<{ tools: Record<string, { slug: string; name?: string }[]>; complete: boolean }> {
  const tools: Record<string, { slug: string; name?: string }[]> = {};
  let complete = true;
  const apps = await connectedServiceSlugs(cfg).catch(() => { complete = false; return [] as readonly string[]; });
  await Promise.all(apps.map(async (app) => {
    const catalog = await catalogOf(cfg, app);
    if (!catalog) { complete = false; return; }
    const lookups = catalog.filter((tool) => isLookupTool(tool.slug, tool.tags)).map(({ slug, name }) => ({ slug, ...(name ? { name } : {}) }));
    if (lookups.length) tools[app] = lookups;
  }));
  return { tools, complete };
}

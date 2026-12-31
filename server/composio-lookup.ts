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

/** The one rule of what counts as a lookup: what the catalogue marks read-only, or what the name says is a read, which is
 * what a mandate already lets run with no class. */
export function isLookupTool(slug: string, tags: readonly string[] = []): boolean {
  if (RUNS_ANYTHING.has(slug) || tags.includes("destructiveHint")) return false;
  return tags.includes("readOnlyHint") || isReadOnlyTool(slug);
}

export const appOfTool = (slug: string, apps: readonly string[] = []): string => serviceSlugForCandidates(slug, apps) ?? serviceSlugFor(slug) ?? "";

interface CatalogTool { slug: string; name?: string; tags: string[] }

const KEPT_MS = 5 * 60_000, PAGES = 10, WAIT_MS = 10_000;
const kept = new Map<string, { at: number; tools: CatalogTool[] }>();
const text = (value: unknown): string | undefined => (typeof value === "string" && value ? value : undefined);

/** An app's catalogue; null when it could not be read. */
async function catalogOf(cfg: AppConfig, app: string): Promise<CatalogTool[] | null> {
  const key = projectApiKey(cfg);
  if (!key || !app) return null;
  const id = `${apiBase()}\0${projectFingerprint(key)}\0${app}`, known = kept.get(id);
  if (known && Date.now() - known.at < KEPT_MS) return known.tools;
  try {
    const tools: CatalogTool[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < PAGES; page += 1) {
      const query = new URLSearchParams({ toolkit_slug: app, limit: "1000", ...(cursor ? { cursor } : {}) });
      const res = await fetch(`${apiBase()}/tools?${query}`, { headers: projectHeaders(key), signal: AbortSignal.timeout(WAIT_MS) });
      if (!res.ok) return null;
      const body = (await res.json()) as { items?: unknown; next_cursor?: unknown };
      if (!Array.isArray(body.items)) return null;
      for (const item of body.items as Array<{ slug?: unknown; name?: unknown; tags?: unknown } | null>) {
        const slug = text(item?.slug), name = text(item?.name);
        if (slug) tools.push({ slug, ...(name ? { name } : {}), tags: Array.isArray(item!.tags) ? item!.tags.filter((tag) => typeof tag === "string") : [] });
      }
      cursor = text(body.next_cursor);
      if (!cursor) break;
    }
    kept.set(id, { at: Date.now(), tools });
    return tools;
  } catch {
    return null;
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

// Which tools of each connected app a bot may use.
import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { api, type Bot } from "@/state/store";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { classifyConnectorTool, connectorServiceAccess, withServiceGrant, type ConnectorVerb } from "@/lib/connector-grants";
import { inputCls } from "./field";
import type { useBotSettingsDerived } from "./useBotSettingsDerived";

interface ToolListing {
  name: string;
  description?: string;
}

let connectorToolsCache: { at: number; services: Record<string, ToolListing[]> } | null = null;
let connectorToolsRequest: Promise<Record<string, ToolListing[]>> | null = null;
const CONNECTOR_TOOLS_CACHE_MS = 60_000;

function preloadConnectorTools(force = false): Promise<Record<string, ToolListing[]>> {
  if (!force && connectorToolsCache && Date.now() - connectorToolsCache.at < CONNECTOR_TOOLS_CACHE_MS) {
    return Promise.resolve(connectorToolsCache.services);
  }
  if (connectorToolsRequest) return connectorToolsRequest;
  connectorToolsRequest = api<{ configured?: boolean; services?: Record<string, ToolListing[]> }>("/api/connectors/tools")
    .then((response) => {
      const services = response.services ?? {};
      if (response.configured) connectorToolsCache = { at: Date.now(), services };
      return services;
    })
    .finally(() => {
      connectorToolsRequest = null;
    });
  return connectorToolsRequest;
}

const VERB_ORDER: ConnectorVerb[] = ["read", "draft", "send", "modify", "delete"];
const VERB_LABELS: Record<ConnectorVerb, LocaleKey> = {
  read: "botAccess.grants.verb.read",
  draft: "botAccess.grants.verb.draft",
  send: "botAccess.grants.verb.send",
  modify: "botAccess.grants.verb.modify",
  delete: "botAccess.grants.verb.delete",
};

/**
 * A grants record this build cannot parse renders read-only, never a guess that could destroy fields a newer server
 * understands.
 */
export function ConnectorToolsGrants({
  bot,
  patch,
  slugs,
  shown,
}: {
  bot: Bot;
  patch: ReturnType<typeof useBotSettingsDerived>["patch"];
  slugs: string[];
  /** The apps released to the bot, the only ones with a row. */
  shown: string[];
}) {
  const [openSlug, setOpenSlug] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [tools, setTools] = useState<Record<string, ToolListing[]> | null>(null);
  const [toolsError, setToolsError] = useState<string | null>(null);
  const [lastExplicit, setLastExplicit] = useState<Record<string, string[]>>({});

  useEffect(() => {
    if (!openSlug || tools || toolsError) return;
    let cancelled = false;
    preloadConnectorTools()
      .then((services) => {
        if (!cancelled) setTools(services);
      })
      .catch((e: unknown) => {
        if (!cancelled) setToolsError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [openSlug, tools, toolsError]);

  const record = bot.connectorTools;
  const recordExists = record !== undefined && record !== null;
  const selectedFor = (slug: string): string[] => {
    const grant = record?.[slug];
    return grant && grant.tools !== "*" ? grant.tools : [];
  };

  const apply = (slug: string, next: { tools: "*" | string[] } | null) => {
    const value = withServiceGrant(record, slug, next, slugs);
    if (value === undefined) return;
    patch({ connectorTools: value });
  };

  const toggleTool = (slug: string, name: string) => {
    const selected = selectedFor(slug);
    const next = selected.includes(name) ? selected.filter((entry) => entry !== name) : [...selected, name];
    if (!next.length) {
      apply(slug, null);
      return;
    }
    setLastExplicit((prev) => ({ ...prev, [slug]: next }));
    apply(slug, { tools: next });
  };

  const allForService = (slug: string) => {
    const selected = selectedFor(slug);
    if (selected.length) setLastExplicit((prev) => ({ ...prev, [slug]: selected }));
    apply(slug, { tools: "*" });
  };

  const leaveAllForService = (slug: string) => {
    const remembered = lastExplicit[slug];
    if (remembered && remembered.length) apply(slug, { tools: remembered });
    else apply(slug, null);
  };

  if (!slugs.length) {
    return <div className="mt-3 text-[12px] text-ink-secondary">{t("botAccess.grants.noApps")}</div>;
  }

  return (
    <div className="mt-3">
      <div className="text-[12px] font-medium text-ink">{t("botAccess.grants.header")}</div>
      <div className="mt-0.5 text-[12px] text-ink-secondary">{t("botAccess.grants.hint")}</div>
      <div className="mt-2 divide-y divide-hairline/40 overflow-hidden rounded-lg border border-hairline/40">
        {shown.map((slug) => {
          const access = connectorServiceAccess(record, slug);
          const open = openSlug === slug;
          const grant = record?.[slug];
          const isAll = access.level === "all" && recordExists && grant?.tools === "*";
          const serviceTools = tools?.[slug] ?? [];
          const selected = selectedFor(slug);
          const query = search.trim().toLowerCase();
          const matches = query
            ? serviceTools.filter((tool) => tool.name.toLowerCase().includes(query)
              || (tool.description ?? "").toLowerCase().includes(query))
            : serviceTools;
          const verbCounts = new Map<ConnectorVerb, string[]>();
          for (const tool of serviceTools) {
            const verb = classifyConnectorTool(tool.name);
            if (!verb) continue;
            const bucket = verbCounts.get(verb) ?? [];
            bucket.push(tool.name);
            verbCounts.set(verb, bucket);
          }
          return (
            <div key={slug}>
              <button
                type="button"
                aria-expanded={open}
                onClick={() => {
                  setOpenSlug(open ? null : slug);
                  setSearch("");
                }}
                className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-control/60"
              >
                {open ? <ChevronDown size={14} className="shrink-0 text-ink-secondary" /> : <ChevronRight size={14} className="shrink-0 text-ink-secondary" />}
                <span className="min-w-0 flex-1 truncate font-mono text-[13px] text-ink">{slug}</span>
                <span className="shrink-0 text-[12px] text-ink-secondary">
                  {!access.editable
                    ? t("botAccess.grants.custom")
                    : access.level === "all"
                      ? t("botAccess.grants.allTools")
                      : access.level === "none"
                        ? t("botAccess.grants.noTools")
                        : t("botAccess.grants.toolCount", { count: access.count })}
                </span>
              </button>
              {open && (
                <div className="border-t border-hairline/40 bg-inset/40 px-3 py-3">
                  {!access.editable ? (
                    <div className="text-[12px] leading-relaxed text-ink-secondary">
                      {t("botAccess.grants.uneditable")}
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => (isAll ? leaveAllForService(slug) : allForService(slug))}
                          className={cn(
                            "rounded-full px-2.5 py-1 text-[12px] font-medium",
                            isAll ? "bg-accent/15 text-accent-text" : "bg-control text-ink hover:bg-raised-hover",
                          )}
                        >
                          {t("botAccess.grants.allTools")}
                        </button>
                        {recordExists && (
                          <button
                            type="button"
                            onClick={() => patch({ connectorTools: null })}
                            className="rounded-full bg-control px-2.5 py-1 text-[12px] font-medium text-ink hover:bg-raised-hover"
                          >
                            {t("botAccess.grants.allApps")}
                          </button>
                        )}
                      </div>
                      {toolsError ? (
                        <div className="mt-2 text-[12px] text-ink-secondary">
                          {t("botAccess.grants.loadError")}{" "}
                          <button
                            type="button"
                            className="underline"
                            onClick={() => {
                              setToolsError(null);
                              setTools(null);
                              void preloadConnectorTools(true).then(() => undefined).catch(() => undefined);
                            }}
                          >
                            {t("botAccess.grants.retry")}
                          </button>
                        </div>
                      ) : tools === null ? (
                        <div className="mt-2 text-[12px] text-ink-secondary">{t("botAccess.grants.loading")}</div>
                      ) : serviceTools.length === 0 ? (
                        <div className="mt-2 text-[12px] text-ink-secondary">{t("botAccess.grants.noListing")}</div>
                      ) : (
                        <>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {VERB_ORDER.filter((verb) => verbCounts.has(verb)).map((verb) => {
                              const names = verbCounts.get(verb) ?? [];
                              return (
                                <button
                                  key={verb}
                                  type="button"
                                  title={t("botAccess.grants.verbHint")}
                                  onClick={() => {
                                    const next = [...new Set([...selected, ...names])];
                                    setLastExplicit((prev) => ({ ...prev, [slug]: next }));
                                    apply(slug, { tools: next });
                                  }}
                                  className="rounded-full bg-control px-2.5 py-1 text-[11px] text-ink hover:bg-raised-hover"
                                >
                                  {t(VERB_LABELS[verb])} · {names.length}
                                </button>
                              );
                            })}
                          </div>
                          <input
                            className={cn(inputCls, "mt-2")}
                            placeholder={t("botAccess.grants.search")}
                            aria-label={t("botAccess.grants.search")}
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                          />
                          <div className="mt-2 max-h-64 space-y-0.5 overflow-y-auto">
                            {matches.map((tool) => {
                              const checked = isAll || selected.includes(tool.name);
                              return (
                                <label key={tool.name} className="flex cursor-pointer items-start gap-2 rounded-md px-1.5 py-1 hover:bg-control/60">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    disabled={isAll}
                                    onChange={() => toggleTool(slug, tool.name)}
                                    className="mt-0.5"
                                  />
                                  <span className="min-w-0 flex-1">
                                    <span className="block truncate font-mono text-[12px] text-ink" title={tool.name}>{tool.name}</span>
                                    {tool.description && (
                                      <span className="block truncate text-[11px] text-ink-secondary" title={tool.description}>
                                        {tool.description}
                                      </span>
                                    )}
                                  </span>
                                </label>
                              );
                            })}
                            {matches.length === 0 && (
                              <div className="px-1.5 py-2 text-[12px] text-ink-secondary">{t("botAccess.grants.noMatches")}</div>
                            )}
                          </div>
                        </>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

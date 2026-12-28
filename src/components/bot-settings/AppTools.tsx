// Which tools of one connected app a bot may use, found by search or by what they do.
import { useEffect, useState } from "react";
import { api, type Bot } from "@/state/store";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { classifyConnectorTool, connectorServiceAccess, withServiceGrant, type ConnectorVerb } from "@/lib/connector-grants";
import { inputCls } from "./field";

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

/** The tools picked before "all" was pressed, by app: whoever draws AppTools keeps them, so that leaving "all" finds them. */
export type PickedTools = Record<string, string[]>;

/**
 * A grants record this build cannot parse renders read-only, never a guess that could destroy fields a newer server
 * understands.
 */
export function AppTools({ bot, slug, slugs, kept, onChange }: {
  bot: Pick<Bot, "connectorTools">;
  slug: string;
  /** Every connected app: a first list keeps the others whole. */
  slugs: readonly string[];
  kept: PickedTools;
  onChange: (tools: NonNullable<Bot["connectorTools"]> | null) => void;
}) {
  const [search, setSearch] = useState("");
  const [tools, setTools] = useState<Record<string, ToolListing[]> | null>(null);
  const [toolsError, setToolsError] = useState<string | null>(null);

  useEffect(() => {
    if (tools || toolsError) return;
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
  }, [tools, toolsError]);

  const record = bot.connectorTools;
  const access = connectorServiceAccess(record, slug), grant = record?.[slug];
  const recordExists = record !== undefined && record !== null;
  const isAll = access.level === "all" && recordExists && grant?.tools === "*";
  const selected = grant && grant.tools !== "*" ? grant.tools : [];

  const apply = (next: { tools: "*" | string[] } | null) => {
    const value = withServiceGrant(record, slug, next, slugs);
    if (value === undefined) return;
    onChange(value);
  };

  const toggleTool = (name: string) => {
    const next = selected.includes(name) ? selected.filter((entry) => entry !== name) : [...selected, name];
    if (!next.length) {
      apply(null);
      return;
    }
    kept[slug] = next;
    apply({ tools: next });
  };

  const allForService = () => {
    if (selected.length) kept[slug] = selected;
    apply({ tools: "*" });
  };

  const leaveAllForService = () => {
    const remembered = kept[slug];
    if (remembered && remembered.length) apply({ tools: remembered });
    else apply(null);
  };

  if (!access.editable) return <div className="text-[12px] leading-relaxed text-ink-secondary">{t("botAccess.grants.uneditable")}</div>;

  const serviceTools = tools?.[slug] ?? [];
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
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={isAll ? leaveAllForService : allForService}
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
            onClick={() => onChange(null)}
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
                    kept[slug] = next;
                    apply({ tools: next });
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
                    onChange={() => toggleTool(tool.name)}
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
  );
}

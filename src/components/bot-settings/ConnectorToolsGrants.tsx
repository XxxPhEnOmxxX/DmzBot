// Which tools of each connected app a bot may use.
import { useRef, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { Bot } from "@/state/store";
import { t } from "@/lib/i18n";
import { connectorServiceAccess } from "@/lib/connector-grants";
import { AppTools, type PickedTools } from "./AppTools";
import type { useBotSettingsDerived } from "./useBotSettingsDerived";

export function ConnectorToolsGrants({
  bot,
  patch,
  slugs,
  every,
  shown,
}: {
  bot: Bot;
  patch: ReturnType<typeof useBotSettingsDerived>["patch"];
  slugs: string[];
  /** Every app a first list of tools has to name. */
  every: string[];
  /** The apps released to the bot, the only ones with a row. */
  shown: string[];
}) {
  const [openSlug, setOpenSlug] = useState<string | null>(null);
  const kept = useRef<PickedTools>({});

  if (!slugs.length) {
    return <div className="mt-3 text-[12px] text-ink-secondary">{t("botAccess.grants.noApps")}</div>;
  }

  return (
    <div className="mt-3">
      <div className="text-[12px] font-medium text-ink">{t("botAccess.grants.header")}</div>
      <div className="mt-0.5 text-[12px] text-ink-secondary">{t("botAccess.grants.hint")}</div>
      <div className="mt-2 divide-y divide-hairline/40 overflow-hidden rounded-lg border border-hairline/40">
        {shown.map((slug) => {
          const access = connectorServiceAccess(bot.connectorTools, slug), open = openSlug === slug;
          return (
            <div key={slug}>
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpenSlug(open ? null : slug)}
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
                  <AppTools bot={bot} slug={slug} slugs={every} kept={kept.current} onChange={(connectorTools) => patch({ connectorTools })} />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

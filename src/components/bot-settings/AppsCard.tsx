import { Plus } from "lucide-react";
import type { Bot } from "@/state/store";
import { useBotEditor } from "./BotEditorContext";
import { t } from "@/lib/i18n";
import { useBotResources } from "@/lib/resource-grants";
import { WithheldHint } from "../release/WithheldHint";
import { Switch } from "../SettingsPrimitives";
import { ProposalStatus } from "./ProposalStatus";
import { useCan } from "@/lib/use-permission";
import { everyAppSlug, useBotApps } from "./useBotApps";
import { connectAppFromBot } from "../AppGrantPrompt";
import type { useBotSettingsDerived } from "./useBotSettingsDerived";
import { useStoreDispatch } from "@/state/store-select";
import { ConnectorScopesControl } from "./ConnectorScopesControl";
import { ConnectorToolsGrants } from "./ConnectorToolsGrants";

/** The apps card: the switch for all of them, and what each may be used for. */
export function AppsCard({ bot, derived }: { bot: Bot; derived: ReturnType<typeof useBotSettingsDerived> }) {
  const { draft } = useBotEditor();
  const dispatch = useStoreDispatch();
  const { patch, canUseConnectedApps, connectedAppsConfigured, connectedAppsEnabled, connectorGrantState } = derived;
  // The same list the Vault tab shows: Composio's connected accounts plus the native Email connection.
  const apps = useBotApps(bot);
  const inventoryReady = apps.phase === "ready";
  const connectedSlugs = apps.connectedSlugs;
  const notManaged = useCan("connectors.manage") === false;
  const withheld = useBotResources(draft ? null : bot.id);
  const releasedSlugs = connectedSlugs.filter((slug) => !withheld("app", slug));
  const withheldApps = apps.apps.filter((app) => withheld("app", app.slug));
  const appLabels = Object.fromEntries(apps.apps.map((app) => [app.slug, app.label]));
  const appAccounts = Object.fromEntries(apps.apps.map((app) => [app.slug, app.accounts ?? []]));

  return <div className="rounded-xl bg-card p-4">
    <div className="flex items-center justify-between gap-4">
      <div>
        <div className="text-[15px] font-medium text-ink">{t("botAccess.apps.title")}</div>
        <div className="mt-0.5 text-[13px] text-ink-secondary">
          {!connectedAppsConfigured
            ? t("botAccess.apps.connectInSettings")
            : !canUseConnectedApps
              ? t("botAccess.apps.modelUnsupported")
              : connectedAppsEnabled
                ? connectorGrantState === "partial"
                  ? t("botAccess.apps.partial")
                  : connectorGrantState === "none"
                    ? t("botAccess.apps.none")
                    : t("botAccess.apps.enabled")
                : t("botAccess.apps.disabled")}
        </div>
        <ProposalStatus bot={bot} kind="owner" />
      </div>
      <Switch
        checked={connectedAppsEnabled}
        aria-label={t("botAccess.apps.allow")}
        disabled={
          !connectedAppsEnabled && (!connectedAppsConfigured || !canUseConnectedApps)
        }
        onClick={() => patch({ composio: !connectedAppsEnabled })}
        title={
          !connectedAppsEnabled && !connectedAppsConfigured
            ? t("botAccess.apps.connectFirst")
            : !connectedAppsEnabled && !canUseConnectedApps
              ? t("botAccess.apps.modelUnsupportedShort")
              : undefined
        }
        className="disabled:cursor-not-allowed"
      />
    </div>
    {connectedAppsEnabled && notManaged && apps.phase === "unknown" && <p className="mt-3 text-[12px] text-ink-secondary">{t("botSettings.appsNotManaged")}</p>}
    {connectedAppsEnabled && inventoryReady && (
      <>
        {!draft && <ConnectorScopesControl name={bot.name} connectedSlugs={connectedSlugs} hidden={withheldApps.map((app) => app.slug)} labels={appLabels} accounts={appAccounts} eachPersons={apps.apps.flatMap((app) => (app.eachPersons ? [app.slug] : []))} scopes={bot.connectorScopes} onChange={(connectorScopes) => patch({ connectorScopes })} />}
        <ConnectorToolsGrants bot={bot} patch={patch} slugs={connectedSlugs} every={everyAppSlug(apps)} shown={releasedSlugs} />
        {withheldApps.length > 0 && (
          <ul data-withheld-apps className="mt-3 divide-y divide-hairline/40 rounded-lg border border-hairline/40">
            {withheldApps.map((app) => (
              <li key={app.slug} className="flex items-center justify-between gap-3 px-3 py-2 text-[13px] text-ink-secondary">
                <span className="min-w-0 truncate">{app.label}</span>
                <span className="shrink-0 text-[12px]"><WithheldHint /></span>
              </li>
            ))}
          </ul>
        )}
      </>
    )}
    {connectedAppsEnabled && connectedAppsConfigured && (
      <button
        type="button"
        onClick={() => connectAppFromBot(dispatch, bot.id)}
        className="mt-3 flex items-center gap-1.5 rounded-lg bg-control px-3 py-2 text-[13px] text-ink hover:bg-raised-hover"
      >
        <Plus size={14} /> {t("botAccess.connectApp")}
      </button>
    )}
  </div>;
}

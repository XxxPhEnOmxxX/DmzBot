import { useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { Ban, Plus } from "lucide-react";
import type { StudioItem, StudioPreview } from "../../../../shared/studio";
import { appSwitchPatch, botAppScope } from "@/lib/bot-app-access";
import { t } from "@/lib/i18n";
import { mcpServersOfBot, useMcpServers } from "@/lib/mcp-servers";
import { appResourceOf, useBotResources } from "@/lib/resource-grants";
import { configHidden } from "@/lib/bot-config-seen";
import { useOpensConnections } from "@/lib/use-opens-connections";
import { useCan } from "@/lib/use-permission";
import type { Bot } from "@/state/store";
import { useStoreDispatch } from "@/state/store-select";
import { AccountChoice } from "../../AccountChoice";
import { connectAppFromBot } from "../../AppGrantPrompt";
import { appLimitsText, appNeedsAccounts } from "../../bot-settings/app-limits";
import { usageLine, useBotCapabilities } from "../../bot-settings/bot-capabilities";
import { ToolBudgetLine } from "../../bot-settings/ToolBudgetLine";
import { botAppsFrom, useBotApps, type BotApp } from "../../bot-settings/useBotApps";
import { useBotSettingsDerived } from "../../bot-settings/useBotSettingsDerived";
import { LoadFailed, Loading } from "../../LoadFailed";
import { WithheldHint } from "../../release/WithheldHint";
import { Switch } from "../../SettingsPrimitives";
import { InlinePreview } from "../open/InlinePreview";
import { GiveContext } from "../open/give";
import { ItemRow } from "../open/ItemRow";
import { isOut } from "../open/item-words";
import { useBotField } from "../open/use-bot-field";
import { useItemChanges } from "../open/use-item-changes";
import { reasonText } from "../use-studio-changes";
import { AppModal } from "./AppModal";
import { CapabilityRows } from "./CapabilityRows";
import { itemsOf, missingOf, useNodeBot, useTurnsEnded, waitingOf, type NodeBody } from "./body";

const small = "ui-button ui-button-sm";
const sameApp = (one: string, other: string) => appResourceOf(one) === appResourceOf(other);

/** The apps and the MCP servers of a bot, each with its switch, and over them what holds for all. */
export function ToolsNode(props: NodeBody) {
  const bot = useNodeBot(props.bot);
  return bot ? <Tools {...props} own={bot} /> : <p className="p-3 text-[13px] text-ink-secondary">{t("studio.field.gone")}</p>;
}

function Tools({ bot: node, view, hold, stale, reload, own: bot }: NodeBody & { own: Bot }) {
  const ended = useTurnsEnded(Boolean(bot.busy), reload), dispatch = useStoreDispatch();
  const give = useContext(GiveContext);
  const apps = useBotApps(bot, true, ended), { servers: every } = useMcpServers(), withheld = useBotResources(bot.id);
  const { answer: use } = useBotCapabilities(bot.id), { canUseConnectedApps, connectedAppsConfigured, connectedAppsEnabled } = useBotSettingsDerived(bot);
  const field = useBotField(bot.id), adds = useCan("connectors.manage") !== false, edits = !configHidden(bot), opens = useOpensConnections(bot);
  const [opened, setOpened] = useState<string | null>(null), [picked, setPicked] = useState<{ slug: string; ids: string[] } | null>(null), [asked, setAsked] = useState<"all" | "off" | null>(null);

  // Who does not manage connections is refused the company's apps, and still has a mail of their own.
  const listed = useMemo(() => (adds ? apps.apps : botAppsFrom(bot, { services: {}, authoritative: true }, new Map(), apps.email).apps), [adds, apps.apps, apps.email, bot]);
  const appOf = useCallback((slug: string): BotApp => listed.find((app) => sameApp(app.slug, slug))
    ?? { slug, label: slug.charAt(0).toUpperCase() + slug.slice(1), blurb: "", card: { logo: null, domain: null, label: slug }, scope: botAppScope(bot, slug) }, [listed, bot]);
  const nameOf = useCallback((item: StudioItem) => (item.family === "app" ? appOf(item.name).label : item.name), [appOf]);
  const changes = useItemChanges({ hold, nameOf });

  const read = useMemo(() => itemsOf(view, node, "tools"), [view, node]);
  // Until the items come, an app of the group would show as the bot's own, and "use all" would not say what it gives back.
  const waiting = waitingOf(view, node, "tools"), missing = missingOf(view, "tools") || (waiting && stale);
  // Email and an app of the person's own are not the company's to release, so the reading does not name them.
  const mayChoose = (on: boolean) => {
    const reason = !edits ? "manages-bot" : !connectedAppsEnabled ? "apps-off" : on || opens ? undefined : "connectors.manage";
    return { op: "set_bot_app", allowed: reason === undefined, ...(reason && { reason }) };
  };
  const others = listed.filter((app) => !withheld("app", app.slug) && !read.some((item) => item.family === "app" && sameApp(item.name, app.slug))).map((app): StudioItem => ({
    id: `${node}/app/${app.slug}`, holder: node, family: "app", name: app.slug, meaning: "assigned", origin: { kind: "own" }, ...(app.scope === null ? { state: "off" } : {}),
    can: [mayChoose(app.scope !== null)],
  }));
  const servers = every ? mcpServersOfBot(every, bot.id) : [], items = [...others, ...read].toSorted((one, other) => one.family.localeCompare(other.family) || nameOf(one).localeCompare(nameOf(other)));
  const kept = [...listed.filter((app) => withheld("app", app.slug)).map((app) => app.label), ...servers.filter((server) => server.bot !== bot.id && withheld("mcp", server.name)).map((server) => server.name)];

  const noteOf = (item: StudioItem): ReactNode => {
    if (item.family === "app") return isOut(item) || !connectedAppsEnabled ? null : appLimitsText(bot, appOf(item.name)) || null;
    if (item.state === "disabled") return t("botAccess.mcpDisabled");
    if (servers.find((server) => server.name === item.name)?.offFor?.includes(bot.id)) return t("mcp.offFor", { bots: bot.name });
    return typeof use === "object" ? usageLine(use.mcpCalls[item.name] ?? 0, use.since) : null;
  };
  /** An app that is on and gives nothing until somebody picks its accounts asks for them right here. */
  const accountsOf = (item: StudioItem): ReactNode => {
    const app = item.family === "app" && !isOut(item) && connectedAppsEnabled ? appOf(item.name) : null;
    if (!app || !appNeedsAccounts(bot, app)) return null;
    const ids = picked?.slug === app.slug ? picked.ids : [], at = `accounts:${app.slug}`;
    return <div className="mt-2 flex flex-col items-start gap-2">
      <AccountChoice app={app.label} accounts={app.company ?? []} value={ids} onChange={(next) => setPicked({ slug: app.slug, ids: next })} />
      <button type="button" className={`${small} ui-button-primary`} disabled={!ids.length || field.saving(at)}
        onClick={() => void field.save(appSwitchPatch(bot, apps.connectedSlugs, app.slug, true, ids), { at, said: t("studio.tools.changed", { app: app.label }) }).then((saved) => { if (saved) setPicked(null); })}>{t("apps.useAccounts")}</button>
    </div>;
  };

  const list = Array.isArray(bot.mcpServers), returning = read.filter((item) => item.family === "mcp" && item.state !== "disabled" && isOut(item));
  const preview: StudioPreview = { mark: "", confirm: true, lines: [t("studio.tools.useAllLater")], shown: [], gains: returning.map((item) => ({ family: "mcp", meaning: "granted", text: item.name })), losses: [], hidden: false, undoable: true };
  const useAll = () => void field.save({ mcpServers: null }, { at: "all", said: t("studio.tools.useAllDone") }).then(() => setAsked(null));
  // Who may not switch them on again is told so before, since the server would refuse the undo.
  const off: StudioPreview = { mark: "", confirm: true, lines: [t("studio.tools.appsOffLater")], shown: [], gains: [], losses: [], hidden: false, undoable: false };
  const switchApps = () => void field.save({ composio: !connectedAppsEnabled }, { at: "apps", absent: { composio: true }, said: t(connectedAppsEnabled ? "studio.tools.appsOff" : "studio.tools.appsOn"), final: !opens }).then(() => setAsked(null));
  const why = !edits ? "manages-bot" : !connectedAppsEnabled && !opens ? "connectors.manage" : null;
  const cannot = !connectedAppsConfigured && adds ? t("botAccess.apps.connectFirst") : !canUseConnectedApps ? t("botAccess.apps.modelUnsupportedShort") : null;
  const app = opened === null ? null : appOf(opened);

  return <>
    <div data-tools-apps="" className="border-b border-hairline px-3 py-2.5">
      <div className="flex min-h-8 items-center gap-3">
        <div className="min-w-0 flex-1">
          <span className="block text-[13px] font-medium leading-[18px]">{t("botAccess.apps.title")}</span>
          {cannot && <span className="block text-[12px] leading-4 text-ink-secondary">{cannot}</span>}
          {why && <span className="mt-0.5 flex items-start gap-1.5 text-[12px] leading-4 text-ink-secondary"><Ban size={12} aria-hidden className="mt-0.5 shrink-0" />{reasonText(why)}</span>}
        </div>
        {why ? <span className="shrink-0 text-[12px] leading-4 text-ink-secondary">{t(connectedAppsEnabled ? "botPanel.on" : "botPanel.off")}</span> : <Switch compact checked={connectedAppsEnabled} disabled={!connectedAppsEnabled && cannot !== null} aria-disabled={field.saving("apps") || undefined} aria-label={t("botAccess.apps.allow")} className="touch:before:absolute touch:before:-inset-3"
          onClick={() => { if (opens) switchApps(); else setAsked("off"); }} />}
      </div>
      {asked === "off" && connectedAppsEnabled && !why && <InlinePreview title={t("studio.tools.appsOffAsk")} preview={off} sending={field.saving("apps")} onApply={switchApps} onCancel={() => setAsked(null)} />}
      {edits && !opens && <p className="mt-1 text-[12px] leading-4 text-ink-secondary">{t("studio.tools.onlyLess")}</p>}
      {field.below("apps")}
      <div className="mt-1 flex min-h-8 items-center gap-3 text-[12px] leading-4 text-ink-secondary">
        <span className="min-w-0 flex-1">{t(list ? "studio.tools.list" : "studio.tools.all")}</span>
        {list && edits && opens && asked !== "all" && !waiting && <button type="button" className={small} onClick={() => setAsked("all")}>{t("studio.tools.useAll")}</button>}
      </div>
      {asked === "all" && list && !waiting && <InlinePreview title={t("studio.tools.useAllAsk")} preview={preview} sending={field.saving("all")} onApply={useAll} onCancel={() => setAsked(null)} />}
      {field.below("all")}
      <ToolBudgetLine botId={bot.id} busy={Boolean(bot.busy)} />
      {bot.busy && <p className="mt-2 text-[12px] leading-4 text-ink-secondary">{t("botAccess.nextTurn")}</p>}
    </div>
    <CapabilityRows bot={bot.id} node={node} view={view} hold={hold} />
    {missing && <LoadFailed text={t("studio.missing")} onRetry={reload} className="border-b border-hairline p-3" />}
    {waiting && !missing && <Loading data-studio-waiting="" className="p-3" />}
    {!waiting && <ul className="divide-y divide-hairline">
      {items.map((item) => {
        const { onBlock, busy, below } = changes(item), slug = item.family === "app" ? appOf(item.name).slug : null, at = `accounts:${slug}`;
        const place = give?.keyOf(item.id);
        return <ItemRow key={item.id} tool={place} item={slug === null ? item : { ...item, name: nameOf(item) }} from={view.nodes.find(({ id }) => id === item.origin.from)?.name} note={noteOf(item)} busy={busy}
          onBlock={item.state === "disabled" || !onBlock ? undefined : (blocked) => { field.clear(at); onBlock(blocked); }} onOpen={edits && slug !== null && !isOut(item) && connectedAppsEnabled ? () => setOpened(slug) : undefined}
          below={<>{field.below(at) ?? below}{accountsOf(item)}{place && <button type="button" data-studio-give="" aria-haspopup="menu" className={`${small} mt-2`} onClick={(event) => give!.open(place, event.currentTarget)}>{t("studio.release.menu")}</button>}</>} />;
      })}
      {kept.map((name) => <li key={`kept:${name}`} data-studio-withheld className="flex min-h-12 items-center gap-3 px-3 py-2 text-[13px] text-ink-secondary">
        <span title={name} className="min-w-0 flex-1 truncate"><bdi>{name}</bdi></span><span className="shrink-0 text-[12px]"><WithheldHint /></span>
      </li>)}
    </ul>}
    {!items.length && !kept.length && !waiting && !missing && <p className="p-3 text-[13px] text-ink-secondary">{t("studio.tools.none")}</p>}
    {adds && <div className="flex flex-wrap gap-2 border-t border-hairline p-3">
      {connectedAppsConfigured && connectedAppsEnabled && <button type="button" className={small} onClick={() => connectAppFromBot(dispatch, bot.id)}><Plus size={14} aria-hidden />{t("botAccess.connectApp")}</button>}
      <button type="button" className={small} onClick={() => dispatch({ type: "togglePlugins", open: true, surface: "mcp" })}><Plus size={14} aria-hidden />{t("botAccess.mcpAdd")}</button>
    </div>}
    {app && <AppModal bot={bot} app={app} apps={apps} field={field} onClose={() => setOpened(null)} />}
  </>;
}

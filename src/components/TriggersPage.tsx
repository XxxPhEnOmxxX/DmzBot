import { useEffect, useMemo, useRef, useState } from "react";
import { askMandate } from "@/components/mandate/MandateDialog";
import { Pause, Play, Plus, Search, Zap } from "lucide-react";

import { automationsFrom, automationSentence, automationStatus, orderAutomations, runAwaitingAnswer, runLine, statusLine, type Automation } from "@/lib/automations";
import { useWaiting } from "@/lib/automation-activity";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { isRoutineProblemRun } from "@/lib/routines";
import { saveWebhookCredential, webhookCredentialStore } from "@/lib/webhook-credentials";
import type { ChannelTarget, ChannelView } from "../../shared/event-channel-view";
import { channelWho } from "@/lib/event-channels";
import { useAdvancedMode } from "@/lib/interface-mode";
import { type Bot, api } from "@/state/store";
import { useCan } from "@/lib/use-permission";
import { useReloadRoutines, useReloadWebhooks } from "@/state/reload-routines";
import { LoadFailed, Loading } from "./LoadFailed";
import { useEventChannels } from "@/state/event-channels";
import { useBotsApartFromTurns } from "@/state/apart-from-turns";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { channelAutomations, loadChannelTriggers, mayFlip, useChannelTriggers } from "@/lib/channel-triggers";
import { useAppTriggers } from "@/lib/app-triggers";
import { useMinuteTick } from "@/lib/minute-tick";
import { groupNameOf, useGroupNames } from "@/state/group-names";
import { AppEventEditor } from "./automations/AppEventEditor";
import { type AutomationActions, SET_ALL_BUSY, useAllAutomationActions } from "./automations/app-actions";
import { AutomationPanel } from "./automations/AutomationPanel";
import { AutomationsCalendar } from "./automations/AutomationsCalendar";
import { LimitWarnings } from "./automations/LimitWarnings";
import { NewAutomation, type SetUpKind } from "./automations/NewAutomation";
import { groupByBot, matchesSearch } from "./automations/list-groups";
import { FixButton, StatusMark } from "./automations/parts";
import { usePausedByAll } from "./automations/paused-by-all";
import { FlowEditor } from "./event-channels/FlowEditor";
import { ChannelPanel } from "./event-channels/ChannelPanel";
import { ChannelsSection } from "./event-channels/ChannelsSection";
import { ExternalAgentsMine } from "./mandate/ExternalAgentsMine";
import { RoutineEditor } from "./RoutineCalendarPage";
import { Select } from "./Select";
import { GroupFilterSelect } from "./GroupFilterSelect";
import { useGroupFilter } from "@/lib/use-group-filter";
import { NO_GROUP } from "@/lib/group-filter";
import { Switch } from "./SettingsPrimitives";
import { TOOL_PAGE_TITLE, ToolPage, ToolPageActions, ToolPageHeader, useBackFocus } from "./ToolPageShell";
import { UndoToast, useUndoToast } from "./UndoToast";
import { WebhookEditor } from "./WebhookTrigger";
import { schedulableBots, wirableBots } from "@/state/team-people";

/** The bot filter earns its place only on a long list shared by several bots; the search box only on a long list. */
const FILTER_FROM = 9;
const NO_BOTS: Bot[] = [];

/** Automations: every schedule and every "when another app sends something", each as one plain sentence. */
export function TriggersPage({ onBack, onOpenRoom }: { onBack: () => void; onOpenRoom: (id: string) => void }) {
  const state = useStoreSelector((s) => ({
    routinesFocus: s.routinesFocus, routines: s.routines, webhooks: s.webhooks, routineRuns: s.routineRuns,
    routinesUnreadable: s.config?.routinesUnreadable, routinesLoadState: s.routinesLoadState, webhooksLoadState: s.webhooksLoadState, hydrated: s.hydrated,
  }), sameFields), bots = useBotsApartFromTurns(), dispatch = useStoreDispatch();
  const actions = useAllAutomationActions();
  const reloadRoutines = useReloadRoutines(), reloadWebhooks = useReloadWebhooks();
  const minute = useMinuteTick();
  const appTriggers = useAppTriggers();
  const channelTriggers = useChannelTriggers();
  const backButtonRef = useBackFocus();
  const focus = state.routinesFocus;
  const view = focus?.view === "calendar" ? "calendar" : "list";
  const [openId, setOpenId] = useState<string | null>(focus?.section !== "logs" ? focus?.routineId ?? null : null);
  const [botFilter, setBotFilter] = useState(focus?.botId ?? "all");
  const [search, setSearch] = useState("");
  const [newText, setNewText] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ kind: SetUpKind; id?: string; botId?: string } | null>(null);
  const visibleBots = bots.filter((bot) => !bot.hidden);
  // An editor reads each bot's threads, so while one is open the page follows every change to the bots.
  const editorBots = useStoreSelector((s) => editing ? s.bots : NO_BOTS).filter((bot) => !bot.hidden);
  const botName = (botId: string) => bots.find((bot) => bot.id === botId)?.name ?? t("routines.unavailableBot");
  // A bot of the channel this person does not see is there all the same: "unavailable" would be wrong.
  const channelBotName = (id: string) => bots.find((bot) => bot.id === id)?.name ?? t("eventChannels.edit.otherBot");
  useGroupNames(bots);
  const botGroup = (botId: string) => groupNameOf(bots.find((bot) => bot.id === botId) ?? {});

  useEffect(() => {
    setBotFilter(focus?.botId ?? "all");
    // "Open" from a chat card or a notice names the automation: open its panel.
    if (focus?.routineId && focus.section !== "logs") setOpenId(focus.routineId);
  }, [focus]);

  const all = useMemo(() => [...automationsFrom({ routines: state.routines, webhooks: state.webhooks, appTriggers: appTriggers.triggers, appService: appTriggers.service, runs: state.routineRuns, bots }),
    ...channelAutomations(channelTriggers.channels, state.routineRuns).filter(({ botId }) => bots.some((bot) => bot.id === botId))],
    [state.routines, state.webhooks, appTriggers.triggers, appTriggers.service, state.routineRuns, bots, channelTriggers.channels]);
  // Nothing tells the page of a trigger changed elsewhere.
  useEffect(() => { void loadChannelTriggers(); }, [minute, state.routineRuns]);
  const group = useGroupFilter(bots), inGroup = (botId: string) => !group.within || group.within(botId);
  useEffect(() => {
    if (!group.gone) return;
    group.choose("all");
    setBotFilter("all");
  }, [group.gone, group.choose]);
  const shownBots = visibleBots.filter((bot) => inGroup(bot.id));
  const showFilter = all.length >= FILTER_FROM && new Set(all.map((automation) => automation.botId)).size > 1;
  const showSearch = all.length >= FILTER_FROM;
  const query = showSearch ? search.trim() : "";
  const sentenceOf = (automation: Automation) => automationSentence(automation, botName(automation.botId));
  const waiting = useWaiting([state.routines, state.webhooks, state.routineRuns, appTriggers.triggers, minute]);
  // Only what waits for an answer of this person: their waits of a mandate, and their runs that asked something.
  const needsMe = all.filter((automation) => (waiting[automation.id]?.mine ?? 0) > 0 || Boolean(runAwaitingAnswer(automation.runs)));
  const [onlyMine, setOnlyMine] = useState(false);
  const needing = onlyMine && needsMe.length ? new Set(needsMe.map((automation) => automation.id)) : null;
  const listed = orderAutomations(all.filter((automation) => (!needing || needing.has(automation.id)) && inGroup(automation.botId) && (!showFilter || botFilter === "all" || automation.botId === botFilter)
    && matchesSearch(query, automation.name, sentenceOf(automation), botName(automation.botId))));
  const webhooksFailed = state.webhooksLoadState === "error", webhooksUnread = webhooksFailed || state.webhooksLoadState === "loading";
  const emptyShown = view === "list" && listed.length === 0 && !query && !state.routinesUnreadable && (all.length > 0 || (state.routinesLoadState === "ready" && state.hydrated && !webhooksUnread));
  const routinesFailed = state.routinesLoadState === "error" && !state.routinesUnreadable;
  const readFailed = routinesFailed || webhooksFailed || channelTriggers.failed;
  const pending = all.length === 0 && !state.routinesUnreadable && !readFailed && (state.routinesLoadState === "loading" || state.webhooksLoadState === "loading" || !state.hydrated);
  const groups = groupByBot(listed, botName);
  const open = all.find((automation) => automation.id === openId) ?? null;
  const entry = useEventChannels(view === "list"), advanced = useAdvancedMode();
  const wakes = (channel: ChannelView, chosen: (botId: string) => boolean) => channel.slots.some(({ bots: ids, unit }) => ids?.some(chosen) || (unit !== undefined && visibleBots.some((bot) => bot.unitId === unit && chosen(bot.id))));
  const channels = entry.channels.filter((channel) => (!group.within || wakes(channel, group.within)) && (!showFilter || botFilter === "all" || wakes(channel, (id) => id === botFilter))
    && matchesSearch(query, channel.name, channelWho(channel, channelBotName), ""));
  const openChannel = view === "list" ? entry.channels.find(({ id }) => id === openId) ?? null : null;
  const mayCreate = useCan("webhooks.create") === true, [flow, setFlow] = useState<{ channel: string | null; created?: boolean; testing?: boolean } | null>(null);
  const [asked, setAsked] = useState<{ id: string; to: ChannelTarget } | null>(null);
  const switchChannel = async ({ id, name, state: now, wasOn, revision }: ChannelView) => {
    const to = now !== "paused" ? "paused" : wasOn ? "on" : "watching";
    if (to !== "paused" && !(await askMandate(id, name))) return;
    // The panel asks again, and shows what the server answers: something to confirm, or what is missing.
    try { await api(`/api/event-channels/${id}/state`, { method: "POST", body: JSON.stringify({ to, revision }) }); }
    catch { setOpenId(id); setAsked({ id, to }); }
    await entry.reload();
  };
  const setAll = usePauseAll(view === "list" ? listed : [], all, JSON.stringify([group.value, showFilter ? botFilter : "all", query]), actions);

  const editRoutine = editing?.kind === "schedule" ? state.routines.find((routine) => routine.id === editing.id) : undefined;
  const editWebhook = editing?.kind === "webhook" ? state.webhooks.find((webhook) => webhook.id === editing.id) : undefined;
  const editApp = editing?.kind === "app" ? appTriggers.triggers.find((trigger) => trigger.id === editing.id) : undefined;

  if (flow) return (
    <FlowEditor key={flow.channel ?? "new"} channel={flow.channel} created={flow.created} testing={flow.testing} bots={visibleBots.map(({ id, name, defaultBot }) => ({ id, name, ...(defaultBot?.person ? { personal: true } : {}) }))} groups={entry.groups} onClose={() => setFlow(null)}
      onSaved={({ id }, testing) => { setOpenId(id); if (flow.channel === null) setFlow({ channel: id, created: true, testing }); void entry.reload(); }} />
  );
  return (
    <ToolPage>
      <ToolPageHeader backLabel={t("automations.back")} onBack={onBack} backRef={backButtonRef} besideSidebar={view === "list"} leavesPage={view === "list"}>
          <h1 data-tour="automations-page" className={TOOL_PAGE_TITLE}>{t("automations.title")}</h1>
          <ToolPageActions>
            <GroupFilterSelect options={group.options} value={group.value} label={t("automations.allGroups")} className="max-w-[180px]" onChange={(value) => { group.choose(value); setBotFilter("all"); }} />
            {showFilter && view === "list" && (
              <Select size="sm" aria-label={t("automations.allBots")} value={botFilter} onChange={(event) => setBotFilter(event.target.value)} className="max-w-[180px]">
                <option value="all">{t("automations.allBots")}</option>
                {shownBots.map((bot) => <option key={bot.id} value={bot.id}>{bot.name}</option>)}
              </Select>
            )}
            {view === "list" && needsMe.length > 0 && (
              <button type="button" className="ui-button ui-button-sm" aria-pressed={needing !== null} data-automations-needs-me="" onClick={() => setOnlyMine((only) => !only)}>
                {t("automations.needsMe", { count: needsMe.length })}
              </button>
            )}
            {setAll.offer && (
              <button type="button" className="ui-button ui-button-sm" data-automations-set-all="" disabled={actions.busy !== null} onClick={() => void setAll.run()}>
                {setAll.offer === "pause" ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
                {t(setAll.offer === "pause" ? "automations.pauseAll" : "automations.resumeAll")}
              </button>
            )}
            <div role="group" aria-label={t("automations.view")} className="flex items-center rounded-lg border border-hairline/50 bg-panel p-0.5">
              {(["list", "calendar"] as const).map((option) => (
                <button key={option} type="button" aria-pressed={view === option} onClick={() => dispatch({ type: "showRoutines", view: option, botId: botFilter === "all" ? undefined : botFilter })}
                  className={cn("rounded-md px-3 py-1 text-[13px] font-medium", view === option ? "bg-raised text-ink shadow-sm" : "text-ink-secondary hover:text-ink")}>
                  {option === "list" ? t("automations.list") : t("automations.calendar")}
                </button>
              ))}
            </div>
            {!emptyShown && <button type="button" data-automations-new onClick={() => setNewText("")} className="flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-[13px] font-semibold text-accent-ink hover:brightness-110"><Plus size={15} aria-hidden="true" />{t("automations.new")}</button>}
          </ToolPageActions>
      </ToolPageHeader>

      <div className="relative flex min-h-0 flex-1">
        {view === "calendar" ? <AutomationsCalendar botFilter={botFilter} within={group.within} selectedAutomationId={openId} onOpenAutomation={setOpenId} onOpenRoom={onOpenRoom} /> : (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto w-full max-w-3xl p-4 sm:p-6">
              <LimitWarnings botFilter={showFilter ? botFilter : "all"} />
              {state.routinesUnreadable && <div role="alert" className="mb-4 rounded-lg bg-danger/10 p-3 text-[12px] leading-relaxed text-danger" data-routines-unreadable="">{t("routines.unreadable")}</div>}
              {readFailed && <LoadFailed text={routinesFailed ? t("routines.loadError") : undefined} onRetry={() => { if (routinesFailed) reloadRoutines(); if (webhooksFailed) reloadWebhooks(); if (channelTriggers.failed) void loadChannelTriggers(); }} className="mb-4 rounded-lg bg-danger/10 p-3" />}
              {pending ? <Loading data-automations-loading="" className="px-1 py-6 text-center" />
              : readFailed && all.length === 0 ? null
              : all.length === 0 && !state.routinesUnreadable ? (
                <section data-automations-empty="" aria-label={t("automations.empty.title")} className="px-6 py-16 text-center">
                  <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-2xl bg-accent/10 text-accent"><Zap size={22} /></div>
                  <h2 className="text-[17px] font-semibold text-ink">{t("automations.empty.title")}</h2>
                  <button type="button" onClick={() => setNewText(t("automations.empty.example"))} className="mt-3 text-[14px] text-accent-text underline-offset-2 hover:underline">{t("automations.empty.try")}</button>
                  <div><button type="button" onClick={() => setNewText("")} className="mt-6 inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-[13px] font-medium text-accent-ink hover:brightness-110"><Plus size={15} />{t("automations.new")}</button></div>
                </section>
              ) : listed.length === 0 && !query ? (
                <section data-automations-filter-empty aria-label={t("automations.empty.title")} className="rounded-2xl border border-dashed border-hairline/60 px-6 py-12 text-center">
                  <p className="text-[14px] font-medium text-ink">
                    {group.label && group.value !== NO_GROUP ? t("automations.groupEmpty", { group: group.label }) : t("automations.filterEmpty")}
                  </p>
                  <button type="button" onClick={() => setNewText("")} className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-[13px] font-medium text-accent-ink hover:brightness-110"><Plus size={15} />{t("automations.new")}</button>
                </section>
              ) : (
                <>
                {showSearch && <label className="mb-3 flex h-9 items-center gap-2 rounded-lg bg-ink/[0.045] px-3 ring-[0.5px] ring-ink/[0.12] focus-within:ring-ink/30">
                  <Search size={14} aria-hidden="true" className="shrink-0 text-ink-tertiary" />
                  <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("automations.search")} aria-label={t("automations.search")} data-automations-search=""
                    className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-tertiary" />
                </label>}
                {showSearch && <div aria-live="polite">{listed.length === 0 && query && channels.length === 0 && <p className="px-1 py-6 text-center text-[13px] text-ink-secondary" data-automations-no-match="">{t("automations.searchEmpty", { query })}</p>}</div>}
                {groups.map((group) => (
                <section key={group.botId} data-automation-group={group.botId} className="mt-5 first-of-type:mt-0">
                {groups.length > 1 && <h2 className="mb-2 px-1 text-[13px] font-semibold text-ink-secondary">{group.name} <span className="font-normal text-ink-tertiary">· {group.automations.length}</span></h2>}
                <ul aria-label={groups.length > 1 ? group.name : t("automations.title")} className="divide-y divide-hairline/30 overflow-hidden rounded-2xl border border-hairline/40 bg-card">
                  {group.automations.map((automation) => {
                    const status = automationStatus(automation);
                    const name = automation.name.trim();
                    const unseenProblem = automation.runs.find((run) => isRoutineProblemRun(run) && !run.seenAt);
                    const problemLine = unseenProblem && runLine(unseenProblem);
                    const group = botGroup(automation.botId);
                    return (
                      <li key={automation.id} data-automation={automation.id} data-automation-status={status.state} className={cn("relative flex items-start gap-3 px-4 py-3.5", openId === automation.id && "bg-raised/60")}>
                        <StatusMark status={status} className="mt-[5px]" />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <button type="button" onClick={() => setOpenId(automation.id)} className="block text-left text-[15px] font-medium leading-snug text-ink after:absolute after:inset-0 hover:text-accent-text">{name || sentenceOf(automation)}</button>
                            {group && <span data-automation-bot-group={group} className="ui-chip border border-hairline text-ink-secondary">{group}</span>}
                          </div>
                          {name && <div className="mt-0.5 text-[13px] text-ink">{sentenceOf(automation)}</div>}
                          {automation.channelTrigger && automation.authorName && <div className="mt-0.5 text-[13px] text-ink-secondary">{t("automations.channel.responsible", { name: automation.authorName })}</div>}
                          {automation.channelTrigger?.view.hiddenResponsible && <div className="mt-0.5 text-[13px] text-ink-secondary">{t("automations.channel.responsibleAPerson")}</div>}
                          {status.state === "needs-you"
                            ? <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[13px] text-warning">{t("automations.needsYou", { reason: status.reason ?? "" })}<FixButton automation={automation} status={status} actions={actions} onEdit={() => automation.kind !== "channel" && setEditing({ kind: automation.kind, id: automation.id })} className="relative z-10" /></div>
                            : <div className="mt-0.5 text-[13px] text-ink-secondary">{statusLine(automation)}</div>}
                          {automation.unconfirmed && <div className="mt-1 text-[13px] font-medium text-warning" data-automation-unconfirmed="">{t("automations.unconfirmed.short")}</div>}
                          {!!waiting[automation.id]?.mine && <div className="mt-1 text-[13px] font-medium text-warning" data-automation-waiting="">{t(waiting[automation.id]!.mine === 1 ? "automations.waitingYou.one" : "automations.waitingYou.other", { count: waiting[automation.id]!.mine })}</div>}
                          {problemLine && <button type="button" onClick={() => setOpenId(automation.id)} className="mt-1 flex items-baseline gap-2 text-left text-[13px] text-danger">
                            <span aria-hidden="true" className="size-2 shrink-0 self-center rounded-full bg-danger" />
                            <span>{problemLine.when} {problemLine.mark} {problemLine.text}</span>
                          </button>}
                          {!!automation.noStartStreak && <div className="mt-1 text-[13px] text-warning" data-automation-no-start="">{t("routines.noStartStreak", { count: automation.noStartStreak })}</div>}
                          {!open && actions.error && actions.errorFor?.endsWith(`:${automation.id}`) && <p role="alert" className="mt-1 text-[12px] text-danger">{actions.error}</p>}
                        </div>
                        {status.state !== "done" && mayFlip(automation) && !(automation.contentHidden && automation.pausedReason) && <Switch checked={automation.enabled} disabled={actions.busy === `toggle:${automation.id}` || actions.busy === SET_ALL_BUSY} aria-label={t("automations.toggle", { name: automation.name })} onClick={() => { setAll.forget(automation.id); void actions.toggle(automation); }} className="relative z-10 mt-0.5 shrink-0" />}
                      </li>
                    );
                  })}
                </ul>
                </section>
                ))}
                </>
              )}
              {!open && actions.error && !listed.some((automation) => actions.errorFor?.endsWith(`:${automation.id}`)) && <p role="alert" className="mt-3 text-[12px] text-danger">{actions.error}</p>}
              <ChannelsSection channels={channels} status={entry.status} openId={openId} botName={channelBotName} onRetry={() => void entry.reload()} onOpen={setOpenId} onSwitch={(channel) => void switchChannel(channel)} onNew={mayCreate ? () => setFlow({ channel: null }) : undefined} onImported={({ id }) => { setOpenId(id); void entry.reload(); }} />
              <ExternalAgentsMine />
            </div>
          </div>
        )}
        {openChannel && (
          <div className="absolute inset-y-0 end-0 z-30 flex shadow-2xl lg:static lg:shadow-none">
            <ChannelPanel key={openChannel.id} channel={openChannel} advanced={advanced} mayExport={mayCreate} botName={channelBotName} asked={asked?.id === openChannel.id ? asked.to : null} onAsked={() => setAsked(null)}
              onChanged={() => void entry.reload()} onClose={() => setOpenId(null)} onFlow={() => setFlow({ channel: openChannel.id })} onOpenRequest={({ bot, thread }) => dispatch({ type: "switchTask", botId: bot, threadId: thread })} />
          </div>
        )}
        {open && (
          <div className="absolute inset-y-0 right-0 z-30 flex shadow-2xl lg:static lg:shadow-none">
            <AutomationPanel key={open.id} automation={open} sentence={sentenceOf(open)} actions={actions} onClose={() => setOpenId(null)} onDeleted={() => setOpenId(null)} onEdit={() => open.kind !== "channel" && setEditing({ kind: open.kind, id: open.id })} />
          </div>
        )}
      </div>

      {newText !== null && (
        <NewAutomation initialText={newText} preferredBotId={group.within ? shownBots[0]?.id : undefined} onClose={() => setNewText(null)} onSetUpYourself={(kind, botId) => { setNewText(null); setEditing({ kind, botId }); }} />
      )}
      {editing?.kind === "schedule" && (editRoutine || !editing.id) && <RoutineEditor routine={editRoutine} bots={schedulableBots(editorBots, null, editRoutine?.botId)} initialBotId={editing.botId} plain onClose={() => setEditing(null)} />}
      {editing?.kind === "webhook" && (editWebhook || !editing.id) && (
        <WebhookEditor webhook={editWebhook} bots={wirableBots(editorBots, editWebhook?.botId)} initialBotId={editing.botId} onClose={() => setEditing(null)} onCredential={(credential, id) => { saveWebhookCredential(webhookCredentialStore(), id, credential); setOpenId(id); }} />
      )}
      {editing?.kind === "app" && (editApp || !editing.id) && <AppEventEditor trigger={editApp} bots={wirableBots(editorBots, editApp?.botId)} initialBotId={editing.botId} onClose={() => setEditing(null)} onSaved={(trigger) => setOpenId(trigger.id)} />}
      <UndoToast toast={setAll.toast} onDone={setAll.hideToast} />
    </ToolPage>
  );
}

/** "Pause all" turns off every automation on in the list shown, with Undo; "Resume all" then turns back on only the
 * ones it turned off and that are still off. One the person switches by hand is theirs again. Shown for two or more
 * automations with a switch. */
function usePauseAll(listed: readonly Automation[], everyAutomation: readonly Automation[], list: string, actions: AutomationActions) {
  const [pausedByAll, remember] = usePausedByAll(list);
  const [toast, showToast] = useUndoToast();
  const latest = useRef({ everyAutomation, actions });
  latest.current = { everyAutomation, actions };
  const switchable = listed.filter((automation) => automationStatus(automation).state !== "done" && mayFlip(automation));
  const toResume = switchable.filter((automation) => !automation.enabled && !automation.pausedReason && pausedByAll.includes(automation.id));
  const toPause = switchable.filter((automation) => automation.enabled);
  const offer = switchable.length < 2 ? null : toResume.length ? "resume" : toPause.length ? "pause" : null;

  /** Turns back on those of `ids` still off, and keeps in the list's set only the ones that could not be. Looks them up
   * among all automations, so Undo still finds them after a search or filter change hid them from the list. */
  const resume = async (ids: readonly string[]) => {
    const off = latest.current.everyAutomation.filter((automation) => !automation.enabled && !automation.pausedReason && ids.includes(automation.id) && automationStatus(automation).state !== "done");
    const resumed = await latest.current.actions.setAllEnabled(off, true);
    remember(off.map((automation) => automation.id).filter((id) => !resumed.includes(id)));
  };
  const pause = async () => {
    const paused = await actions.setAllEnabled(toPause, false);
    if (!paused.length) return;
    remember(paused);
    showToast({
      text: paused.length === 1 ? t("automations.pausedAll.one") : t("automations.pausedAll.other", { count: paused.length }),
      undo: () => void resume(paused),
    });
  };
  return {
    offer,
    run: () => offer === "resume" ? resume(toResume.map((automation) => automation.id)) : pause(),
    forget: (id: string) => { if (pausedByAll.includes(id)) remember(pausedByAll.filter((kept) => kept !== id)); },
    toast,
    hideToast: () => showToast(null),
  };
}

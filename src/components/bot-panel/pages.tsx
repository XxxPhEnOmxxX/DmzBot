import { useState, type ReactNode } from "react";
import { Plus, Server, Users } from "lucide-react";

import { accountsFor, accountsGone, accountsGoneText, appSwitchPatch } from "@/lib/bot-app-access";
import { skillsLibraryEnabled } from "@/lib/feature-flags";
import { useFeature } from "@/lib/use-feature";
import { t } from "@/lib/i18n";
import { useBotResources } from "@/lib/resource-grants";
import { WithheldHint } from "../release/WithheldHint";
import { mcpServersForBot, mcpServersOfBot, mcpSwitch, useMcpServers } from "@/lib/mcp-servers";
import { MEMORY_INDEX, ownMemoryHistory, saveMemoryDoc } from "@/lib/memory";
import { openExternalLink } from "@/lib/app-links";
import type { Bot } from "@/state/store";
import { connectAppFromBot } from "../AppGrantPrompt";
import { AccountChoice } from "../AccountChoice";
import { ServiceIcon } from "../ServiceIcon";
import { BotLinksPage } from "../agent-links/AgentLinks";
import { useWorkingFolder } from "../bot-settings/WorkingFolder";
import { useBotEditor } from "../bot-settings/BotEditorContext";
import { OrgSkillsCard } from "../bot-settings/OrgSkillsCard";
import { SavedWorkflowsCard } from "../skill-burger/SavedWorkflowsCard";
import { isBurgerSource } from "../../../shared/skill-burger/saved";
import { SkillReviewDialog } from "../bot-settings/SkillReading";
import { canUseOnAllBots, onAllBots, skillSwitchOn, useManagedSkills, useSkillImport, type ManagedSkill } from "../bot-settings/use-managed-skills";
import { OnlyEditors } from "../bot-settings/OnlyEditors";
import { configHidden } from "@/lib/bot-config-seen";
import { useCan } from "@/lib/use-permission";
import { useBotApps, type BotApp } from "../bot-settings/useBotApps";
import type { useBotSettingsDerived } from "../bot-settings/useBotSettingsDerived";
import { ThreadsPage } from "./Conversations";
import { RoutinesPage } from "./Routines";
import { SettingsPage } from "./SettingsPage";
import { MemoryHistory } from "./MemoryHistory";
import { MemoryText } from "./MemoryText";
import type { SettingPopupId, SimplePageId } from "./page-registry";
import { BotSwitch, buttonCls, Card, ItemRow, LinkRow, NoteRow, RadioRow, RowIcon, rowCls, RowText, SwitchRow, TextRow, TrashButton } from "./rows";
import { useMemoryDoc } from "./use-memory-doc";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";

type Derived = ReturnType<typeof useBotSettingsDerived>;

export interface PageContext {
  bot: Bot;
  derived: Derived;
}

export const pageSurfaceCls = "flex flex-col gap-3";

const SKILLS_SITE = "https://skills.sh";

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export function AppsPage(props: PageContext) {
  return configHidden(props.bot) ? <OnlyEditors /> : <AppsList {...props} />;
}

function AppsList({ bot, derived }: PageContext) {
  const dispatch = useStoreDispatch();
  const apps = useBotApps(bot);
  const { servers: allServers, error: mcpError } = useMcpServers();
  const withheld = useBotResources(bot.id);
  const { patch, canUseConnectedApps } = derived;
  // The server lists the organization's apps and servers only to who manages them: for anyone else that is not a failure.
  const notManaged = useCan("connectors.manage") === false;
  const servers = allServers ? mcpServersOfBot(allServers, bot.id) : [];
  const mounted = new Set(mcpServersForBot(servers, bot.mcpServers, bot.id).map((server) => server.name));

  /** The app being switched on whose accounts are asked first, and those picked. */
  const [picking, setPicking] = useState<{ slug: string; ids: string[] } | null>(null);

  const save = (app: BotApp, on: boolean, accounts?: string[]) => {
    const next = appSwitchPatch(bot, apps.connectedSlugs, app.slug, on, accounts);
    if (Object.keys(next).length > 0) patch(next);
    setPicking(null);
  };
  const toggle = (app: BotApp) => {
    const { ask, use } = app.scope === null ? accountsFor(bot, app.slug, app.company) : {};
    if (!ask) return save(app, app.scope === null, use);
    setPicking(picking?.slug === app.slug ? null : { slug: app.slug, ids: [] });
  };
  const gone = (app: BotApp) => app.scope !== null && accountsGone(bot, app.slug, app.company);
  const pickedFor = (app: BotApp) => (picking?.slug === app.slug ? picking.ids : []);
  /** What the switch gives, where it is less than everything. */
  const limits = (app: BotApp): string => {
    if (gone(app)) return t(accountsGoneText(bot, app.slug), { name: bot.name });
    const ids = app.scope && bot.connectorScopes?.accounts?.[app.slug];
    if (ids && !ids.length) return t("apps.accountNone", { name: bot.name });
    return [
      ...(app.scope === "read" ? [t("botPanel.apps.onlyReads")] : []),
      ...(ids ? [t("botPanel.apps.inAccounts", { accounts: ids.map((id) => app.accounts?.find((one) => one.id === id)?.alias ?? id).join(", ") })] : []),
    ].join(" ");
  };
  const toggleServer = (name: string) => {
    if (bot.busy || mcpError) return;
    patch({ mcpServers: mcpSwitch(servers, bot.mcpServers, name) });
  };
  const note = !canUseConnectedApps
    ? t("botSettings.simple.appsCannot", { name: bot.name })
    : apps.phase === "loading"
      ? t("common.checking")
      : apps.phase === "unknown"
        ? t(notManaged ? "botSettings.appsNotManaged" : "botSettings.simple.appsUnknown")
        : apps.apps.length === 0
          ? t("botSettings.simple.appsNone")
          : null;

  return (
    <>
      <Card>
        {note && <NoteRow>{note}</NoteRow>}
        {canUseConnectedApps && apps.apps.map((app) => (
          <div key={app.slug} data-simple-app={app.slug} className={rowCls}>
            <ServiceIcon key={`${app.card.logo}:${app.card.domain}`} card={app.card} className="size-7 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[14px] font-medium text-ink">{app.label}</div>
              {withheld("app", app.slug)
                ? <div className="text-[12px] text-ink-secondary"><WithheldHint /></div>
                : limits(app) && <div data-app-limits className="text-[12px] text-ink-secondary">{limits(app)}</div>}
              {(gone(app) || (picking?.slug === app.slug && app.scope === null)) && <div className="mt-2 flex flex-col items-start gap-2">
                <AccountChoice app={app.label} accounts={app.company ?? []} value={pickedFor(app)} onChange={(ids) => setPicking({ slug: app.slug, ids })} />
                <button type="button" disabled={!pickedFor(app).length || Boolean(bot.busy)} onClick={() => save(app, true, pickedFor(app))} className="ui-button ui-button-sm ui-button-primary">{t("apps.useAccounts")}</button>
              </div>}
            </div>
            {!withheld("app", app.slug) && <BotSwitch
              color={bot.color}
              checked={app.scope !== null}
              aria-label={t("botSettings.simple.appToggle", { name: bot.name, app: app.label })}
              disabled={Boolean(bot.busy)}
              onClick={() => toggle(app)}
              className="disabled:cursor-not-allowed"
            />}
          </div>
        ))}
      </Card>
      {(servers.length > 0 || (mcpError && !notManaged)) && (
        <Card label={t("connectors.tab.mcp")}>
          {mcpError && !notManaged && <NoteRow>{t("botAccess.mcpRefreshError")}</NoteRow>}
          {servers.map((server) => {
            const kept = server.bot !== bot.id && withheld("mcp", server.name);
            return (
            <div key={server.name} data-simple-mcp={server.name} className={rowCls}>
              <RowIcon icon={Server} />
              <RowText
                title={<span className="block truncate">{server.name}</span>}
                hint={kept ? <WithheldHint /> : !server.enabled ? t("botAccess.mcpDisabled") : server.offFor?.includes(bot.id) ? t("mcp.offFor", { bots: bot.name }) : undefined}
              />
              {!kept && <BotSwitch
                color={bot.color}
                checked={mounted.has(server.name)}
                aria-label={t("botSettings.simple.appToggle", { name: bot.name, app: server.name })}
                disabled={!server.enabled || Boolean(bot.busy) || mcpError}
                onClick={() => toggleServer(server.name)}
                className="disabled:cursor-not-allowed"
              />}
            </div>
            );
          })}
        </Card>
      )}
      <Card>
        <LinkRow
          data-panel-link="add-app"
          icon={Plus}
          onClick={() => connectAppFromBot(dispatch, bot.id)}
        >
          {t("botPanel.apps.connectAnother")}
        </LinkRow>
      </Card>
    </>
  );
}

/** The bot's memory as plain text, saved as the person types: MEMORY.md, which loads in every conversation, and the
 * topic files. These notes are the person's own layer of the bot's memory. */
export function MemoryPage({ bot }: PageContext) {
  const memory = useMemoryDoc(bot);
  const memoryOn = bot.memoryEnabled !== false;
  if (!memoryOn) return <Card><NoteRow>{t("botPanel.library.memoryOff", { name: bot.name })}</NoteRow></Card>;
  if (memory.error) return <Card><NoteRow tone="warn">{t("botPanel.library.memoryError")}</NoteRow></Card>;
  const index = memory.docs?.find((doc) => doc.path === MEMORY_INDEX);
  if (!index) return <Card><NoteRow>{t("common.checking")}</NoteRow></Card>;
  const topics = memory.docs!.filter((doc) => doc.path !== MEMORY_INDEX);
  return (
    <div key={`${bot.id}:${bot.threadId}`} data-panel-memory="" className="flex flex-col gap-4 px-1 pt-2">
      <MemoryText attr="everywhere" label={t("memoryPage.everywhere")} doc={index} placeholder={t("memoryPage.empty")}
        save={(text, hash) => saveMemoryDoc(bot.id, MEMORY_INDEX, text, hash, true)} />
      {topics.map((doc) => (
        <MemoryText key={doc.path} attr={doc.path} label={doc.path.replace(/^memory\//, "").replace(/\.md$/, "")} doc={doc} placeholder={t("memoryPage.empty")}
          save={(text, hash) => saveMemoryDoc(bot.id, doc.path, text, hash, true)} />
      ))}
      <MemoryHistory base={ownMemoryHistory(bot.id)} botName={bot.name} label={t("memory.changes")} canChange onChanged={() => void memory.reload()} />
    </div>
  );
}

export function SkillsPage({ bot }: PageContext) {
  const { request: api } = useBotEditor();
  const state = useStoreSelector((s) => ({ config: s.config }), sameFields), dispatch = useStoreDispatch();
  const skills = useManagedSkills(bot);
  const { source, setSource, importing, imported, submit } = useSkillImport(bot.id, skills, t("botPanel.skills.importFailed"));
  const libraryOn = skillsLibraryEnabled(state.config), skillBurger = useFeature("skillBurger");
  const own = skills.skills.filter((skill) => skill.origin !== "project" && !isBurgerSource(skill.source));
  const project = skills.skills.filter((skill) => skill.origin === "project");

  const remove = async (skill: ManagedSkill) => {
    if (skills.working) return;
    if (!window.confirm(t(skill.origin === "library" ? "skills.unassignConfirm" : skill.allBots ? "skills.allBots.removeConfirm" : "botPanel.skills.removeConfirm", { name: skill.name }))) return;
    skills.setWorking(skill.name);
    skills.setError("");
    try {
      await api(`/api/bots/${bot.id}/skills/${encodeURIComponent(skill.name)}${skill.allBots ? "/all-bots" : ""}`, { method: "DELETE" });
      await skills.refresh();
    } catch (cause) {
      skills.setError(errorText(cause, t("botPanel.skills.removeFailed")));
    } finally {
      skills.setWorking("");
    }
  };
  const browse = () => {
    if (libraryOn) {
      dispatch({ type: "toggleSettings", open: false });
      dispatch({ type: "toggleAppSettings", open: true, section: "skills" });
      return;
    }
    void openExternalLink(SKILLS_SITE);
  };

  return (
    <>
      {skillBurger && <SavedWorkflowsCard botId={bot.id} threadId={bot.threadId} />}
      <Card>
        {skills.loading ? (
          <NoteRow>{t("skills.loading")}</NoteRow>
        ) : own.length === 0 ? (
          <NoteRow>{t("botSettings.simple.noSkills")}</NoteRow>
        ) : own.map((skill) => (
          <SwitchRow
            key={skill.name}
            data-panel-row={`skill:${skill.name}`}
            title={onAllBots(skill) ? <>{skill.name}<span data-panel-tag="all-bots" title={t("skills.allBots.tagHint")} className="ml-1.5 rounded bg-ink/[0.06] px-1.5 py-px align-[1px] text-[11px] font-normal text-ink-secondary">{t("skills.allBots.tag")}</span></> : skill.name}
            hint={skill.description || skill.source}
            label={t("botSettings.simple.skillToggle", { name: skill.name })}
            color={bot.color}
            checked={skillSwitchOn(skill)}
            disabled={Boolean(skills.working)}
            onChange={() => void skills.toggle(skill)}
            extra={skill.origin === "imported" || skill.origin === "native" ? undefined : <>
              {canUseOnAllBots(skill) && (
                <button type="button" data-panel-action={`all-bots-skill:${skill.name}`} aria-label={t("skills.allBots.useName", { name: skill.name })} title={t("skills.allBots.use")}
                  disabled={Boolean(skills.working)} onClick={() => void skills.putOnAllBots(skill)}
                  className="flex size-7 shrink-0 items-center justify-center rounded-lg text-ink-tertiary hover:bg-ink/[0.05] hover:text-ink disabled:cursor-not-allowed disabled:opacity-50">
                  <Users size={15} />
                </button>
              )}
              <TrashButton data-panel-action={`remove-skill:${skill.name}`} label={t("botPanel.skills.remove", { name: skill.name })} disabled={Boolean(skills.working)} onClick={() => void remove(skill)} />
            </>}
          />
        ))}
        {skills.note && <NoteRow>{skills.note}</NoteRow>}
        {skills.error && !skills.reviewing && <NoteRow tone="warn">{skills.error}</NoteRow>}
      </Card>
      {project.length > 0 && (
        <Card label={t("botPanel.skills.project")} anchor="project-skills">
          {project.map((skill) => (
            <ItemRow key={skill.name} data-panel-row={`project-skill:${skill.name}`} title={skill.name} hint={skill.description || skill.source} />
          ))}
        </Card>
      )}
      <OrgSkillsCard bot={bot} onAdded={() => void skills.refresh()} />
      <Card>
        <TextRow
          data-panel-form="skill-import"
          value={source}
          placeholder={t("botPanel.skills.importPlaceholder")}
          label={t("skills.import.label")}
          action={t(importing ? "skills.import.importing" : "common.add")}
          disabled={Boolean(importing)}
          onChange={setSource}
          onSubmit={() => void submit()}
        />
        {imported?.map((line) => <NoteRow key={line}>{line}</NoteRow>)}
        <LinkRow data-panel-link="browse-skills" onClick={browse}>{t("botPanel.skills.browse")}</LinkRow>
      </Card>
      {skills.reviewing && (
        <SkillReviewDialog
          skill={skills.reviewing.skill}
          text={skills.reviewing.text}
          error={skills.error}
          working={skills.working === skills.reviewing.skill.name}
          onCancel={() => skills.setReviewing(null)}
          onEnable={() => void skills.enableReviewed()}
        />
      )}
    </>
  );
}

export function FolderPage(props: PageContext) {
  return configHidden(props.bot) ? <OnlyEditors /> : <FolderChoice {...props} />;
}

function FolderChoice({ bot }: PageContext) {
  const { draft, setDraft, error, saving, save } = useWorkingFolder(bot);
  const [choosing, setChoosing] = useState(false);
  const chosen = Boolean(bot.cwd) || choosing;

  return (
    <>
      <Card>
        <RadioRow
          data-panel-choice="private"
          title={t("botPanel.folder.own")}
          hint={t("botPanel.folder.ownHint")}
          checked={!chosen}
          disabled={saving}
          onClick={() => {
            setChoosing(false);
            if (bot.cwd) void save(null);
          }}
        />
        <RadioRow
          data-panel-choice="pick"
          title={t("botPanel.folder.pick")}
          hint={t("botPanel.folder.pickHint")}
          checked={chosen}
          disabled={saving}
          onClick={() => { if (!bot.cwd) setChoosing(true); }}
        />
      </Card>
      {chosen && (
        <Card>
          <form
            data-panel-form="folder-path"
            className={rowCls}
            onSubmit={(event) => {
              event.preventDefault();
              const path = (draft ?? bot.cwd ?? "").trim();
              if (path) void save(path);
            }}
          >
            <input
              value={draft ?? bot.cwd ?? ""}
              placeholder={t("botAccess.folder.placeholder")}
              aria-label={t("botAccess.folder.title")}
              onChange={(event) => setDraft(event.target.value)}
              className="h-8 min-w-0 flex-1 rounded-lg border border-hairline bg-inset px-2.5 font-mono text-[13px] text-ink outline-none placeholder:text-ink-tertiary focus:border-accent-border"
            />
            <button type="submit" disabled={saving || draft === null} className={buttonCls}>{t("botAccess.folder.save")}</button>
          </form>
          {error && <NoteRow tone="warn">{error}</NoteRow>}
        </Card>
      )}
    </>
  );
}

export function PageBody({ page, popup = null, onPopup, addingRoutine, onAddingRoutine, ...context }: PageContext & {
  page: SimplePageId;
  popup?: SettingPopupId | null;
  onPopup?: (popup: SettingPopupId | null) => void;
  addingRoutine?: boolean;
  onAddingRoutine?: (open: boolean) => void;
}): ReactNode {
  switch (page) {
    case "settings":
      return <SettingsPage {...context} renderPage={(shown) => <PageBody page={shown} {...context} />} popup={popup} onPopup={onPopup} />;
    case "apps":
      return <AppsPage {...context} />;
    case "routines":
      return <RoutinesPage {...context} adding={addingRoutine} onAdding={onAddingRoutine} />;
    case "threads":
      return <ThreadsPage bot={context.bot} />;
    case "memory":
      return <MemoryPage {...context} />;
    case "skills":
      return <SkillsPage {...context} />;
    case "links":
      return <BotLinksPage bot={context.bot} />;
    case "folder":
      return <FolderPage {...context} />;

  }
}

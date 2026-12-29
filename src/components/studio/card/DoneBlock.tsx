import { useMemo, useState } from "react";
import { AppWindow, CircleAlert, FileText, Globe } from "lucide-react";
import type { BotOverview } from "@/lib/bot-overview-types";
import { useAdvancedMode } from "@/lib/interface-mode";
import { t } from "@/lib/i18n";
import { whenLabel } from "@/lib/schedule-label";
import { useCan } from "@/lib/use-permission";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { localizedTaskTitle } from "@/lib/task-title";
import { isArchived, orderedThreadList } from "../../SidebarThreadRow";
import { NewThreadButton, ThreadsPage } from "../../bot-panel/Conversations";
import { BotLibraries, LibraryFilter } from "../../bot-panel/AllBotsLibrary";
import { allLibraryItems, libraryItems } from "../../bot-panel/library-items";
import { useBotLibrary } from "../../bot-panel/use-bot-library";
import { HistorySection } from "../../bot-settings/HistorySection";
import { UsageSection } from "../../bot-settings/UsageSection";
import { useBotHistory } from "../../bot-settings/useBotOverview";
import { LoadFailed } from "../../LoadFailed";
import { NodeModal } from "../open/NodeModal";
import { CardBlock, CardRow } from "./CardRow";
import { useCard } from "./card-hold";

const NEWEST = 3;

export function DoneBlock({ overview }: { overview: BotOverview | null }) {
  const { bot, who } = useCard(), advanced = useAdvancedMode(), everyUse = useCan("usage.manage") === true, dispatch = useStoreDispatch();
  return <CardBlock id="done" title={t("studio.card.done")} rows={[
    who.talks && <ThreadsRow key="threads" />,
    <LibraryRow key="library" />,
    who.setsUp && <HistoryRow key="history" overview={overview} />,
    advanced && <CardRow key="usage" id="usage" label={t("usage.title")} onOpen={everyUse ? () => dispatch({ type: "toggleAppSettings", open: true, section: "usage" }) : undefined}>
      <div className="mt-1"><UsageSection bot={bot} bare /></div>
    </CardRow>,
  ]} />;
}

/** The conversations this person has with it: the newest by name, and all of them in the window. */
function ThreadsRow() {
  const { bot } = useCard(), [open, setOpen] = useState(false), label = t("botPanel.threads.title"), close = () => setOpen(false);
  const newest = orderedThreadList((bot.tasks ?? []).filter((task) => !task.routineRunId && !isArchived(task)))[0];
  return <>
    <CardRow id="threads" label={label} onRead={() => setOpen(true)} value={(newest && localizedTaskTitle(newest.title)) || t("task.newShort")} />
    {open && <NodeModal onClose={close} steps={[{ title: label, body: <>
      <div className="mb-2 flex justify-end"><NewThreadButton bot={bot} className="ui-button ui-button-sm" iconSize={14} onStarted={close} /></div>
      <ThreadsPage bot={bot} onOpened={close} />
    </> }]} />}
  </>;
}

/** The newest of what the bot made in the conversations this person reads; the window has all of it. */
function LibraryRow() {
  const { bot } = useCard(), { library, failed, retry } = useBotLibrary(bot), [open, setOpen] = useState(false), label = t("studio.card.library");
  const newest = useMemo(() => {
    const { pages, apps, shared } = allLibraryItems(bot, libraryItems(bot), library);
    return [
      ...pages.map(({ url, title, at }) => ({ key: url, name: title, at, Icon: Globe })), ...apps.map(({ messageId, title, at }) => ({ key: messageId, name: title, at, Icon: AppWindow })),
      ...shared.map(({ file, at }) => ({ key: file.path, name: file.name ?? file.path.split(/[\\/]/).at(-1)!, at, Icon: FileText })),
    ].toSorted((one, other) => other.at - one.at).slice(0, NEWEST);
  }, [bot, library]);
  return <>
    <CardRow id="library" label={label} onRead={() => setOpen(true)}>
      {newest.length > 0 && <ul className="mt-0.5">{newest.map(({ key, name, Icon }) => <li key={key} title={name} className="flex items-center gap-2 py-0.5 text-[13px] leading-[18px]"><Icon size={14} aria-hidden className="shrink-0 text-ink-secondary" /><span className="min-w-0 truncate"><bdi>{name}</bdi></span></li>)}</ul>}
      {failed ? <LoadFailed onRetry={retry} className="mt-1" /> : newest.length === 0 && <p className="mt-0.5 text-[13px] leading-[18px] text-ink-secondary">{t(library ? "botPanel.library.empty" : "common.loading")}</p>}
    </CardRow>
    {open && <LibraryWindow own={bot.id} title={label} onClose={() => setOpen(false)} />}
  </>;
}

function LibraryWindow({ own, title, onClose }: { own: string; title: string; onClose: () => void }) {
  const all = useStoreSelector((state) => state.bots), bots = useMemo(() => all.filter((bot) => !bot.hidden || bot.id === own), [all, own]);
  const [picked, setPicked] = useState(own), only = picked === "" || bots.some(({ id }) => id === picked) ? picked : own;
  return <NodeModal onClose={onClose} steps={[{ title, body: <>
    {bots.length > 1 && <div className="flex justify-end"><LibraryFilter bots={bots} only={only} onOnly={setPicked} /></div>}
    <BotLibraries bots={bots} only={only} onOpened={onClose} />
  </> }]} />;
}

function HistoryRow({ overview }: { overview: BotOverview | null }) {
  const [open, setOpen] = useState(false), recent = overview?.recent.slice(0, NEWEST), label = t("botSettings.sections.history");
  return <>
    <CardRow id="history" label={label} onRead={() => setOpen(true)}
      value={!recent ? t("common.loading") : recent.length ? recent.map(({ at, summary }) => `${whenLabel(at)} · ${summary}`).join("\n") : t("history.empty")} />
    {open && <HistoryWindow title={label} onClose={() => setOpen(false)} />}
  </>;
}

/** What changed in the bot. Putting its instructions back is asked in the same window. */
function HistoryWindow({ title, onClose }: { title: string; onClose: () => void }) {
  const { bot } = useCard(), [refused, setRefused] = useState<string | null>(null), history = useBotHistory(bot, true, setRefused);
  const { rows, error, rollingBack, rollbackTarget: asked, setRollbackTarget, rollback, requestRollback } = history;
  return <NodeModal onClose={onClose} onBack={() => setRollbackTarget(null)} steps={[
    { title, body: <>
      {refused && <p role="alert" className="mb-3 flex gap-2 text-[13px] leading-[18px]"><CircleAlert size={14} aria-hidden className="mt-0.5 shrink-0 text-warning" /><span className="min-w-0 break-words">{refused}</span></p>}
      {error && !rows ? <p role="alert" className="text-[13px] text-ink-secondary">{t("botSettings.historyFailed")}</p>
        : <HistorySection bot={bot} rows={rows} refreshError={error} rollingBack={rollingBack} onRollback={(id) => { setRefused(null); requestRollback(id); }} />}
    </> },
    ...(asked ? [{ title: t("botOverview.restoreSoul.title"), body: <p>{t("botOverview.restoreSoul.body")}</p>,
      foot: <button type="button" className="ui-button ui-button-primary" onClick={() => void rollback(asked)}>{t("botOverview.restoreSoul.confirm")}</button> }] : []),
  ]} />;
}

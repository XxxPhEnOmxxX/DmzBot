import { useCallback, useState, useSyncExternalStore, type ReactNode } from "react";
import { MoreHorizontal, Trash2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { useCopyFeedback } from "@/lib/copy-text";
import { capacityStatus, deleteMemoryDoc, formatBytes, markMemoryReviewed, topicFileName, type LendingReview, type MemoryCapacity } from "@/lib/memory";
import { localizedRelativeTime } from "@/lib/relative-time";
import { ApiError } from "@/state/api";
import type { Bot } from "@/state/store";
import { CopyFeedbackIcon } from "../../CopyFeedbackIcon";
import { LoadFailed, Loading } from "../../LoadFailed";
import { LendingReviewNotice } from "../../bot-settings/LendingReviewNotice";
import { useCardWho } from "../card/card-hold";
import { NodeMenu } from "../NodeMenu";
import { FieldNotice } from "../open/FieldNotice";
import { useOpenNode } from "../open/studio-config";
import { useBotField } from "../open/use-bot-field";
import { useNodeBot, useTurnsEnded, type NodeBody } from "./body";
import { MemoryChanges } from "./MemoryChanges";
import { MemoryCard, MemoryEditor } from "./MemoryEditor";
import { draftedThreads, draftedTopics, indexFile, keptField, logFile, threadFile, topicFile, typedField, useMemoryFiles, useThreadNotes, type MemoryFile } from "./memory-files";
import { MemorySwitch, MemoryUpkeep } from "./MemoryUpkeep";
import { OwnNotes } from "./OwnNotes";

/** What a bot remembers: whether it does, how that is kept in order, and every file of it. */
export function MemoryNode(props: NodeBody) {
  const bot = useNodeBot(props.bot);
  // What the bot has is not told to this person: nothing of its memory is drawn or asked for, only their own notes.
  if (bot && props.view.nodes.some(({ id, items }) => id === props.bot && items)) return <Theirs key={bot.id} bot={bot} />;
  return bot ? <Memory key={bot.id} {...props} own={bot} /> : <p className="p-3 text-[13px] text-ink-secondary">{t("studio.field.gone")}</p>;
}

function Theirs({ bot }: { bot: Bot }) {
  return bot.memoryEnabled === false ? <p className="p-3 text-[13px] text-ink-secondary">{t("studio.memory.off")}</p> : <OwnNotes bot={bot} alone />;
}

function Memory({ bot: node, view, hold, reload, chatOpen = false, own: bot }: NodeBody & { own: Bot }) {
  const { config } = useOpenNode(), { drafts } = config, who = useCardWho(bot), field = useBotField(bot.id, drafts), { save, saving, below } = field;
  const [round, setRound] = useState(0), changed = useCallback(() => setRound((now) => now + 1), []);
  const ended = useTurnsEnded(Boolean(bot.busy), reload), stamp = `${view.version}:${ended}:${round}`, on = bot.memoryEnabled !== false;
  const { value: overview, failed, again } = useMemoryFiles(bot.id, who.setsUp, stamp), notes = useThreadNotes(bot.id, bot.threadId, on && chatOpen && who.talks, `${stamp}:${Boolean(bot.busy)}`);
  const fields = useSyncExternalStore(drafts.subscribe, () => drafts.fields(node));
  const [reading, setReading] = useState<MemoryFile | null>(null), [editing, setEditing] = useState<MemoryFile | null>(null), [changes, setChanges] = useState(false);
  const [menu, setMenu] = useState<{ path: string; at: { left: number; top: number } } | null>(null), [said, setSaid] = useState<{ at: string; text: string; failed?: boolean } | null>(null), done = useCallback(() => setSaid(null), []);

  const remove = async (file: MemoryFile) => {
    if (!window.confirm(t("memory.confirmDelete", { name: file.name }))) return;
    setSaid(null);
    try {
      await deleteMemoryDoc(bot.id, file.path);
      drafts.clear(node, typedField(file)); drafts.clear(node, keptField(file));
      setReading((now) => (now?.path === file.path ? null : now));
      setSaid({ at: "files", text: t("studio.memory.deleted", { name: file.name }) });
      changed();
    } catch (cause) { setSaid({ at: file.path, text: cause instanceof Error ? cause.message : String(cause), failed: true }); }
  };
  const notice = (at: string): ReactNode => said?.at === at && <FieldNotice key={said.text} text={said.text} failed={said.failed} onDone={done} />;

  const rowOf = (file: MemoryFile) => {
    const { path, name, info } = file, draft = fields.includes(typedField(file)) || fields.includes(keptField(file)), opened = menu?.path === path;
    // One that is only a draft has nothing to be read yet.
    const open = () => { if (file.kind === "topic" && !info) setEditing(file); else setReading(file); };
    const about = [...(info ? [formatBytes(info.bytes), localizedRelativeTime(info.modifiedAt, activeLocale())] : []), ...(draft ? [t("studio.draft")] : [])].join(" · ");
    return <li key={path} data-memory-file={path} className="px-3 py-2">
      <div className="flex min-h-8 items-center gap-3">
        <div className="min-w-0 flex-1">
          <button type="button" title={name} onClick={open} className="block max-w-full truncate rounded-sm text-start text-[13px] leading-[18px] text-ink hover:underline touch:py-1.5"><bdi>{name}</bdi></button>
          {about && <span className="block text-[12px] leading-4 text-ink-secondary">{about}</span>}
        </div>
        {info && <button type="button" aria-haspopup="menu" aria-expanded={opened} aria-label={t("studio.actionsOf", { name })} title={t("studio.actionsOf", { name })}
          onClick={({ currentTarget }) => { const { left, bottom } = currentTarget.getBoundingClientRect(); setMenu({ path, at: { left, top: bottom + 4 } }); }}
          className="flex size-7 shrink-0 items-center justify-center rounded-md text-ink-secondary hover:bg-ink/[0.06] hover:text-ink touch:size-10"><MoreHorizontal size={16} aria-hidden /></button>}
        {opened && <NodeMenu at={menu.at} name={name} across={null} destinations={[]} actions={[{ icon: Trash2, label: t("memory.delete"), onClick: () => void remove(file) }]} onDrop={() => {}} onClose={() => setMenu(null)} />}
      </div>
      {notice(path)}
    </li>;
  };

  const written = notes.value && (notes.value.scoped || notes.value.text.trim()), unsaved = who.talks ? draftedThreads(fields) : [];
  const threads = [...new Set([...(written ? [bot.threadId] : []), ...unsaved])].map((id) => threadFile(id, id === bot.threadId ? undefined : bot.tasks?.find(({ threadId }) => threadId === id)?.title ?? t("studio.memory.otherThread")));
  const topics = overview?.topics.map((info) => topicFile(info.name, info)) ?? [], loose = draftedTopics(fields).filter((name) => !topics.some((topic) => topic.name === name)).map((name) => topicFile(name));
  return <>
    <MemorySwitch part="on" label={t("memory.title")} help={t(on ? "studio.memory.on" : "studio.memory.off")} on={on} why={who.setsUp ? undefined : "manages-bot"} held={bot.busy ? t("memory.busyHelp") : undefined} busy={saving("on")} below={below("on")}
      onChange={(memoryEnabled) => void save({ memoryEnabled }, { at: "on", said: t("common.saved"), absent: { memoryEnabled: true } })} />
    {overview?.lendingReview && <Lending bot={bot} review={overview.lendingReview} onChanged={changed} />}
    {overview && <Capacity index={overview.index} />}
    {on && <MemoryUpkeep bot={bot} setsUp={who.setsUp} field={field} hold={hold} stamp={stamp} onChanged={changed} />}
    {threads.length > 0 && <ul data-memory-part="thread" className="divide-y divide-hairline border-t border-hairline">{threads.map(rowOf)}</ul>}
    {notes.failed && <LoadFailed onRetry={notes.again} className="border-t border-hairline p-3" />}
    {who.setsUp && failed && <LoadFailed onRetry={again} className="border-t border-hairline p-3" />}
    {who.setsUp && !overview && !failed && <Loading className="border-t border-hairline p-3" />}
    {overview && <>
      <ul data-memory-part="files" className="divide-y divide-hairline border-t border-hairline">{[indexFile, ...topics, ...loose].map(rowOf)}</ul>
      {notice("files") && <div className="px-3 pb-2">{notice("files")}</div>}
      <NewTopic onNew={(name) => setEditing(topicFile(name))} />
      {overview.logs.length > 0 && <details data-memory-part="logs" className="border-t border-hairline">
        <summary className="cursor-pointer px-3 py-2 text-[13px] leading-[18px] touch:py-3">{t("memory.dailyLogs")} · {overview.logs.length}</summary>
        <p className="px-3 text-[12px] leading-4 text-ink-secondary">{t("memory.dailyLogsHint")}</p>
        <ul className="divide-y divide-hairline">{overview.logs.map((info) => rowOf(logFile(info)))}</ul>
      </details>}
      <div data-memory-part="changes" className="border-t border-hairline p-3"><button type="button" className="ui-button ui-button-sm" onClick={() => setChanges(true)}>{t("memory.changes")}</button></div>
      <Place path={overview.workspacePath} />
    </>}
    {on && <OwnNotes bot={bot} />}
    {reading && <MemoryCard key={reading.path} bot={bot} file={reading} stamp={stamp} onEdit={reading.kind === "log" ? undefined : () => setEditing(reading)} onClose={() => setReading((now) => (now === reading ? null : now))} />}
    {editing && <MemoryEditor key={editing.path} bot={bot} node={node} file={editing} stamp={stamp} onClose={() => setEditing(null)} onSaved={() => { setSaid({ at: editing.path, text: t("common.saved") }); changed(); }} />}
    {changes && <MemoryChanges bot={bot} onChanged={changed} onClose={() => setChanges(false)} />}
  </>;
}

/** How much of MEMORY.md each turn loads: a line, and what to do about it once some of it is left out. */
function Capacity({ index }: { index: MemoryCapacity }) {
  const { level, warning } = capacityStatus(index), used = { lines: index.lines, maxLines: index.maxLines, bytes: formatBytes(index.bytes), maxBytes: formatBytes(index.maxBytes) };
  return <div data-memory-part="capacity" title={t("memory.capacity.sentence", { ...used, maxLoaded: index.maxLines })} className={cn("px-3 pb-2 text-[12px] leading-4", level === "over" ? "text-danger" : level === "near" ? "text-warning" : "text-ink-secondary")}>
    MEMORY.md: {t("memory.capacity.summary", used)}
    {warning && <p className="mt-0.5">{warning}</p>}
  </div>;
}

function NewTopic({ onNew }: { onNew: (file: string) => void }) {
  const [name, setName] = useState(""), [wrong, setWrong] = useState(false);
  return <form data-memory-part="new" className="border-t border-hairline p-3" onSubmit={(event) => {
    event.preventDefault();
    const file = topicFileName(name);
    setWrong(!file);
    if (file) { setName(""); onNew(file); }
  }}>
    <div className="flex items-center gap-2">
      <input className="min-w-0 flex-1 rounded-lg border border-hairline bg-inset px-2.5 py-1.5 text-[13px] outline-none focus-visible:outline-2 focus-visible:outline-focus" value={name} aria-label={t("memory.newTopicLabel")} aria-invalid={wrong || undefined}
        placeholder={t("memory.newTopicPlaceholder")} onChange={(event) => { setName(event.target.value); setWrong(false); }} />
      <button type="submit" className="ui-button ui-button-sm" disabled={!name.trim()}>{t("memory.newTopic")}</button>
    </div>
    {wrong && <p role="alert" className="mt-1 text-[12px] leading-4 text-danger">{t("memory.topicNameError")}</p>}
  </form>;
}

/** Where the files are on the server. */
function Place({ path }: { path: string }) {
  const { state, copy } = useCopyFeedback(path), label = t(state === "copied" ? "chat.copyMessageDone" : state === "failed" ? "chat.copyMessageFailed" : "common.copy");
  return <div data-memory-part="path" className="flex items-center gap-2 border-t border-hairline px-3 py-2">
    <span title={path} className="min-w-0 flex-1 break-all font-mono text-[12px] leading-4 text-ink-secondary">{path}</span>
    <button type="button" onClick={copy} aria-label={label} title={label} className="flex size-7 shrink-0 items-center justify-center rounded-md text-ink-secondary hover:bg-ink/[0.06] hover:text-ink touch:size-10"><CopyFeedbackIcon state={state} /></button>
  </div>;
}

function Lending({ bot, review, onChanged }: { bot: Bot; review: LendingReview; onChanged: () => void }) {
  const [stale, setStale] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const reviewed = async () => {
    setBusy(true); setError(null);
    try { await markMemoryReviewed(bot.id, review.token); setStale(false); onChanged(); } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409) { setStale(true); onChanged(); } else setError(cause instanceof Error ? cause.message : String(cause));
    } finally { setBusy(false); }
  };
  return <div data-memory-part="lending" className="p-3">
    <LendingReviewNotice changed={review.changed} stale={stale} busy={busy} onReviewed={() => void reviewed()} />
    {error && <p role="alert" className="mt-1 text-[12px] leading-4 text-danger">{error}</p>}
  </div>;
}

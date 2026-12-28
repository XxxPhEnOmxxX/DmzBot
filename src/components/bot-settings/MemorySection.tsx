import { FolderOpen } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import {
  MEMORY_INDEX,
  capacityStatus,
  deleteMemoryDoc,
  fetchMemoryDoc,
  fetchMemoryJournal,
  fetchMemoryOverview,
  formatBytes,
  openMemoryLocation,
  revertMemoryChange,
  saveMemoryDoc,
  tidyMemoryNow,
  topicFileName,
  type MemoryCapacity,
  type MemoryFileInfo,
  type MemoryJournalRow,
  type MemoryOverview,
  type LendingReview,
  markMemoryReviewed,
} from "@/lib/memory";
import { t } from "@/lib/i18n";
import { useAdvancedMode } from "@/lib/interface-mode";
import { roomMemoryCaptureEnabled } from "@/lib/feature-flags";
import { api, ApiError, type Bot, type ConfigStatus } from "@/state/store";
import { buttonCls, inputCls } from "./field";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { ThreadMemoryCard } from "../bot-panel/MemoryText";
import { MemoryModelSetting } from "./MemoryModelSetting";
import { useMemoryUpkeepStatus } from "./use-memory-upkeep-status";
import { MemoryEditor, type Conflict, type Editing } from "./MemoryEditor";
import { MemoryFileRows } from "./MemoryFileRows";
import { localizedTidySummary, MemoryJournalList } from "./MemoryJournalList";
import { MemoryUpkeepCard } from "./MemoryUpkeepCard";

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function LendingReviewNotice({ changed, stale, busy, onReviewed }: { changed: readonly string[]; stale: boolean; busy: boolean; onReviewed: () => void }) {
  return (
    <div role="status" className="rounded-xl border border-danger/40 bg-card p-4">
      <p className="text-[13px] leading-relaxed text-ink">{t(stale ? "memory.lendingReviewStale" : "memory.lendingReview")}</p>
      {changed.length > 0 && (
        <>
          <p className="mt-2 text-[12px] text-ink-secondary">{t("memory.lendingReviewChanged")}</p>
          <ul className="mt-1 space-y-0.5">
            {changed.map((file) => (
              <li key={file} className="break-all font-mono text-[12px] text-ink">{file}</li>
            ))}
          </ul>
        </>
      )}
      <button type="button" className={cn(buttonCls, "mt-3")} disabled={busy} onClick={onReviewed}>
        {t("memory.lendingReviewed")}
      </button>
    </div>
  );
}

export function MemorySection({ bot, active = true }: { bot: Bot; active?: boolean }) {
  // A fine-grained choice: Advanced only. Every bot learns into About me unless this bot's switch says otherwise.
  const advanced = useAdvancedMode();
  const [overview, setOverview] = useState<MemoryOverview | null>(null);
  const [journal, setJournal] = useState<MemoryJournalRow[] | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [savedDraft, setSavedDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [reverting, setReverting] = useState<string | null>(null);
  const [newTopic, setNewTopic] = useState("");
  const upkeep = useMemoryUpkeepStatus(bot, active && bot.memoryEnabled !== false && bot.memoryUpkeep !== false);
  const [tidying, setTidying] = useState(false);
  const [lendingReview, setLendingReview] = useState<LendingReview | null>(null);
  const [lendingReviewStale, setLendingReviewStale] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const state = useStoreSelector((s) => ({ config: s.config }), sameFields), dispatch = useStoreDispatch();
  const learnFromRooms = roomMemoryCaptureEnabled(state.config);
  const [roomsSaving, setRoomsSaving] = useState(false);
  const [roomsError, setRoomsError] = useState("");

  const refresh = async (openPath?: string) => {
    const [nextOverview, nextJournal] = await Promise.all([
      fetchMemoryOverview(bot.id),
      fetchMemoryJournal(bot.id),
    ]);
    setOverview(nextOverview);
    setLendingReview(nextOverview.lendingReview ?? null);
    setJournal(nextJournal);
    if (openPath) {
      const doc = await fetchMemoryDoc(bot.id, openPath);
      setEditing({ path: doc.path, text: doc.text, hash: doc.hash, dirty: false, readOnly: openPath.startsWith("memory/log/") });
    }
  };

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    setError(null);
    const keepDraft = editing?.dirty === true;
    refresh(keepDraft ? undefined : (editing?.path ?? MEMORY_INDEX)).catch((e: unknown) => {
      if (!cancelled) setError(errorText(e));
    });
    return () => {
      cancelled = true;
    };
  }, [active, bot.id]);

  const open = async (path: string) => {
    setError(null);
    setConflict(null);
    try {
      const doc = await fetchMemoryDoc(bot.id, path);
      setEditing({ path: doc.path, text: doc.text, hash: doc.hash, dirty: false, readOnly: path.startsWith("memory/log/") });
    } catch (e) {
      setError(errorText(e));
    }
  };

  const save = async (expectedHash: string | undefined) => {
    if (!editing) return;
    setSaving(true);
    setError(null);
    try {
      const result = await saveMemoryDoc(bot.id, editing.path, editing.text, expectedHash);
      if (!result.ok) {
        setConflict({ path: editing.path, current: result.current, currentHash: result.currentHash });
        return;
      }
      setConflict(null);
      setSavedDraft(null);
      setEditing({ ...editing, text: result.doc.text, hash: result.doc.hash, dirty: false });
      setOverview(result.overview);
      setJournal(await fetchMemoryJournal(bot.id));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  const reloadFromConflict = () => {
    if (!conflict || !editing) return;
    setSavedDraft(editing.text);
    setEditing({ ...editing, text: conflict.current, hash: conflict.currentHash, dirty: false });
    setConflict(null);
  };

  const remove = async (file: MemoryFileInfo) => {
    if (!window.confirm(t("memory.confirmDelete", { name: file.name }))) return;
    setError(null);
    try {
      const { overview: next } = await deleteMemoryDoc(bot.id, file.path);
      setOverview(next);
      setJournal(await fetchMemoryJournal(bot.id));
      if (editing?.path === file.path) setEditing(null);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const createTopic = async () => {
    const name = topicFileName(newTopic);
    if (!name) {
      setError(t("memory.topicNameError"));
      return;
    }
    setNewTopic("");
    await open(`memory/${name}`);
    setEditing((current) => (current ? { ...current, dirty: true, text: current.text || topicTemplate(name) } : current));
  };

  const revert = async (row: MemoryJournalRow) => {
    setReverting(row.id);
    setError(null);
    try {
      const result = await revertMemoryChange(bot.id, row.id);
      setOverview(result.overview);
      setJournal(await fetchMemoryJournal(bot.id));
      if (editing?.path === row.path && !editing.dirty) {
        setEditing({ ...editing, text: result.text, hash: result.hash });
      }
      setNotice(t("memory.restored", { path: row.path }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setReverting(null);
    }
  };

  const openLocation = async (target: "obsidian" | "folder") => {
    setError(null);
    setNotice(null);
    try {
      await openMemoryLocation(bot.id, target);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const toggleUpkeep = () => {
    const enabled = bot.memoryUpkeep === false;
    dispatch({ type: "updateBot", botId: bot.id, patch: { memoryUpkeep: enabled } });
  };

  const toggleRooms = async () => {
    if (roomsSaving) return;
    setRoomsSaving(true);
    setRoomsError("");
    try {
      const config: ConfigStatus = await api("/api/config", {
        method: "PATCH",
        body: JSON.stringify({ features: { roomMemoryCapture: !learnFromRooms } }),
      });
      dispatch({ type: "configStatus", config });
    } catch (cause) {
      setRoomsError(cause instanceof Error ? cause.message : t("memory.learnFromRooms.error"));
    } finally {
      setRoomsSaving(false);
    }
  };

  const tidyNow = async () => {
    setTidying(true);
    setError(null);
    setNotice(null);
    try {
      const { report, overview: next } = await tidyMemoryNow(bot.id);
      setOverview(next);
      const [nextJournal] = await Promise.all([fetchMemoryJournal(bot.id), upkeep.reload()]);
      setJournal(nextJournal);
      if (editing && !editing.dirty) await open(editing.path);
      setNotice(`${localizedTidySummary(report)}.${report.note ? ` ${report.note}` : ""}`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setTidying(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-xl bg-card p-4">
        <div className="text-[15px] font-medium text-ink">{t("memory.title")}</div>
        {bot.memoryEnabled === false && <p className="mt-1 text-[13px] text-ink-secondary">{t("botPanel.library.memoryOff", { name: bot.name })}</p>}
        <p className="mt-1 text-[13px] leading-relaxed text-ink-secondary">
          {t("memory.notesHelp")}
        </p>
        {overview && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-ink-secondary" title={overview.workspacePath}>
              {overview.workspacePath}
            </span>
            <button type="button" className={buttonCls} onClick={() => void openLocation("obsidian")}>
              {t("memory.openObsidian")}
            </button>
            <button type="button" className={cn(buttonCls, "inline-flex items-center gap-1.5")} onClick={() => void openLocation("folder")}>
              <FolderOpen size={14} />
              {t("memory.showFileManager")}
            </button>
          </div>
        )}
      </div>

      <ThreadMemoryCard bot={bot} />

      {lendingReview && (
        <LendingReviewNotice
          changed={lendingReview.changed}
          stale={lendingReviewStale}
          busy={reviewing}
          onReviewed={() => {
            setReviewing(true);
            markMemoryReviewed(bot.id, lendingReview.token)
              .then(() => { setLendingReview(null); setLendingReviewStale(false); })
              .catch((e: unknown) => {
                if (e instanceof ApiError && e.status === 409) {
                  setLendingReviewStale(true);
                  return refresh();
                }
                setError(errorText(e));
              })
              .finally(() => setReviewing(false));
          }}
        />
      )}

      {overview && <MemoryGauge index={overview.index} />}

      {bot.memoryEnabled !== false && <MemoryUpkeepCard
        enabled={bot.memoryUpkeep !== false}
        status={upkeep.status}
        tidying={tidying}
        onToggle={toggleUpkeep}
        onTidy={() => void tidyNow()}
        rooms={{ enabled: learnFromRooms, saving: roomsSaving, error: roomsError, onToggle: () => void toggleRooms() }}
        aboutMe={advanced ? { enabled: bot.memoryLearnAboutMe !== false, onToggle: () => dispatch({ type: "updateBot", botId: bot.id, patch: { memoryLearnAboutMe: bot.memoryLearnAboutMe === false } }) } : undefined}
        model={active && bot.memoryUpkeep !== false
          ? <MemoryModelSetting key={bot.id} bot={bot} upkeep={upkeep} className="mt-3 border-t border-hairline/40" /> : undefined}
      />}

      {editing && (
        <MemoryEditor
          botName={bot.name}
          editing={editing}
          conflict={conflict}
          saving={saving}
          savedDraft={savedDraft}
          onChange={(text) => setEditing({ ...editing, text, dirty: true })}
          onOpen={(path) => void open(path)}
          onSave={(expectedHash) => void save(expectedHash)}
          onReload={reloadFromConflict}
          onDismissDraft={() => setSavedDraft(null)}
        />
      )}

      {overview && (
        <div className="rounded-xl bg-card p-4">
          <MemoryFileRows
            title={t("memory.topicFiles")}
            hint={t("memory.topicFilesHint")}
            files={overview.topics}
            selected={editing?.path}
            onOpen={(file) => void open(file.path)}
            onDelete={(file) => void remove(file)}
          />
          <div className="mt-3 flex items-center gap-2">
            <input
              className={cn(inputCls, "py-1.5 text-[13px]")}
              value={newTopic}
              placeholder={t("memory.newTopicPlaceholder")}
              aria-label={t("memory.newTopicLabel")}
              onChange={(e) => setNewTopic(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void createTopic();
              }}
            />
            <button type="button" className={buttonCls} disabled={!newTopic.trim()} onClick={() => void createTopic()}>
              {t("memory.newTopic")}
            </button>
          </div>
          {overview.logs.length > 0 && (
            <div className="mt-4">
              <MemoryFileRows
                title={t("memory.dailyLogs")}
                hint={t("memory.dailyLogsHint")}
                files={overview.logs}
                selected={editing?.path}
                onOpen={(file) => void open(file.path)}
                onDelete={(file) => void remove(file)}
              />
            </div>
          )}
        </div>
      )}

      <div className="rounded-xl bg-card p-4">
        <div className="text-[15px] font-medium text-ink">{t("memory.changes")}</div>
        <p className="mt-1 text-[13px] leading-relaxed text-ink-secondary">
          {t("memory.changesHelp")}
        </p>
        <div className="mt-3">
          <MemoryJournalList rows={journal} botName={bot.name} reverting={reverting} onRevert={(row) => void revert(row)} />
        </div>
      </div>

      {notice && <div className="text-[13px] text-ink-secondary">{notice}</div>}
      {error && <div className="text-[13px] text-danger">{error}</div>}
    </div>
  );
}

export function topicTemplate(fileName: string): string {
  const title = fileName.replace(/\.md$/, "");
  return `---\ntitle: ${title}\ndescription: \naliases: []\n---\n\n`;
}

export function MemoryGauge({ index }: { index: MemoryCapacity }) {
  const status = capacityStatus(index);
  const fill = status.level === "over" ? "bg-danger" : status.level === "near" ? "bg-warning" : "bg-accent";
  return (
    <div className={cn("min-w-0 rounded-xl p-4", status.level === "over" ? "border border-danger/30 bg-danger/10" : "bg-card")}>
      <div className="flex min-w-0 flex-col gap-1 text-[13px]">
        <span className="font-medium text-ink">{t("memory.capacity.title")}</span>
        <span className={cn("text-[12px] leading-snug", status.level === "over" ? "text-danger" : "text-ink-secondary")}>
          {t("memory.capacity.summary", { lines: index.lines, maxLines: index.maxLines, bytes: formatBytes(index.bytes), maxBytes: formatBytes(index.maxBytes) })}
        </span>
      </div>
      {/* One label column as wide as the longer label, so a long word never clips and both bars start together. */}
      <div className="mt-2 grid grid-cols-[auto_1fr] items-center gap-x-2 gap-y-2 text-[12px] text-ink-secondary">
        <GaugeBar label={t("memory.capacity.lines")} share={status.lineShare} fill={fill} />
        <GaugeBar label={t("memory.capacity.size")} share={status.byteShare} fill={fill} />
      </div>
      <p className={cn("mt-2 text-[13px] leading-relaxed", status.level === "over" ? "text-danger" : "text-ink-secondary")}>
        {status.warning ?? t("memory.capacity.sentence", { lines: index.lines, maxLines: index.maxLines, bytes: formatBytes(index.bytes), maxBytes: formatBytes(index.maxBytes), maxLoaded: index.maxLines })}
      </p>
      {status.warning && <p className="mt-1 text-[12px] leading-relaxed text-ink-secondary">{t("memory.capacity.sentence", { lines: index.lines, maxLines: index.maxLines, bytes: formatBytes(index.bytes), maxBytes: formatBytes(index.maxBytes), maxLoaded: index.maxLines })}</p>}
    </div>
  );
}

function GaugeBar({ label, share, fill }: { label: string; share: number; fill: string }) {
  const width = `${Math.min(100, Math.round(share * 100))}%`;
  return (
    <>
      <span>{label}</span>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-inset"
        role="meter"
        aria-label={t("memory.capacity.used", { label })}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(100, Math.round(share * 100))}
      >
        <div className={cn("h-full rounded-full", fill)} style={{ width }} />
      </div>
    </>
  );
}

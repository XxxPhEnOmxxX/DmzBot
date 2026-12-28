import { cn } from "@/lib/cn";
import { MEMORY_INDEX } from "@/lib/memory";
import { t } from "@/lib/i18n";
import { buttonCls, inputCls, quietButtonCls } from "./field";

export interface Editing {
  path: string;
  text: string;
  hash: string;
  dirty: boolean;
  readOnly: boolean;
}

export interface Conflict {
  path: string;
  current: string;
  currentHash: string;
}

export function ConflictNotice({
  botName,
  busy,
  onReload,
  onOverwrite,
}: {
  botName: string;
  busy: boolean;
  onReload: () => void;
  onOverwrite: () => void;
}) {
  return (
    <div className="mt-2 rounded-lg border border-warning/25 bg-warning/10 p-3 text-[13px] leading-relaxed text-ink">
      <div className="font-medium">{t("memory.conflict.title", { name: botName })}</div>
      <div className="mt-0.5 text-ink-secondary">
        {t("memory.conflict.help", { name: botName })}
      </div>
      <div className="mt-2 flex gap-2">
        <button type="button" className={buttonCls} disabled={busy} onClick={onReload}>
          {t("memory.reload")}
        </button>
        <button type="button" className={buttonCls} disabled={busy} onClick={onOverwrite}>
          {t("memory.overwrite")}
        </button>
      </div>
    </div>
  );
}

/** One memory file, open to be read or written. */
export function MemoryEditor({ botName, editing, conflict, saving, savedDraft, onChange, onOpen, onSave, onReload, onDismissDraft }: {
  botName: string;
  editing: Editing;
  conflict: Conflict | null;
  saving: boolean;
  /** What the person had written before taking the version saved meanwhile. */
  savedDraft: string | null;
  onChange: (text: string) => void;
  onOpen: (path: string) => void;
  onSave: (expectedHash: string) => void;
  onReload: () => void;
  onDismissDraft: () => void;
}) {
  return (
  <div className="rounded-xl bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate font-mono text-[13px] text-ink">{editing.path}</span>
        {editing.path !== MEMORY_INDEX && (
          <button type="button" className={quietButtonCls} onClick={() => onOpen(MEMORY_INDEX)}>
            {t("memory.backToIndex")}
          </button>
        )}
      </div>
      {conflict && (
        <ConflictNotice
          botName={botName}
          busy={saving}
          onReload={onReload}
          onOverwrite={() => onSave(conflict.currentHash)}
        />
      )}
      <textarea
        className={cn(inputCls, "mt-2 min-h-[200px] resize-y font-mono text-[13px] leading-relaxed")}
        value={editing.text}
        readOnly={editing.readOnly}
        placeholder={
          editing.path === MEMORY_INDEX
            ? t("memory.indexPlaceholder")
            : t("memory.notePlaceholder")
        }
        aria-label={editing.path === MEMORY_INDEX ? t("memory.botMemory") : t("memory.fileLabel", { path: editing.path })}
        onChange={(e) => onChange(e.target.value)}
      />
      {editing.readOnly ? (
        <p className="mt-2 text-[12px] text-ink-secondary">{t("memory.logsReadOnly")}</p>
      ) : (
        <div className="mt-2 flex items-center gap-3">
          <button type="button" onClick={() => onSave(editing.hash)} disabled={saving || !editing.dirty} className={buttonCls}>
            {saving ? t("memory.saving") : t("memory.save")}
          </button>
          {editing.dirty && (
            <button type="button" className={quietButtonCls} disabled={saving} onClick={() => onOpen(editing.path)}>
              {t("memory.discard")}
            </button>
          )}
        </div>
      )}
      {savedDraft !== null && (
        <div className="mt-3">
          <div className="mb-1 text-[12px] text-ink-secondary">{t("memory.unsavedDraft")}</div>
          <pre className="max-h-[160px] overflow-auto whitespace-pre-wrap rounded-lg border border-hairline/40 bg-inset p-3 font-mono text-[12px] leading-relaxed text-ink">
            {savedDraft}
          </pre>
          <button type="button" className={cn(quietButtonCls, "mt-1")} onClick={() => onDismissDraft()}>
            {t("memory.dismissDraft")}
          </button>
        </div>
      )}
    </div>
  );
}

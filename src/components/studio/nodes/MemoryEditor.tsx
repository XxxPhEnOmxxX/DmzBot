import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { topicTemplate } from "@/lib/memory";
import type { Bot } from "@/state/store";
import { LoadFailed, Loading } from "../../LoadFailed";
import { ConflictNotice } from "../../bot-settings/MemoryEditor";
import { inputCls } from "../../bot-settings/field";
import { NodeModal } from "../open/NodeModal";
import { ReadingCard } from "../open/ReadingCard";
import { useOpenNode } from "../open/studio-config";
import { keptField, saveMemoryFile, typedField, useMemoryFile, type MemoryFile } from "./memory-files";

interface Opened { bot: Bot; file: MemoryFile; /** Another one reads the file again. */ stamp: string; onClose: () => void }

/** One text of the memory, to be read. */
export function MemoryCard({ bot, file, stamp, onEdit, onClose }: Opened & { onEdit?: () => void }) {
  const { value: doc, failed, again } = useMemoryFile(bot.id, file, stamp);
  return <ReadingCard title={file.name} onEdit={onEdit} onClose={onClose} note={file.kind === "log" ? t("memory.logsReadOnly") : undefined}>
    {failed && <LoadFailed onRetry={again} />}
    {doc ? doc.text.trim() ? <pre className="whitespace-pre-wrap break-words font-mono text-[12px] leading-[18px]">{doc.text}</pre>
      : <p className="text-ink-secondary">{t(file.kind === "index" ? "memory.indexPlaceholder" : "studio.memory.empty")}</p>
      : !failed && <Loading />}
  </ReadingCard>;
}

/** The same text, to be changed. Nothing is saved until the person says so; closed, what was typed waits with the version it
 * was typed over, so that one saved meanwhile is found whenever it is opened again. */
export function MemoryEditor({ bot, node, file, stamp, onSaved, onClose }: Opened & { /** The id of the bot's node. */ node: string; onSaved: () => void }) {
  const { drafts } = useOpenNode().config, field = typedField(file), aside = keptField(file);
  const draft = useSyncExternalStore(drafts.subscribe, () => drafts.get(node, field)), kept = useSyncExternalStore(drafts.subscribe, () => drafts.get(node, aside));
  const { value: doc, failed, again, put } = useMemoryFile(bot.id, file, stamp), [saving, setSaving] = useState(false), [error, setError] = useState<string | null>(null);
  const fresh = doc !== null && !doc.exists && file.kind === "topic", text = draft?.text ?? (fresh ? topicTemplate(file.name) : doc?.text ?? "");
  const changed = draft !== null && (fresh || draft.text !== doc?.text), conflict = changed && doc !== null && draft.base !== doc.hash;

  const open = useRef(true);
  useEffect(() => { open.current = true; return () => { open.current = false; }; }, []);

  const type = (next: string) => { if (!doc) return; if (doc.exists && next === doc.text) drafts.clear(node, field); else drafts.set(node, field, { text: next, base: draft?.base ?? doc.hash }); };
  const save = async (seen: string) => {
    setSaving(true); setError(null);
    // What is sent is a draft until the server has it, so that no answer loses it.
    drafts.set(node, field, { text, base: draft?.base ?? seen });
    try {
      const saved = await saveMemoryFile(bot.id, file, text, seen);
      if (!saved.ok) return put({ ...doc!, text: saved.current, hash: saved.currentHash, exists: true });
      // The window may have been closed and opened again meanwhile: what was typed there goes on, over what was just saved.
      const now = drafts.get(node, field);
      if (now && now.text !== text) drafts.set(node, field, { text: now.text, base: saved.doc.hash }); else drafts.clear(node, field);
      onSaved();
      if (open.current) onClose();
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); } finally { setSaving(false); }
  };
  const reload = () => {
    drafts.set(node, aside, { text: [...(kept ? [kept.text] : []), text].join("\n\n") });
    drafts.clear(node, field);
  };

  return <NodeModal onClose={onClose} steps={[{
    title: file.name,
    body: <>
      {failed && <LoadFailed onRetry={again} className="mb-3" />}
      {doc ? <>
        {conflict && <ConflictNotice botName={bot.name} busy={saving} onReload={reload} onOverwrite={() => void save(doc.hash)} />}
        <textarea className={cn(inputCls, "mt-2 h-[min(420px,50dvh)] resize-y font-mono text-[13px] leading-relaxed")} value={text} readOnly={saving} dir="auto" spellCheck={false}
          placeholder={t(file.kind === "index" ? "memory.indexPlaceholder" : "memory.notePlaceholder")} aria-label={file.name} onChange={(event) => type(event.target.value)} />
        {changed && !conflict && !saving && <p className="mt-2 text-[12px] leading-4 text-ink-secondary">{t("studio.memory.unsaved")}</p>}
        {error && <p role="alert" className="mt-2 break-words text-[13px] text-danger">{error}</p>}
      </> : !failed && <Loading />}
      {kept && <section className="mt-3">
        <p className="mb-1 text-[12px] leading-4 text-ink-secondary">{t("memory.unsavedDraft")}</p>
        <pre tabIndex={0} className="max-h-40 overflow-auto overscroll-contain whitespace-pre-wrap break-words rounded-lg bg-inset p-3 font-mono text-[12px] leading-[18px]">{kept.text}</pre>
        <button type="button" className="ui-button ui-button-sm mt-2" onClick={() => drafts.clear(node, aside)}>{t("memory.dismissDraft")}</button>
      </section>}
    </>,
    foot: doc && <>
      {draft && <button type="button" className="ui-button" disabled={saving} onClick={() => { setError(null); drafts.clear(node, field); }}>{t("studio.card.discard")}</button>}
      <button type="button" className="ui-button ui-button-primary" disabled={saving || conflict || !(changed || fresh)} onClick={() => void save(doc.hash)}>{t(saving ? "memory.saving" : "memory.save")}</button>
    </>,
  }]} />;
}

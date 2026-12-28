// The folder a bot works in, chosen by who edits it.
import { useState } from "react";
import type { Bot } from "@/state/store";
import { useBotEditor } from "./BotEditorContext";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { isOwnThreadFolder } from "../../../shared/thread-folder";
import { ProposalStatus } from "./ProposalStatus";
import { OnlyEditors } from "./OnlyEditors";
import { configHidden } from "@/lib/bot-config-seen";
import { inputCls } from "./field";

/**
 * Claude keeps sessions per project folder, so the server pins each task's folder on its first turn. PATCHed directly,
 * not via updateBot: the server validates the path, and a rejected folder must not stick in local state.
 */
export function useWorkingFolder(bot: Pick<Bot, "id" | "cwd">) {
  const { request: api } = useBotEditor();
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async (cwd: string | null) => {
    setSaving(true);
    setError(null);
    try {
      await api(`/api/bots/${bot.id}`, { method: "PATCH", body: JSON.stringify({ cwd }) });
      setDraft(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };
  return { draft, setDraft, error, saving, save };
}

export function WorkingFolder({ bot }: { bot: Bot }) {
  return configHidden(bot) ? <OnlyEditors /> : <WorkingFolderForm bot={bot} />;
}

function WorkingFolderForm({ bot }: { bot: Bot }) {
  const { draft, setDraft, error, saving, save } = useWorkingFolder(bot);
  const task = bot.tasks?.find((t) => t.threadId === bot.threadId);
  const pinned = task?.cwd;
  const pinnedElsewhere = pinned !== undefined && (pinned ?? undefined) !== bot.cwd && !isOwnThreadFolder(pinned, bot.id, bot.threadId);

  return (
    <div className="rounded-xl bg-card p-4">
      <div className="text-[15px] font-medium text-ink">{t("botAccess.folder.title")}</div>
      <div className="mt-0.5 text-[13px] text-ink-secondary">{t("botAccess.folder.description")}</div>
      <ProposalStatus bot={bot} kind="lead" />
      <form
        className="mt-3 flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save((draft ?? bot.cwd ?? "").trim() || null);
        }}
      >
        <input
          className={cn(inputCls, "font-mono text-[13px]")}
          aria-label={t("botAccess.folder.title")}
          placeholder={t("botAccess.folder.placeholder")}
          value={draft ?? bot.cwd ?? ""}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button type="submit" disabled={saving || draft === null} className="shrink-0 rounded-lg bg-control px-3 py-2 text-[13px] text-ink hover:bg-raised-hover disabled:opacity-50">
          {t("botAccess.folder.save")}
        </button>
      </form>
      {error && <div className="mt-2 text-[12px] text-danger">{error}</div>}
      {pinnedElsewhere && (
        <div className="mt-2 text-[12px] text-ink-secondary">
          {t("botAccess.folder.pinned", { path: pinned || t("botAccess.folder.home") })}
        </div>
      )}
    </div>
  );
}

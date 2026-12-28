import { useSyncExternalStore } from "react";
import { Ban } from "lucide-react";
import { t } from "@/lib/i18n";
import { useCan } from "@/lib/use-permission";
import type { Bot } from "@/state/store";
import { isOwnThreadFolder } from "../../../../shared/thread-folder";
import { LoadFailed } from "../../LoadFailed";
import { draftField, useOpenNode } from "../open/studio-config";
import { useBotField } from "../open/use-bot-field";
import { reasonText } from "../use-studio-changes";
import { missingOf, useNodeBot, type NodeBody } from "./body";

const DRAFT = draftField("folders", "cwd");

/** The folder a bot works in, changed right here by who manages it. */
export function FoldersNode({ bot: node, view, reload }: NodeBody) {
  const bot = useNodeBot(node), manages = view.nodes.find(({ id }) => id === node)?.can.find(({ op }) => op === "manage_bot"), trusted = useCan("bots.trust") !== false;
  if (!bot) return missingOf(view, "folders") ? <LoadFailed text={t("studio.missing")} onRetry={reload} className="p-3" /> : <p className="p-3 text-[13px] text-ink-secondary">{t("studio.field.gone")}</p>;
  const pinned = bot.tasks?.find((task) => task.threadId === bot.threadId)?.cwd, elsewhere = pinned !== undefined && (pinned ?? undefined) !== bot.cwd && !isOwnThreadFolder(pinned, bot.id, bot.threadId);
  return <div className="p-3 text-[13px] leading-[18px]">
    <p className="text-[12px] leading-4 text-ink-secondary">{t("botAccess.folder.description")}</p>
    {manages?.allowed && trusted ? <FolderField node={node} bot={bot} /> : <>
      <p className="mt-2 break-all font-mono text-[12px]">{bot.cwd ?? t("botAccess.folder.private")}</p>
      <p className="mt-1.5 flex items-start gap-1.5 text-[12px] leading-4 text-ink-secondary"><Ban size={12} aria-hidden className="mt-0.5 shrink-0" />{reasonText(manages?.allowed ? "bots.trust" : manages?.reason)}</p>
    </>}
    {elsewhere && <p className="mt-2 break-words text-[12px] leading-4 text-ink-secondary">{t("botAccess.folder.pinned", { path: pinned || t("botAccess.folder.home") })}</p>}
  </div>;
}

function FolderField({ node, bot }: { node: string; bot: Bot }) {
  const { drafts } = useOpenNode().config, { save, saving, below } = useBotField(bot.id, drafts);
  const typed = useSyncExternalStore(drafts.subscribe, () => drafts.get(node, DRAFT)?.text), kept = bot.cwd ?? "", text = typed ?? kept;
  const type = (next: string) => { if (next === kept) drafts.clear(node, DRAFT); else drafts.set(node, DRAFT, { text: next }); };
  const put = (cwd: string | null) => void save({ cwd }, { at: "cwd", said: t("studio.folders.done"), draft: DRAFT });
  return <form className="mt-2" onSubmit={(event) => { event.preventDefault(); if (typed !== undefined) put(typed.trim() || null); }}>
    <input className="w-full rounded-lg border border-hairline bg-inset px-2.5 py-1.5 font-mono text-[12px] outline-none focus-visible:outline-2 focus-visible:outline-focus" aria-label={t("botAccess.folder.title")} placeholder={t("botAccess.folder.placeholder")}
      spellCheck={false} autoCapitalize="off" value={text} onChange={(event) => type(event.target.value)} />
    <div className="mt-2 flex flex-wrap justify-end gap-2">
      {bot.cwd && <button type="button" className="ui-button ui-button-sm" disabled={saving("cwd")} onClick={() => { drafts.clear(node, DRAFT); put(null); }}>{t("studio.folders.private")}</button>}
      <button type="submit" className="ui-button ui-button-sm ui-button-primary" disabled={typed === undefined || saving("cwd")}>{t("botAccess.folder.save")}</button>
    </div>
    {below("cwd")}
  </form>;
}

import { Bot as BotIcon } from "lucide-react";
import { t } from "@/lib/i18n";
import { ShortcutHint } from "./ShortcutHint";

/** The ＋ menu's New bot. */
export function NewBotItems({ itemClass, advanced, onClose, onNewBot }: { itemClass: string; advanced: boolean; onClose(): void; onNewBot(): void }) {
  return <button type="button" role="menuitem" data-new-bot="" className={itemClass} onClick={() => { onClose(); onNewBot(); }}>
    <BotIcon size={16} className="shrink-0 text-ink-secondary" />
    <span className="flex min-w-0 flex-1 flex-col"><span>{advanced ? t("sidebar.newBot") : t("sidebar.newBotSimple")}</span></span>
    {advanced && <ShortcutHint id="new-bot" />}
  </button>;
}

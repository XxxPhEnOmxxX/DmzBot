import { Bot as BotIcon, SlidersHorizontal } from "lucide-react";
import { t } from "@/lib/i18n";
import { useCan } from "@/lib/use-permission";
import { ShortcutHint } from "./ShortcutHint";

/** The ＋ menu's New bot, made at once; and, for who could not open or close it afterwards, the one whose limits come first. */
export function NewBotItems({ itemClass, advanced, onClose, onNewBot }: { itemClass: string; advanced: boolean; onClose(): void; onNewBot(limits?: true): void }) {
  const manages = useCan("bots.manage");
  return <>
    <button type="button" role="menuitem" data-new-bot="" className={itemClass} onClick={() => { onClose(); onNewBot(); }}>
      <BotIcon size={16} className="shrink-0 text-ink-secondary" />
      <span className="flex min-w-0 flex-1 flex-col"><span>{advanced ? t("sidebar.newBot") : t("sidebar.newBotSimple")}</span></span>
      {advanced && <ShortcutHint id="new-bot" />}
    </button>
    {manages === false && <button type="button" role="menuitem" data-new-bot-limits="" className={itemClass} onClick={() => { onClose(); onNewBot(true); }}>
      <SlidersHorizontal size={16} className="shrink-0 text-ink-secondary" />{t("sidebar.newBotLimits")}
    </button>}
  </>;
}

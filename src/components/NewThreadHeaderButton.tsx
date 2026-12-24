import { Plus } from "lucide-react";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { useAdvancedMode } from "@/lib/interface-mode";
import { useBotHasThreads, useThreadTabsShown } from "./HeaderThreadTabs";
import { canChat } from "@/lib/can-chat";

export function NewThreadHeaderButton({ botId }: { botId: string }) {
  const dispatch = useStoreDispatch();
  const tabs = useThreadTabsShown();
  const simplePill = !useAdvancedMode();
  const pillHasIt = useBotHasThreads(botId) && simplePill;
  const mayChat = useStoreSelector((state) => {
    const bot = state.bots.find((candidate) => candidate.id === botId);
    return !bot || canChat(bot);
  });
  if (pillHasIt || !mayChat) return null;
  return (
    <button
      type="button"
      data-new-thread
      onClick={() => dispatch({ type: "newTask", botId })}
      aria-label={t("task.newShort")}
      aria-keyshortcuts="Meta+T Control+T"
      title={t("task.newShort")}
      className={cn(tabs && "md:hidden", "flex size-9 shrink-0 items-center justify-center rounded-full text-ink-secondary transition-colors duration-[120ms] hover:bg-ink/[0.06] hover:text-ink active:bg-ink/[0.08] motion-reduce:transition-none")}
    >
      <Plus size={16} aria-hidden="true" />
    </button>
  );
}

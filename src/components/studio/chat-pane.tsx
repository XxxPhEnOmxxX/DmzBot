import { createContext, useContext } from "react";
import { Maximize2, Minimize2, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { ELEVATED_FLOAT, ELEVATED_HOVER } from "../elevated";

export interface ChatPane {
  /** The map is on the screen, to the side of the conversation. */
  beside: boolean;
  /** Left out where the two do not fit. */
  onExpand?: () => void;
  onShrink?: () => void;
  onClose: () => void;
}

/** Null for a conversation that is not in the Studio's place for one, such as the thread panel. */
export const ChatPaneContext = createContext<ChatPane | null>(null);

/** Whether the conversation has only its narrow place beside the map. */
export const useChatBesideMap = (): boolean => useContext(ChatPaneContext)?.beside === true;

/** What a conversation's header ends with: all the room for it, and back to the map. */
export function ChatPaneButtons({ className }: { className?: string }) {
  const pane = useContext(ChatPaneContext);
  if (!pane) return null;
  const { onExpand, onShrink, onClose } = pane, resize = onShrink ?? onExpand;
  const button = cn("flex size-9 shrink-0 items-center justify-center rounded-full text-ink-secondary hover:text-ink", ELEVATED_FLOAT, ELEVATED_HOVER);
  const label = t(onShrink ? "studio.chat.shrink" : "studio.chat.expand");
  return <div data-chat-pane-buttons className={cn("flex shrink-0 items-center gap-2 max-md:hidden", className)}>
    {resize && <button type="button" data-chat-pane-resize onClick={resize} aria-label={label} title={label} className={button}>
      {onShrink ? <Minimize2 size={16} aria-hidden /> : <Maximize2 size={16} aria-hidden />}
    </button>}
    <button type="button" data-chat-pane-close onClick={onClose} aria-label={t("studio.chat.close")} title={t("studio.chat.close")} className={button}><X size={16} aria-hidden /></button>
  </div>;
}

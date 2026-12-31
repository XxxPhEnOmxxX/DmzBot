// The computer panel of a bot nobody connected a computer to (2026-12-27-89): nothing is created or woken for it. Who may
// connect one is taken to the bot's card, where the switch is; whoever may not is told who can.
import { t } from "@/lib/i18n";
import { useBotConnections } from "@/lib/studio/use-bot-connections";

export function ComputerNotConnected({ botId, onConnect }: { botId: string; onConnect: () => void }) {
  const { answer } = useBotConnections(botId, true, "");
  // Unread (or refused to who does not configure the bot) offers and claims nothing.
  if (!answer || answer === "failed") return null;
  if (!answer.items.some(({ id, can }) => id === "computer" && can)) return <p className="text-[12px]">{t("computer.connect.who")}</p>;
  return (
    <button type="button" className="ui-button ui-button-sm mt-1 touch:min-h-11" onClick={onConnect}>
      {t("computer.connect.open")}
    </button>
  );
}

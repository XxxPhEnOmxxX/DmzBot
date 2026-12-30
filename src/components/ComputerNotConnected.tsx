// The computer panel of a bot nobody connected a computer to (2026-12-27-89): nothing is created or woken for it. Who may
// connect one is taken to the bot's card, where the switch is; whoever may not is told who can.
import { nodeId } from "../../shared/studio";
import { t } from "@/lib/i18n";
import { askStudioNode } from "@/lib/studio/asked";
import { useBotConnections } from "@/lib/studio/use-bot-connections";
import { useStore } from "@/state/store";

export function ComputerNotConnected({ botId }: { botId: string }) {
  const { dispatch } = useStore(), { answer } = useBotConnections(botId, true, "");
  // Unread (or refused to who does not configure the bot) offers nothing.
  if (!answer) return null;
  if (answer === "failed" || !answer.items.some(({ id, can }) => id === "computer" && can)) return <p className="text-[12px]">{t("computer.connect.who")}</p>;
  return (
    <button type="button" className="ui-button ui-button-sm mt-1 touch:min-h-11" onClick={() => { askStudioNode(nodeId("bot", botId)); dispatch({ type: "showStudio" }); }}>
      {t("computer.connect.open")}
    </button>
  );
}

import { t } from "@/lib/i18n";
import { type Bot } from "@/state/store";
import { useBotEditor } from "./BotEditorContext";
import { useStoreSelector } from "@/state/store-select";

/** A coordinator over the bot's group, which can propose changes to it. */
const coordinatorCovers = (bot: Bot, bots: ReadonlyArray<Bot>): boolean =>
  (bot.leadIds ?? []).some((id) => id !== bot.id && bots.some((candidate) => candidate.id === id && !candidate.hidden));

export function ProposalStatus({ bot, kind }: { bot: Bot; kind: "chief" | "owner" }) {
  const { draft } = useBotEditor();
  const covered = useStoreSelector((s) => coordinatorCovers(bot, s.bots));
  if (draft || !covered) return null;
  return (
    <div className="mt-1 text-[12px] leading-snug text-ink-secondary">
      {t(kind === "chief" ? "botSettings.proposal.chief" : "botSettings.proposal.owner")}
    </div>
  );
}

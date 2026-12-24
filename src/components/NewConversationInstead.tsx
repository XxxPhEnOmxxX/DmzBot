import { Eye, Settings } from "lucide-react";

import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";

/** In place of the composer where this person may not write: a team bot they can only view, or one they manage without
 * reading its conversations. */
export function NewConversationInstead({ bot, room = false }: { bot: Pick<Bot, "name" | "settingsOnly">; room?: boolean }) {
  const settings = !room && bot.settingsOnly === true;
  const Icon = settings ? Settings : Eye;
  return (
    <div className="pointer-events-auto mx-5 mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-hairline/60 bg-raised px-4 py-3" data-testid={settings ? "settings-only-composer" : "view-only-composer"}>
      <Icon size={16} aria-hidden="true" className="shrink-0 text-ink-secondary" />
      <p className="min-w-0 flex-1 text-[13px] text-ink-secondary">{t(settings ? "botAccess.settingsOnly" : room ? "botAccess.viewOnlyRoom" : "botAccess.viewOnly", { bot: bot.name })}</p>
    </div>
  );
}
